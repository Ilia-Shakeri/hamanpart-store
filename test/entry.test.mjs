import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { connect } from 'node:net'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { productionWarnings } from '../server/environment.mjs'
import { createApp } from '../server/app.mjs'

const entry = resolve(import.meta.dirname, '../server/index.mjs')
const posix = process.platform !== 'win32'

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'autokala-entry-'))
  const children = []
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) { const closed = once(child, 'close'); child.kill('SIGKILL'); await closed }
    const target = resolve(directory)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-entry-`))
    await rm(target, { recursive: true, force: true })
  })
  function start(env) {
    const child = spawn(process.execPath, ['--no-warnings', entry], { cwd: directory, env: { ...process.env, NODE_ENV: '', PORT: '', HOST: '', DB_PATH: '', PUBLIC_HOST: '', ADMIN_HOST: '', SECURE_COOKIES: '', TRUST_PROXY: '', ALLOWED_ORIGINS: '', ...env } })
    children.push(child)
    const run = { child, output: '', closed: once(child, 'close') }
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { run.output += chunk })
    run.ready = new Promise((done, reject) => {
      child.stdout.on('data', () => { if (run.output.includes('Store ready')) done() })
      run.closed.then(() => reject(new Error(run.output)))
    })
    run.ready.catch(() => {})
    return run
  }
  return { directory, start }
}

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise(done => server.close(done))
  return String(port)
}

const production = { NODE_ENV: 'production', PUBLIC_HOST: 'shop.example.test', ADMIN_HOST: 'admin.shop.example.test', SECURE_COOKIES: 'true', TRUST_PROXY: 'true' }

test('the server entry refuses a bad port, a production database path that is not absolute and a bad origin list', async t => {
  const f = await fixture(t)
  const local = { DB_PATH: join(f.directory, 'never.sqlite') }
  const port = await freePort()
  for (const [env, message] of [
    ...['abc', '0', '-1', '3001.5', '65536'].map(value => [{ ...local, PORT: value }, /PORT invalid/]),
    [{ ...production, PORT: port }, /absolute DB_PATH/],
    [{ ...production, PORT: port, DB_PATH: 'data/store.sqlite' }, /absolute DB_PATH/],
    [{ ...local, NODE_ENV: 'production', PORT: port }, /PUBLIC_HOST, ADMIN_HOST and SECURE_COOKIES/],
    [{ ...local, PORT: port, ALLOWED_ORIGINS: 'https://shop.example.test,null' }, /ALLOWED_ORIGINS/],
  ]) {
    const run = f.start(env)
    await Promise.race([run.closed, run.ready])
    assert.equal(run.child.exitCode, 1, JSON.stringify(env))
    assert.match(run.output, message)
  }
  assert.deepEqual(await readdir(f.directory), [])
})

test('the server entry answers health checks, reports a busy port and stops cleanly', async t => {
  const f = await fixture(t)
  const port = await freePort()
  const dbPath = join(f.directory, 'data', 'store.sqlite')
  const run = f.start({ ...production, TRUST_PROXY: '', PORT: port, DB_PATH: dbPath })
  await run.ready
  assert.match(run.output, /Warning: TRUST_PROXY/)
  // fetch replaces Host, so the proxy's header is sent by hand.
  const socket = connect(Number(port), '127.0.0.1')
  socket.end('GET /health/live HTTP/1.1\r\nHost: shop.example.test\r\nConnection: close\r\n\r\n')
  let reply = ''
  for await (const chunk of socket) reply += chunk
  assert.match(reply, /^HTTP\/1\.1 200 /)
  if (posix) {
    assert.equal((await stat(dbPath)).mode & 0o077, 0)
    assert.equal((await stat(join(f.directory, 'data'))).mode & 0o077, 0)
  }
  const second = f.start({ PORT: port, DB_PATH: join(f.directory, 'second.sqlite') })
  await second.closed
  assert.equal(second.child.exitCode, 1)
  assert.match(second.output, /EADDRINUSE/)
  if (!posix) return
  run.child.kill('SIGTERM')
  await run.closed
  assert.equal(run.child.exitCode, 0, run.output)
  assert.deepEqual(await readdir(join(f.directory, 'data')), ['store.sqlite'])
})

test('closing drops an unfinished request after the grace period', { timeout: 10000 }, async t => {
  const app = createApp({ dbPath: ':memory:', inquiryMode: false, logger: { error() {} }, shutdownGraceMs: 20 })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const socket = connect(app.server.address().port, '127.0.0.1')
  t.after(() => socket.destroy())
  socket.on('error', () => {})
  const received = once(app.server, 'request')
  socket.write('POST /api/quote HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{')
  await received
  const dropped = once(socket, 'close')
  await app.close()
  await dropped
})

test('production warns about a public bind address and missing proxy trust only', () => {
  assert.deepEqual(productionWarnings({ ...production, HOST: '127.0.0.1' }), [])
  assert.deepEqual(productionWarnings({ HOST: '0.0.0.0' }), [])
  assert.match(productionWarnings({ ...production, HOST: '0.0.0.0' }).join(), /^HOST=0\.0\.0\.0/)
  assert.match(productionWarnings({ ...production, TRUST_PROXY: '' }).join(), /^TRUST_PROXY/)
})
