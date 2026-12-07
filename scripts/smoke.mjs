// Measures the built shop, then starts the server as a real process, in development and production settings, on a temporary database.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'

const ROOT = resolve(import.meta.dirname, '..')
const FIRST_LOAD_LIMIT = 140000
// The shop screen is imported by the entry script, so a first visit loads both and everything they import statically.
function checkFirstLoad() {
  const assets = join(ROOT, 'dist/assets')
  const scripts = new Set([...readFileSync(join(ROOT, 'dist/index.html'), 'utf8').matchAll(/assets\/([\w.-]+\.js)/g)].map(match => match[1]))
  const shop = readdirSync(assets).filter(name => /^Storefront-.*\.js$/.test(name))
  if (!scripts.size || shop.length !== 1) throw new Error('the entry or Storefront script is not where the first-load check expects it')
  scripts.add(shop[0])
  let bytes = 0
  for (const name of scripts) {
    const source = readFileSync(join(assets, name))
    for (const [, imported] of source.toString().matchAll(/(?:from|import)\s*["'`]\.\/([\w.-]+\.js)["'`]/g)) scripts.add(imported)
    bytes += gzipSync(source).length
  }
  const size = `${(bytes / 1000).toFixed(1)} kB of gzipped JavaScript in ${scripts.size} files`
  if (bytes > FIRST_LOAD_LIMIT) throw new Error(`the first shop visit loads ${size}; the limit is ${FIRST_LOAD_LIMIT / 1000} kB (docs/RUNBOOK.md)`)
  console.log(`First shop visit: ${size}`)
}
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise(done => server.close(done))
  return port
}
const get = (port, host, path) => new Promise((done, reject) => {
  const call = request({ host: '127.0.0.1', port, path, headers: { Host: host, Accept: 'text/html,application/json' }, timeout: 5000 }, response => {
    let body = ''
    response.setEncoding('utf8').on('data', chunk => { body += chunk }).on('end', () => done({ status: response.statusCode, body })).on('error', reject)
  })
  call.on('timeout', () => call.destroy(new Error(`${path} timed out`))).on('error', reject).end()
})

async function check(name, shop, admin, extra) {
  const directory = mkdtempSync(join(tmpdir(), 'hamanpart-smoke-'))
  const port = await freePort()
  const env = { ...process.env, HOST: '127.0.0.1', PORT: String(port), DB_PATH: join(directory, 'store.sqlite'), PUBLIC_HOST: shop, ADMIN_HOST: admin, ALLOWED_ORIGINS: '', ...extra }
  const child = spawn(process.execPath, [join(ROOT, 'server/index.mjs')], { cwd: ROOT, env, stdio: 'inherit' })
  const exited = once(child, 'exit')
  try {
    let ready
    for (const deadline = Date.now() + 20000; !ready; await delay(100)) {
      if (child.exitCode !== null || child.signalCode) throw new Error('the server stopped before it was ready')
      ready = await get(port, shop, '/health/ready').catch(() => null)
      if (!ready && Date.now() > deadline) throw new Error('the server did not answer within 20 seconds')
    }
    const state = JSON.parse(ready.body)
    if (ready.status !== 200 || !state.ready || !state.staticBuilt) throw new Error(`/health/ready answered ${ready.status} ${ready.body}`)
    for (const [host, path, status, text] of [[shop, '/', 200, 'id="root"'], [shop, '/api/catalog', 200, '"products"'], [admin, '/', 200, 'id="root"'], [shop, '/api/admin/orders', 404, ''], ['unknown.example.test', '/', 421, '']]) {
      const answer = await get(port, host, path)
      if (status === 200 && path === '/' && /<script(?![^>]*\ssrc=)|garage\.webp/.test(answer.body)) throw new Error('the page shell has an inline script or the shop hero, which the CSP and the admin host forbid')
      if (answer.status !== status || !answer.body.includes(text)) throw new Error(`${host}${path} answered ${answer.status}, expected ${status}`)
    }
    child.kill('SIGTERM')
    const [code] = await Promise.race([exited, delay(12000, ['timeout'], { ref: false })])
    // Windows has no SIGTERM; kill() ends the process at once there.
    if (process.platform !== 'win32' && code !== 0) throw new Error(`the server closed with ${code}`)
    console.log(`Smoke check passed: ${name}`)
  } finally {
    if (child.exitCode === null && !child.signalCode) { child.kill('SIGKILL'); await exited }
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

try {
  checkFirstLoad()
  await check('development', '127.0.0.1', 'localhost', { NODE_ENV: 'development', SECURE_COOKIES: 'false', TRUST_PROXY: 'false' })
  await check('production', 'shop.example.test', 'admin.example.test', { NODE_ENV: 'production', SECURE_COOKIES: 'true', TRUST_PROXY: 'true' })
} catch (error) { console.error(`Smoke check failed: ${error.message}`); process.exitCode = 1 }
