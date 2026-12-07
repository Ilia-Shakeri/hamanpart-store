import test from 'node:test'
import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createApp } from '../server/app.mjs'
import { hashPassword } from '../server/auth.mjs'
import { createStore } from '../server/store.mjs'

const html = '<!doctype html><html lang="fa"><title>فروشگاه آزمون</title><div id="root">صفحه آزمون</div></html>'
const javascript = `const message = 'static-cache-test';\n${'console.log(message);\n'.repeat(200)}`

async function fixture(t, options = {}) {
  const temporary = await mkdtemp(join(tmpdir(), 'autokala-static-'))
  const distPath = join(temporary, 'dist')
  let app
  t.after(async () => {
    await app?.close()
    const target = resolve(temporary)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-static-`))
    await rm(target, { recursive: true, force: true })
  })
  await mkdir(join(distPath, 'assets'), { recursive: true })
  await writeFile(join(distPath, 'index.html'), html)
  await writeFile(join(distPath, 'assets', 'app-test123.js'), javascript)
  await writeFile(join(distPath, '.env'), 'PRIVATE_FILE_MUST_NOT_LEAK')
  await mkdir(join(temporary, 'private'))
  await writeFile(join(temporary, 'private', 'private.txt'), 'PRIVATE_PATH_MUST_NOT_LEAK')
  app = createApp({ dbPath: ':memory:', distPath, logger: { error() {} }, ...options })
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done))
  const port = app.server.address().port
  function request(path, { method = 'GET', headers = {}, data } = {}) {
    return new Promise((done, reject) => {
      const body = data === undefined ? null : Buffer.from(JSON.stringify(data))
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: { ...(body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {}), ...headers } }, (res) => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
        res.on('error', reject)
      })
      req.setTimeout(10000, () => req.destroy(new Error('HTTP test timeout')))
      req.on('error', reject)
      req.end(body)
    })
  }
  return { app, temporary, distPath, request }
}

test('versioned assets gzip correctly, HEAD stays empty and ETag revalidates', async (t) => {
  const f = await fixture(t)
  const path = '/assets/app-test123.js'
  const encoded = await f.request(path, { headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(encoded.status, 200)
  assert.equal(encoded.headers['content-encoding'], 'gzip')
  assert.equal(gunzipSync(encoded.body).toString(), javascript)
  assert.ok(encoded.body.length < Buffer.byteLength(javascript))
  assert.match(encoded.headers['cache-control'], /max-age=31536000, immutable/)
  assert.equal(encoded.headers.vary, 'Accept-Encoding')
  assert.match(encoded.headers['content-type'], /javascript/)
  const plain = await f.request(path, { headers: { 'Accept-Encoding': 'gzip;q=0' } })
  assert.equal(plain.status, 200)
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(plain.body.toString(), javascript)
  const fractional = await f.request(path, { headers: { 'Accept-Encoding': 'br, gzip;q=0.5' } })
  assert.equal(fractional.status,200)
  assert.equal(fractional.headers['content-encoding'],'gzip')
  assert.equal(gunzipSync(fractional.body).toString(),javascript)
  const disabled = await f.request(path, { headers: { 'Accept-Encoding': 'gzip;q=0.000' } })
  assert.equal(disabled.headers['content-encoding'],undefined)
  const head = await f.request(path, { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(head.status, 200)
  assert.equal(head.body.length, 0)
  assert.equal(Number(head.headers['content-length']), encoded.body.length)
  const cached = await f.request(path, { headers: { 'If-None-Match': encoded.headers.etag } })
  assert.equal(cached.status, 304)
  assert.equal(cached.body.length, 0)
  assert.equal(cached.headers.etag, encoded.headers.etag)
  const page = await f.request('/', { headers: { Accept: 'text/html' } })
  assert.equal(page.status, 200)
  assert.equal(page.headers['cache-control'], 'no-cache')
})

test('SPA navigation serves HTML while missing data, hidden files and traversal stay denied', async (t) => {
  const f = await fixture(t)
  const page = await f.request('/account/history', { headers: { Accept: 'text/html' } })
  assert.equal(page.status, 200)
  assert.equal(page.body.toString(), html)
  const data = await f.request('/account/history', { headers: { Accept: 'application/json' } })
  assert.equal(data.status, 404)
  assert.match(data.headers['content-type'], /application\/json/)
  for (const path of ['/.env', '/.git/config', '/%2eenv', '/..%2fprivate/private.txt', '/..%5cprivate%5cprivate.txt', '/%00', '/assets/missing.js']) {
    const result = await f.request(path, { headers: { Accept: 'text/html' } })
    assert.equal(result.status, 404, path)
    assert.equal(result.body.toString().includes('PRIVATE_'), false, path)
    assert.notEqual(result.body.toString(), html, path)
  }
  assert.equal((await f.request('/assets/app-test123.js', { method: 'POST', data: {} })).status, 405)
})

test('a directory link inside the static root cannot expose files outside it', async (t) => {
  const f = await fixture(t)
  await symlink(join(f.temporary, 'private'), join(f.distPath, 'escape'), process.platform === 'win32' ? 'junction' : 'dir')
  const result = await f.request('/escape/private.txt')
  assert.equal(result.status, 404)
  assert.equal(result.body.toString().includes('PRIVATE_PATH_MUST_NOT_LEAK'), false)
})

test('production keeps security headers, secure cookies and the explicit write origin boundary', async (t) => {
  const allowed = 'https://shop.example.test'
  const f = await fixture(t, { production: true, secureCookies: true, publicHost: 'shop.example.test', adminHost: 'admin.shop.example.test', allowedOrigins: [allowed] })
  const host = { Host: 'shop.example.test' }
  const page = await f.request('/', { headers: { ...host, Accept: 'text/html' } })
  assert.equal(page.status, 200)
  assert.equal(page.headers['x-content-type-options'], 'nosniff')
  assert.equal(page.headers['x-frame-options'], 'DENY')
  assert.equal(page.headers['strict-transport-security'], 'max-age=31536000')
  assert.match(page.headers['content-security-policy'], /script-src 'self'/)
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/)
  assert.match(page.headers['content-security-policy'], /connect-src 'self'/)
  assert.equal(/https?:|unsafe-eval/.test(page.headers['content-security-policy']), false)
  const quote = { items: [{ productId: 1, quantity: 1 }] }
  assert.equal((await f.request('/api/quote', { method: 'POST', data: quote, headers: { ...host, Origin: 'http://localhost:8443' } })).status, 403)
  assert.equal((await f.request('/api/quote', { method: 'POST', data: quote, headers: { ...host, Origin: 'https://wrong.example.test' } })).status, 403)
  assert.equal((await f.request('/api/quote', { method: 'POST', data: quote, headers: { ...host, Origin: allowed } })).status, 503)
  const account = { name: 'کاربر آزمون', email: 'secure@example.test', password: 'static-test-password-1234' }
  f.app.store.db.prepare("INSERT INTO users(name,email,password_hash,role,created_at) VALUES (?,?,?,'customer',?)").run(account.name,account.email,await hashPassword(account.password),new Date().toISOString())
  const login = await f.request('/api/auth/login', { method: 'POST', headers: { ...host, Origin: allowed }, data: account })
  assert.equal(login.status, 200)
  const cookie = login.headers['set-cookie'].join(';')
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /SameSite=Lax/)
  assert.match(cookie, /; Secure/)
})

test('production readiness rejects a missing site build while liveness remains up', async (t) => {
  const f = await fixture(t,{production:true,secureCookies:true,publicHost:'shop.example.test',adminHost:'admin.shop.example.test'})
  const headers = {Host:'shop.example.test'}
  assert.equal((await f.request('/health/ready',{headers})).status,200)
  await rm(join(f.distPath,'index.html'))
  assert.equal((await f.request('/health/live',{headers})).status,200)
  const missing = await f.request('/health/ready',{headers})
  assert.equal(missing.status,503)
  assert.deepEqual(JSON.parse(missing.body.toString()),{ready:false,staticBuilt:false})
  await mkdir(join(f.distPath,'index.html'))
  assert.equal((await f.request('/health/ready',{headers})).status,503)
})

test('production refuses a demo database and leaves it available to local mode', async t => {
  const f = await fixture(t)
  const dbPath = join(f.temporary,'demo.sqlite')
  const store = createStore({dbPath,seed:true})
  store.close()
  assert.throws(()=>createApp({dbPath,production:true,secureCookies:true,publicHost:'shop.example.test',adminHost:'admin.shop.example.test'}),/database without demo data/)
  const reopened = createStore({dbPath})
  try { assert.equal(reopened.catalog().products.length,12) } finally { reopened.close() }
})

test('pages open for clients that accept anything while explicit data requests stay 404', async (t) => {
  const f = await fixture(t)
  for (const method of ['GET', 'HEAD']) {
    for (const Accept of [undefined, '*/*', 'text/*', 'text/html', 'application/xhtml+xml, TEXT/HTML;q=0.9', 'image/webp, */*;q=0.8']) {
      for (const path of ['/', '/account/history']) {
        const page = await f.request(path, { method, headers: Accept ? { Accept } : {} })
        assert.equal(page.status, 200, `${method} ${path} ${Accept}`)
        assert.match(page.headers['content-type'], /text\/html/)
        assert.equal(page.body.toString(), method === 'GET' ? html : '')
      }
    }
    for (const Accept of ['application/json', 'image/*', 'text/html;q=0', '*/*;q=0.0']) assert.equal((await f.request('/account/history', { method, headers: { Accept } })).status, 404, Accept)
  }
  assert.equal((await f.request('/.env')).status, 404)
  assert.equal((await f.request('/admin')).status, 404)
  const refused = await f.request('/', { method: 'POST', data: {} })
  assert.equal(refused.status, 405)
  assert.equal(refused.headers.allow, 'GET, HEAD')
})

test('only photos named by their content hash are cached for good', async (t) => {
  const f = await fixture(t)
  await mkdir(join(f.distPath, 'products'))
  const cache = async path => (await f.request(path)).headers['cache-control']
  for (const name of ['oil-e0a40c654b.jpg', 'brake-pads-16c9e6f544.jpg']) {
    await writeFile(join(f.distPath, 'products', name), 'photo')
    assert.equal(await cache(`/products/${name}`), 'public, max-age=31536000, immutable', name)
  }
  for (const name of ['oil.jpg', 'oil-e0a40c654.jpg', 'oil-e0a40c654bb.jpg', 'oil-E0A40C654B.jpg', 'oil-e0a40c654b.png', 'credits.json']) {
    await rm(join(f.distPath, 'products', 'oil-e0a40c654b.jpg'), { force: true })
    await writeFile(join(f.distPath, 'products', name), 'photo')
    assert.equal(await cache(`/products/${name}`), 'no-cache', name)
  }
  await writeFile(join(f.distPath, 'garage.webp'), 'photo')
  assert.equal(await cache('/garage.webp'), 'no-cache')
})
