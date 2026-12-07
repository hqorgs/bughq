import type { Sql } from './store'
import { assertClean, MalwareDetectedError, MalwareScanError } from '@stacksjs/malware'
import { createGunzip } from 'node:zlib'
import { rateLimit as defaultRateLimit } from '../Errors/limits'
import { tokenFromAuthorization } from '../Errors/uploadTokens'
import { uploadTarget } from '../Support/access'
import { database, detectDebugFileKind, sourceMapFileName, storeAppleSymbols, storeProguardMapping, storeSourceMap } from './store'

/**
 * `POST /api/debug-files`: build tooling uploads what makes a release's stacks
 * readable. One endpoint, one credential (the upload token, never the public
 * ingest key; see app/Errors/uploadTokens.ts), three kinds:
 *
 *   ?kind=apple                              the output of `symbols -arch arm64 <dSYM>`
 *   ?kind=proguard&release=1.0.0+41          an R8 mapping.txt
 *   ?kind=sourcemap&release=1.0.0+41&file=app.js   a JavaScript sourcemap
 *
 * The body is the file itself, gzipped or plain. Kept out of routes/native.ts
 * so it can be called with a plain Request and an in-memory database in
 * tests/unit/sourcemap.test.ts.
 */

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

/**
 * A `symbols` dump of a large app is tens of megabytes of text, but compresses
 * about tenfold, and the build tooling always sends it gzipped. Bounded so a
 * stolen token cannot fill the database with one request.
 */
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024
const MAX_UNCOMPRESSED_BYTES = 128 * 1024 * 1024

async function requestBytes(request: any): Promise<Uint8Array<ArrayBuffer> | null> {
  // Avoid doubling memory with request.clone() when the stream has not been read yet.
  const source = request.bodyUsed && typeof request.clone === 'function' ? request.clone() : request
  if (typeof source.arrayBuffer !== 'function')
    return null
  return new Uint8Array(await source.arrayBuffer())
}

function gunzipBounded(bytes: Uint8Array, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const gunzip = createGunzip({ maxOutputLength: maxBytes + 1 })
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    const fail = (err: Error) => {
      if (done)
        return
      done = true
      gunzip.destroy()
      reject(err)
    }
    gunzip.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        fail(new Error('upload too large once decompressed'))
        return
      }
      chunks.push(chunk)
    })
    gunzip.on('end', () => {
      if (done)
        return
      done = true
      resolve(Buffer.concat(chunks, total))
    })
    gunzip.on('error', (err) => {
      fail(total > maxBytes ? new Error('upload too large once decompressed') : err)
    })
    gunzip.end(bytes)
  })
}

async function decodeUploadBytes(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const gz = bytes.length > 2 && bytes[0] === 0x1F && bytes[1] === 0x8B
  const raw = gz ? await gunzipBounded(bytes, MAX_UNCOMPRESSED_BYTES) : bytes
  if (raw.byteLength > MAX_UNCOMPRESSED_BYTES)
    throw new Error('upload too large once decompressed')
  return raw
}

/** Where a presented upload token may upload, and which token it is. */
export interface UploadTarget {
  projectId: string
  tokenId: string
}

export interface DebugFileUploadDeps {
  sql?: Sql
  rateLimit?: typeof defaultRateLimit
  /** Resolve a bearer to its upload target. Defaults to the framework's tokens. */
  authorize?: (token: string) => Promise<UploadTarget | null>
  /** Optional override for malware scanning of uploaded bytes (defaults to @stacksjs/malware assertClean). */
  scan?: (bytes: Uint8Array, originalName?: string) => Promise<void>
}

/** A bucket for the rate limiter that is not the token: only its digest. */
function rateKey(token: string): string {
  return new Bun.CryptoHasher('sha256').update(token).digest('hex').slice(0, 16)
}

export async function handleDebugFileUpload(request: any, deps: DebugFileUploadDeps = {}): Promise<Response> {
  const sql = deps.sql ?? database
  const rateLimit = deps.rateLimit ?? defaultRateLimit

  const token = tokenFromAuthorization(request.headers?.get?.('authorization'))
  if (!token)
    return json({ error: 'missing upload token' }, 401)

  const limit = await rateLimit(`upload:${rateKey(token)}`, 30, 60_000)
  if (!limit.ok)
    return json({ error: 'rate limited' }, 429)

  // The token's owner says which project it uploads to; the framework says
  // whether it is live. Anything else is a 401: revoked, expired, a session,
  // a token for something else, or a token whose project is archived.
  const owner = await (deps.authorize ?? uploadTarget)(token)
  if (!owner)
    return json({ error: 'invalid upload token' }, 401)

  const declared = Number(request.headers?.get?.('content-length') || 0)
  if (declared > MAX_UPLOAD_BYTES)
    return json({ error: 'upload too large' }, 413)
  const bytes = await requestBytes(request)
  if (!bytes || !bytes.byteLength)
    return json({ error: 'empty upload' }, 400)
  if (bytes.byteLength > MAX_UPLOAD_BYTES)
    return json({ error: 'upload too large' }, 413)

  let raw: Uint8Array
  try {
    raw = await decodeUploadBytes(bytes)
  }
  catch (err) {
    return json({ error: err instanceof Error ? err.message : 'unreadable upload' }, 400)
  }

  const url = new URL(request.url)
  const originalName = url.searchParams.get('file') ?? url.searchParams.get('name') ?? url.searchParams.get('kind') ?? 'debug-file'
  const scanUpload = deps.scan ?? (async (payload: Uint8Array, name?: string) => {
    await assertClean(payload, { surface: 'upload', originalName: name })
  })
  try {
    await scanUpload(raw, originalName)
  }
  catch (err) {
    if (err instanceof MalwareDetectedError) {
      return json({
        error: 'malware detected in uploaded debug file',
        code: 'MALWARE_DETECTED',
        signature: err.result.signature ?? 'malware',
      }, 422)
    }
    if (err instanceof MalwareScanError) {
      return json({
        error: 'malware scanner unavailable',
        code: 'MALWARE_SCAN_UNAVAILABLE',
      }, 503)
    }
    throw err
  }

  const text = new TextDecoder().decode(raw)
  const kind = url.searchParams.get('kind') ?? detectDebugFileKind(text)
  const projectId = owner.projectId
  // Recorded on each stored file as which token uploaded it.
  const tokenId = owner.tokenId

  if (kind === 'apple') {
    const files = await storeAppleSymbols(projectId, text, tokenId, sql)
    if (!files.length)
      return json({ error: 'no symbols found: send the output of `symbols -arch arm64 <dSYM>`' }, 422)
    return json({ ok: true, files }, 201)
  }
  if (kind === 'proguard') {
    const release = String(url.searchParams.get('release') ?? '').trim().slice(0, 128)
    if (!release)
      return json({ error: 'a mapping needs ?release=<the release the app reports, e.g. 1.0.0+41>' }, 422)
    const file = await storeProguardMapping(projectId, release, text, tokenId, sql)
    if (!file)
      return json({ error: 'no class mappings found in this mapping.txt' }, 422)
    return json({ ok: true, files: [file] }, 201)
  }
  if (kind === 'sourcemap') {
    // Keyed like a mapping.txt, by the release the app reports, plus the
    // script the map belongs to, since a release ships more than one.
    const release = String(url.searchParams.get('release') ?? '').trim().slice(0, 128)
    if (!release)
      return json({ error: 'a sourcemap needs ?release=<the release the app reports, e.g. 1.0.0+41>' }, 422)
    let file = sourceMapFileName(url.searchParams.get('file') ?? url.searchParams.get('name'))
    if (!file) {
      // The map usually names its own script in `file`.
      try {
        file = sourceMapFileName(JSON.parse(text).file)
      }
      catch {}
    }
    if (!file)
      return json({ error: 'a sourcemap needs ?file=<the script it maps, as stack frames name it, e.g. app.js>' }, 422)
    const stored = await storeSourceMap(projectId, release, file, text, tokenId, sql)
    if (!stored)
      return json({ error: 'not a readable sourcemap: send the .map file the bundler wrote (version 3)' }, 422)
    return json({ ok: true, files: [stored] }, 201)
  }
  return json({ error: 'kind must be apple, proguard or sourcemap' }, 400)
}
