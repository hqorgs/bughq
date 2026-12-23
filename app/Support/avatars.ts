import { db } from '@stacksjs/database'

/**
 * Uploaded profile photos (database/migrations/0000000061). The account page
 * crops and shrinks the picture in the browser and sends the result as base64;
 * everything here treats those bytes as untrusted.
 *
 * Only PNG, JPEG and WebP are accepted, judged by the file's own magic bytes
 * rather than anything the client claims. SVG is never accepted: it is a
 * document that can carry script, not a picture.
 */

/** Largest stored image. The client sends a 256x256 WebP, typically 10-40 KiB. */
export const AVATAR_MAX_BYTES = 512 * 1024

export type AvatarMime = 'image/png' | 'image/jpeg' | 'image/webp'

/** The image type the bytes themselves say they are, or null for anything else. */
export function sniffAvatarMime(bytes: Uint8Array): AvatarMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47
    && bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A)
    return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF)
    return 'image/jpeg'
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
    return 'image/webp'
  return null
}

export type DecodedAvatar =
  | { ok: true, bytes: Uint8Array, mime: AvatarMime }
  | { ok: false, error: string }

/**
 * Turn the request's `image` field into checked bytes. Accepts bare base64 or a
 * `data:image/...;base64,` URL, since a canvas hands back the latter.
 */
export function decodeAvatar(input: unknown): DecodedAvatar {
  if (typeof input !== 'string' || !input)
    return { ok: false, error: 'No image was sent.' }
  const base64 = input.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')
  // Four base64 characters carry three bytes; refuse before decoding anything big.
  if (base64.length > Math.ceil(AVATAR_MAX_BYTES / 3) * 4)
    return { ok: false, error: 'That image is too large. Pick one under 512 KB after cropping.' }
  if (!/^[A-Z0-9+/]+={0,2}$/i.test(base64))
    return { ok: false, error: 'The image could not be read.' }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  if (!bytes.length || bytes.length > AVATAR_MAX_BYTES)
    return { ok: false, error: 'That image is too large. Pick one under 512 KB after cropping.' }
  const mime = sniffAvatarMime(bytes)
  if (!mime)
    return { ok: false, error: 'Use a PNG, JPEG or WebP image.' }
  return { ok: true, bytes, mime }
}

/** The URL the app draws for this user's upload. `v` busts caches on replace. */
export function avatarUrl(userId: number | string, updatedAt: Date | string | null | undefined): string {
  const stamp = updatedAt ? new Date(updatedAt).getTime() : 0
  return `/api/avatars/${encodeURIComponent(String(userId))}?v=${Number.isFinite(stamp) ? stamp : 0}`
}

export async function saveAvatar(userId: number, bytes: Uint8Array, mime: AvatarMime): Promise<string> {
  const rows = (await db.unsafe(
    `INSERT INTO user_avatars (user_id, mime, data, updated_at) VALUES ($1, $2, $3, NOW())
     ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = NOW()
     RETURNING updated_at`,
    [userId, mime, Buffer.from(bytes)],
  )) as unknown as Array<{ updated_at: Date | string }>
  return avatarUrl(userId, rows?.[0]?.updated_at ?? new Date())
}

export async function deleteAvatar(userId: number): Promise<void> {
  await db.unsafe('DELETE FROM user_avatars WHERE user_id = $1', [userId])
}

export async function readAvatar(userId: number): Promise<{ mime: string, data: Uint8Array, updatedAt: Date } | null> {
  const rows = (await db.unsafe(
    'SELECT mime, data, updated_at FROM user_avatars WHERE user_id = $1 LIMIT 1',
    [userId],
  )) as unknown as Array<{ mime: string, data: Uint8Array, updated_at: Date | string }>
  const row = rows?.[0]
  if (!row)
    return null
  return { mime: String(row.mime), data: new Uint8Array(row.data), updatedAt: new Date(row.updated_at) }
}

/**
 * The picture to draw for a user: their upload first, then a social-login
 * photo if that column exists and holds an https URL, else '' for initials.
 * Never throws; each read fails on its own, so a missing table or column only
 * costs that one source.
 */
export async function avatarFor(userId: number): Promise<{ url: string, uploaded: boolean }> {
  try {
    const rows = (await db.unsafe('SELECT updated_at FROM user_avatars WHERE user_id = $1 LIMIT 1', [userId])) as unknown as Array<{ updated_at: Date | string }>
    if (rows?.[0])
      return { url: avatarUrl(userId, rows[0].updated_at), uploaded: true }
  }
  catch { /* table not migrated yet: fall through */ }
  try {
    const raw = String((await db.unsafe('SELECT avatar FROM users WHERE id = $1 LIMIT 1', [userId]))?.[0]?.avatar || '')
    if (/^https:\/\//.test(raw))
      return { url: raw, uploaded: false }
  }
  catch { /* no avatar column in this schema */ }
  return { url: '', uploaded: false }
}
