import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'

// bunfig's run.bun=true puts a Bun-backed `node` shim on PATH for package
// scripts. Lighthouse must run on Node, without the application's Bun preload.
// Remove only directories whose node executable resolves to this Bun binary.
const bunExecutable = realpathSync(process.execPath)
const lighthouseEnv = {
  ...process.env,
  PATH: (process.env.PATH || '').split(delimiter).filter((directory) => {
    const executable = resolve(directory, 'node')
    return !existsSync(executable) || realpathSync(executable) !== bunExecutable
  }).join(delimiter),
}
const runtime = Bun.spawn(['node', '-p', 'process.versions.bun ? "bun" : process.version'], {
  env: lighthouseEnv,
  stdout: 'pipe',
  stderr: 'inherit',
})
const nodeVersion = (await new Response(runtime.stdout).text()).trim()
if (await runtime.exited !== 0 || !/^v\d+\./.test(nodeVersion))
  throw new Error('Lighthouse requires Node.js, not the Bun node shim.')
console.log(`Lighthouse runtime: Node.js ${nodeVersion}`)

const categories = ['performance', 'accessibility', 'best-practices', 'seo'] as const
const root = resolve('dist')
const output = resolve('storage/logs/lighthouse')
const runs = 3
const minimum = 0.95
const target = process.env.LIGHTHOUSE_URL
if (!target && !existsSync(resolve(root, 'index.html')))
  throw new Error('Build the application before running Lighthouse.')
mkdirSync(output, { recursive: true })

// Match the deployed static site's compressed text responses. No resources,
// scripts or Lighthouse audits are excluded. Use LIGHTHOUSE_URL to audit a
// deployed URL, including its real server latency and third-party integrations.
const server = target ? undefined : Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    const base = resolve(root, `.${pathname}`)
    if (base !== root && !base.startsWith(`${root}/`))
      return new Response('Not found', { status: 404 })
    const file = [base, `${base}.html`, resolve(base, 'index.html')]
      .find(path => existsSync(path) && statSync(path).isFile())
    if (!file)
      return new Response('Not found', { status: 404 })
    const asset = Bun.file(file)
    const headers = new Headers({ 'Content-Type': asset.type, 'Vary': 'Accept-Encoding' })
    if (/\.(?:html|css|js|svg|json)$/.test(file) && request.headers.get('accept-encoding')?.includes('gzip')) {
      headers.set('Content-Encoding', 'gzip')
      return new Response(Bun.gzipSync(await asset.arrayBuffer()), { headers })
    }
    return new Response(asset, { headers })
  },
})
const url = target || `http://127.0.0.1:${server!.port}/`
const results: Array<{ profile: string, run: number, scores: Record<string, number> }> = []
const failures: string[] = []
try {
  for (const profile of ['mobile', 'desktop']) {
    for (let run = 1; run <= runs; run++) {
      const path = resolve(output, `${profile}-${run}`)
      const command = ['npx', '--yes', 'lighthouse@13.0.3', url,
        '--chrome-flags=--headless --no-sandbox', '--save-assets', '--output=json', '--output=html',
        `--output-path=${path}`, '--quiet']
      if (profile === 'desktop') command.push('--preset=desktop')
      const child = Bun.spawn(command, { env: lighthouseEnv, stdout: 'inherit', stderr: 'inherit' })
      if (await child.exited !== 0) throw new Error(`Lighthouse failed: ${profile} run ${run}`)
      const report = JSON.parse(readFileSync(`${path}.report.json`, 'utf8'))
      if (report.runtimeError) throw new Error(JSON.stringify(report.runtimeError))
      const scores: Record<string, number> = {}
      for (const category of categories) {
        const score = report.categories?.[category]?.score
        if (typeof score !== 'number') throw new Error(`Missing ${category} score`)
        scores[category] = Math.round(score * 100)
        if (score < minimum) failures.push(`${profile} run ${run}: ${category} ${scores[category]} < 95`)
      }
      results.push({ profile, run, scores })
      console.log(`${profile} run ${run}: ${JSON.stringify(scores)}`)
    }
  }
}
finally {
  server?.stop(true)
  writeFileSync(resolve(output, 'summary.json'), `${JSON.stringify({ url, minimum: 95, runs, results, failures }, null, 2)}\n`)
  const lines = ['## Lighthouse', '', 'All four categories must reach 95 in **every** run. Mobile uses Lighthouse’s default simulated throttling.', '',
    '| Profile | Run | Performance | Accessibility | Best practices | SEO |', '|---|---:|---:|---:|---:|---:|',
    ...results.map(result => `| ${result.profile} | ${result.run} | ${categories.map(category => result.scores[category]).join(' | ')} |`), '', ...failures]
  const summary = `${lines.join('\n').trimEnd()}\n`
  writeFileSync(resolve(output, 'summary.md'), summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
}
if (failures.length) throw new Error(failures.join('\n'))
