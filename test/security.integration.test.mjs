import test from 'node:test'
import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createApp } from '../server/app.mjs'
import { hashPassword } from '../server/auth.mjs'
import { createStore } from '../server/store.mjs'

async function fixture(t, options = {}) {
  const app = createApp({ dbPath: ':memory:', inquiryMode: false, logger: { error() {} }, ...options })
  await new Promise(done => app.server.listen(0, '127.0.0.1', done))
  t.after(() => app.close())
  const port = app.server.address().port
  function request(path, { host = `127.0.0.1:${port}`, method = 'GET', data, headers = {} } = {}) {
    return new Promise((done, reject) => {
      const bytes = data === undefined ? undefined : Buffer.from(JSON.stringify(data))
      const req = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: { Host: host, ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': bytes.length } : {}), ...headers } }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => { const text = Buffer.concat(chunks).toString(); done({ status: res.statusCode, headers: res.headers, data: text ? (/application\/json/.test(res.headers['content-type']) ? JSON.parse(text) : text) : null }) })
        res.on('error', reject)
      })
      req.setTimeout(10000, () => req.destroy(new Error('HTTP test timeout')))
      req.on('error', reject)
      req.end(bytes)
    })
  }
  const credentials = { email: `admin-${randomUUID()}@example.test`, password: `test-${randomUUID()}` }
  app.store.db.prepare('INSERT INTO users(name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)').run('مدیر آزمون', credentials.email, await hashPassword(credentials.password), 'admin', new Date().toISOString())
  return { ...app, port, request, credentials, adminHost: `localhost:${port}` }
}

test('admin pages and API stay absent on public host; only admin host accepts an admin login', async t => {
  const f = await fixture(t)
  for (const path of ['/admin', '/admin/orders', '/%61dmin', '/api/admin', '/api/admin/overview']) assert.equal((await f.request(path, { headers: { Accept: 'text/html' } })).status, 404, path)
  const blocked = await f.request('/api/auth/login', { method: 'POST', data: f.credentials })
  assert.equal(blocked.status, 401)
  assert.equal(blocked.headers['set-cookie'], undefined)
  const context = await f.request('/api/context')
  assert.equal(context.status, 200)
  assert.equal(context.data.isAdminHost, false)
  assert.equal('adminOrigin' in context.data, false)
  const login = await f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: f.credentials })
  assert.equal(login.status, 200)
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  assert.match(cookie, /^autokala_admin_session=/)
  assert.match(login.headers['set-cookie'][0], /; HttpOnly; SameSite=Strict; Path=\/;/)
  assert.equal(/Domain=/i.test(login.headers['set-cookie'][0]), false)
  assert.equal((await f.request('/api/admin/overview', { host: f.adminHost, headers: { Cookie: cookie } })).status, 200)
  assert.equal((await f.request('/api/session', { headers: { Cookie: cookie } })).data.user, null)
  assert.equal((await f.request('/api/admin/overview', { headers: { Cookie: cookie } })).status, 404)
  assert.equal((await f.request('/api/session', { headers: { Cookie: cookie.replace('autokala_admin_session=', 'autokala_session=') } })).data.user, null)
  assert.equal((await f.request('/api/context', { host: f.adminHost })).data.isAdminHost, true)
})

test('customers cannot sign in or register on the admin host; copied customer cookies cannot authorize it', async t => {
  const f = await fixture(t)
  const data = { name: 'خریدار آزمون', email: 'customer@example.test', password: `test-${randomUUID()}`, role: 'admin' }
  assert.equal((await f.request('/api/auth/register', { host: f.adminHost, method: 'POST', data })).status, 404)
  const registered = await f.request('/api/auth/register', { method: 'POST', data })
  assert.equal(registered.status, 201)
  assert.equal(registered.data.user.role, 'customer')
  const cookie = registered.headers['set-cookie'][0].split(';')[0]
  assert.equal((await f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data })).status, 401)
  assert.equal((await f.request('/api/admin/overview', { host: f.adminHost, headers: { Cookie: cookie } })).status, 401)
  assert.equal((await f.request('/api/session', { host: f.adminHost, headers: { Cookie: cookie.replace('autokala_session=', 'autokala_admin_session=') } })).data.user, null)
})

test('unknown hosts and forwarded-host spoofing cannot select the admin surface', async t => {
  const f = await fixture(t, { trustProxy: true })
  for (const host of ['wrong.example.test', 'localhost.attacker.test', '127.0.0.1.attacker.test', 'localhost.', 'localhost:0']) assert.equal((await f.request('/api/context', { host })).status, 421, host)
  const spoofed = await f.request('/api/admin/overview', { headers: { 'X-Forwarded-Host': f.adminHost } })
  assert.equal(spoofed.status, 404)
  const context = await f.request('/api/context', { headers: { 'X-Forwarded-Host': f.adminHost } })
  assert.equal(context.data.isAdminHost, false)
})

test('admin writes require its own origin even when another origin is allowed for the shop', async t => {
  const f = await fixture(t, { allowedOrigins: ['https://shop.example.test'] })
  const login = await f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: f.credentials })
  assert.equal(login.status, 200)
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  assert.equal((await f.request('/api/admin/settings', { host: f.adminHost, method: 'PATCH', data: { shippingFee: 30000 }, headers: { Cookie: cookie, Origin: 'https://shop.example.test' } })).status, 403)
  assert.equal((await f.request('/api/admin/settings', { host: f.adminHost, method: 'PATCH', data: { shippingFee: 30000 }, headers: { Cookie: cookie, Origin: `http://${f.adminHost}` } })).status, 200)
  assert.equal((await f.request('/api/session', { host: f.adminHost, headers: { Cookie: `${cookie}; ${cookie}` } })).data.user, null)
  assert.equal((await f.request('/api/auth/logout', { host: f.adminHost, method: 'POST', data: {}, headers: { Cookie: cookie } })).status, 200)
  assert.equal((await f.request('/api/admin/overview', { host: f.adminHost, headers: { Cookie: cookie } })).status, 401)
})

test('production fails closed until distinct DNS hosts and secure cookies are configured', async t => {
  for (const options of [
    { production: true },
    { production: true, publicHost: 'shop.example.test', adminHost: 'shop.example.test', secureCookies: true },
    { production: true, publicHost: 'shop.example.test', adminHost: 'admin.shop.example.test', secureCookies: false },
    { production: true, publicHost: '127.0.0.1', adminHost: 'localhost', secureCookies: true },
  ]) assert.throws(() => createApp({ dbPath: ':memory:', ...options }))
  const f = await fixture(t, { production: true, publicHost: 'shop.example.test', adminHost: 'admin.shop.example.test', secureCookies: true, trustProxy: true })
  assert.equal((await f.request('/api/context')).status, 421)
  const context = await f.request('/api/context', { host: 'admin.shop.example.test' })
  assert.equal(context.data.publicOrigin, 'https://shop.example.test')
  const login = await f.request('/api/auth/login', { host: 'admin.shop.example.test', method: 'POST', data: f.credentials })
  assert.equal(login.status, 200)
  assert.match(login.headers['set-cookie'][0], /^__Host-autokala_admin_session=/)
  assert.match(login.headers['set-cookie'][0], /; SameSite=Strict;.*; Secure/)
  assert.equal(/Domain=/i.test(login.headers['set-cookie'][0]), false)
})

test('phone-inquiry production accepts newsletter consent while online orders stay closed', async t => {
  const host = 'shop.example.test'
  const adminHost = 'admin.shop.example.test'
  const f = await fixture(t, { production:true, inquiryMode:true, publicHost:host, adminHost, secureCookies:true })
  const catalog = await f.request('/api/catalog', {host})
  assert.deepEqual(catalog.data.products, [])
  assert.equal(catalog.data.settings.demo, false)
  assert.equal(catalog.data.settings.checkoutOpen, false)
  assert.equal(catalog.data.settings.freeShippingThreshold, null)
  for (const path of ['/api/orders','/api/quote','/api/auth/register']) {
    const response = await f.request(path, {host,method:'POST',data:{}})
    assert.equal(response.status,503,path)
  }
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM orders').get().count,0)
  assert.equal(f.store.db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='customer'").get().count,0)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS count FROM subscribers').get().count,0)
  const subscription = await f.request('/api/subscribe',{host,method:'POST',data:{phone:'09121112233',consent:true}})
  assert.equal(subscription.status,201)
  const login = await f.request('/api/auth/login', {host:adminHost,method:'POST',data:f.credentials})
  assert.equal(login.status,200)
  const headers = {Cookie:login.headers['set-cookie'][0].split(';')[0], Origin:`https://${adminHost}`}
  const patch = (path,data) => f.request(path,{host:adminHost,method:'PATCH',headers,data})
  assert.equal((await patch('/api/admin/settings',{checkoutOpen:true})).status,400)
  assert.equal((await patch('/api/admin/orders/AK-TEST-0001',{status:'paid'})).status,409)
  const shipping = {shippingFee:42000,freeShippingThreshold:null,shippingMethod:'روش آزمون',shippingPolicy:'شرایط ارسال آزمون',returnsPolicy:'شرایط بازگشت آزمون',contactPhone:'+98 21 1234 5678',contactEmail:'support@example.test',contactAddress:'نشانی عمومی آزمون'}
  assert.equal((await patch('/api/admin/settings',shipping)).status,200)
  const updated = await f.request('/api/catalog',{host,headers:{'If-None-Match':catalog.headers.etag}})
  assert.equal(updated.status,200)
  for (const [key,value] of Object.entries(shipping)) assert.equal(updated.data.settings[key],key==='contactPhone'?'02112345678':value)
  assert.equal(updated.data.settings.checkoutOpen,false)
})

const production = { production: true, publicHost: 'shop.example.test', adminHost: 'admin.shop.example.test', secureCookies: true }
const cookieOf = response => response.headers['set-cookie'][0].split(';')[0]
const from = address => ({ 'X-Forwarded-For': address })

test('wrong shop passwords cannot lock the admin out and each surface keeps its own limit', async t => {
  const f = await fixture(t, { ...production, trustProxy: true })
  const login = (host, address, password = 'wrong-password-long') => f.request('/api/auth/login', { host, method: 'POST', data: { ...f.credentials, password }, headers: from(address) })
  for (let i = 0; i < 20; i++) assert.equal((await login('shop.example.test', `198.51.100.${i + 1}`)).status, 401)
  const blocked = await login('shop.example.test', '198.51.100.99')
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers['retry-after']) > 850)
  assert.equal((await login('admin.shop.example.test', '203.0.113.5', f.credentials.password)).status, 200)
  for (let i = 0; i < 15; i++) await login('shop.example.test', '203.0.113.6')
  assert.equal((await login('shop.example.test', '203.0.113.6')).status, 429)
  assert.equal((await login('admin.shop.example.test', '203.0.113.6', f.credentials.password)).status, 200)
})

test('correct logins use no budget and do not give back failed ones', async t => {
  const f = await fixture(t)
  const login = password => f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: { ...f.credentials, password } })
  for (let i = 0; i < 21; i++) assert.equal((await login(f.credentials.password)).status, 200)
  for (let i = 0; i < 15; i++) {
    assert.equal((await login('wrong-password-long')).status, 401)
    if (i < 14) assert.equal((await login(f.credentials.password)).status, 200)
  }
  assert.equal((await login(f.credentials.password)).status, 429)
})

test('registrations, orders and all API requests stay limited per client', async t => {
  const f = await fixture(t, { trustProxy: true })
  const account = () => ({ name: 'کاربر آزمون', email: `${randomUUID()}@example.test`, password: `test-${randomUUID()}` })
  for (let i = 0; i < 15; i++) assert.equal((await f.request('/api/auth/register', { method: 'POST', data: account(), headers: from('198.51.100.1') })).status, 201)
  assert.equal((await f.request('/api/auth/register', { method: 'POST', data: account(), headers: from('198.51.100.1') })).status, 429)
  for (let i = 0; i < 20; i++) assert.equal((await f.request('/api/orders', { method: 'POST', data: {}, headers: from('198.51.100.2') })).status, 400)
  const order = await f.request('/api/orders', { method: 'POST', data: {}, headers: from('198.51.100.2') })
  assert.equal(order.status, 429)
  assert.ok(Number(order.headers['retry-after']) >= 1 && Number(order.headers['retry-after']) <= 60)
  for (let i = 0; i < 300; i++) assert.equal((await f.request('/api/context', { headers: from('198.51.100.3') })).status, 200)
  assert.equal((await f.request('/api/context', { headers: from('198.51.100.3') })).status, 429)
  assert.equal((await f.request('/api/context', { headers: from('198.51.100.4') })).status, 200)
})

test('a flood of addresses neither refuses new visitors nor clears login counters', async t => {
  const f = await fixture(t, { trustProxy: true })
  const wrong = { method: 'POST', data: { email: 'missing@example.test', password: 'short' }, headers: from('198.51.100.1') }
  for (let i = 0; i < 15; i++) assert.equal((await f.request('/api/auth/login', wrong)).status, 400)
  // Calling the handler directly keeps 20001 visitors fast.
  const visit = address => new Promise(done => {
    let status
    f.handler({ method: 'GET', url: '/api/context', headers: { host: `127.0.0.1:${f.port}`, 'x-forwarded-for': address }, socket: { remoteAddress: '127.0.0.1' } }, { setHeader() {}, writeHead(code) { status = code }, end() { done(status) } })
  })
  for (let i = 0; i < 20001; i++) assert.equal(await visit(`10.${i >> 16}.${i >> 8 & 255}.${i & 255}`), 200)
  assert.equal((await f.request('/api/context', { headers: from('203.0.113.9') })).status, 200)
  assert.equal((await f.request('/api/auth/login', wrong)).status, 429)
})

test('a forwarded address counts only from the loopback proxy and only when it is an address', async t => {
  const f = await fixture(t, { trustProxy: true })
  const visit = (remoteAddress, forwarded) => new Promise(done => {
    let status
    f.handler({ method: 'GET', url: '/api/context', headers: { host: `127.0.0.1:${f.port}`, 'x-forwarded-for': forwarded }, socket: { remoteAddress } }, { setHeader() {}, writeHead(code) { status = code }, end() { done(status) } })
  })
  for (const [remote, forwarded] of [['198.51.100.77', i => `10.0.${i >> 8}.${i & 255}`], ['127.0.0.1', i => `junk-${i}`]]) {
    for (let i = 0; i < 300; i++) assert.equal(await visit(remote, forwarded(i)), 200)
    assert.equal(await visit(remote, forwarded(300)), 429, remote)
  }
})

test('addresses in one IPv6 network share a limit and a neighbouring network does not', async t => {
  const f = await fixture(t, { trustProxy: true })
  const login = address => f.request('/api/auth/login', { method: 'POST', data: { email: 'missing@example.test', password: 'short' }, headers: from(address) })
  for (let i = 1; i <= 15; i++) assert.equal((await login(`2001:db8:1:2::${i.toString(16)}`)).status, 400)
  assert.equal((await login('2001:0DB8:1:2:ffff:eeee:dddd:cccc')).status, 429)
  assert.equal((await login('2001:db8:1:3::1')).status, 400)
  for (let i = 1; i <= 16; i++) assert.equal((await login(`::ffff:198.51.100.${i}`)).status, 400)
  assert.equal((await login('198.51.100.1')).status, 400)
})

test('an expired session is signed out and an admin session lasts eight hours', async t => {
  const f = await fixture(t)
  const sessions = () => f.store.db.prepare('SELECT * FROM sessions').all()
  const started = Date.now()
  const admin = await f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: f.credentials })
  const hours = (sessions()[0].expires_at - started) / 3600000
  assert.ok(hours >= 8 && hours < 8.1, String(hours))
  assert.match(admin.headers['set-cookie'][0], /Max-Age=28800/)
  const headers = { Cookie: cookieOf(admin) }
  assert.equal((await f.request('/api/admin/overview', { host: f.adminHost, headers })).status, 200)
  f.store.db.prepare('UPDATE sessions SET expires_at=?').run(Date.now() - 1)
  assert.equal((await f.request('/api/session', { host: f.adminHost, headers })).data.user, null)
  const denied = await f.request('/api/admin/overview', { host: f.adminHost, headers })
  assert.equal(denied.status, 401)
  assert.equal(denied.data.code, 'session_required')
  const customer = await f.request('/api/auth/register', { method: 'POST', data: { name: 'خریدار آزمون', email: 'session@example.test', password: `test-${randomUUID()}` } })
  assert.equal(customer.status, 201)
  assert.equal(sessions().length, 1)
  const days = (sessions()[0].expires_at - started) / 86400000
  assert.ok(days >= 14 && days < 14.01, String(days))
})

test('signing in again replaces the session it was made with and logout ends every presented one', async t => {
  const f = await fixture(t)
  const login = headers => f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: f.credentials, headers })
  const user = async cookie => (await f.request('/api/session', { host: f.adminHost, headers: { Cookie: cookie } })).data.user
  const count = () => f.store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n
  const first = cookieOf(await login({}))
  assert.equal((await f.request('/api/auth/login', { host: f.adminHost, method: 'POST', data: { ...f.credentials, password: 'wrong-password-long' }, headers: { Cookie: first } })).status, 401)
  assert.notEqual(await user(first), null)
  const second = cookieOf(await login({ Cookie: first }))
  assert.equal(await user(first), null)
  assert.notEqual(await user(second), null)
  assert.equal(count(), 1)
  const other = cookieOf(await login({}))
  assert.equal(count(), 2)
  assert.equal((await f.request('/api/auth/logout', { host: f.adminHost, method: 'POST', data: {}, headers: { Cookie: `${second}; ${other}` } })).status, 200)
  assert.equal(count(), 0)
})

test('shop orders and subscriptions do not exist on the admin host', async t => {
  const local = await fixture(t)
  const admin = { Cookie: cookieOf(await local.request('/api/auth/login', { host: local.adminHost, method: 'POST', data: local.credentials })) }
  const closed = await fixture(t, production)
  const order = { items: [{ productId: 1, quantity: 1 }], customer: { name: 'خریدار آزمون', email: 'buyer@example.test', phone: '09123456789', address: 'تهران، خیابان آزمون، پلاک ۱۲', postalCode: '1234567890' }, idempotencyKey: randomUUID() }
  for (const [f, host, headers] of [[local, local.adminHost, {}], [local, local.adminHost, admin], [closed, 'admin.shop.example.test', {}]]) {
    assert.equal((await f.request('/api/orders', { host, method: 'POST', data: order, headers })).status, 404)
    assert.equal((await f.request('/api/subscribe', { host, method: 'POST', data: { phone: '09123456789', consent: true }, headers })).status, 404)
    for (const table of ['orders', 'subscribers']) assert.equal(f.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0)
  }
})

test('the allowed origin list tolerates spacing and case and rejects anything that is not a web origin', async t => {
  const f = await fixture(t, { allowedOrigins: ['https://a.example.test', ' https://B.example.test/ ', ''] })
  const write = origin => f.request('/api/quote', { method: 'POST', data: { items: [{ productId: 1, quantity: 1 }] }, headers: { Origin: origin } })
  for (const origin of ['https://a.example.test', 'https://b.example.test']) assert.equal((await write(origin)).status, 200, origin)
  for (const origin of ['null', 'https://c.example.test', 'http://a.example.test']) assert.equal((await write(origin)).status, 403, origin)
  for (const value of ['null', '*', 'shop.example.test', 'localhost:3000', 'file:///tmp']) assert.throws(() => createApp({ dbPath: ':memory:', allowedOrigins: [value] }), /ALLOWED_ORIGINS/, value)
})

test('search engines are told to skip the admin host always and the shop until it opens', async t => {
  const local = await fixture(t)
  const closed = await fixture(t, production)
  const tag = async (f, host, path) => (await f.request(path, { host })).headers['x-robots-tag']
  for (const path of ['/', '/api/context', '/missing.txt']) {
    assert.equal(await tag(local, undefined, path), undefined, path)
    for (const [f, host] of [[local, local.adminHost], [closed, 'shop.example.test'], [closed, 'admin.shop.example.test']]) assert.equal(await tag(f, host, path), 'noindex, nofollow', path)
  }
})

test('a production database opened without production mode keeps the shop closed', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'autokala-mode-'))
  let app
  t.after(async () => {
    await app?.close()
    const target = resolve(temporary)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-mode-`))
    await rm(target, { recursive: true, force: true })
  })
  const dbPath = join(temporary, 'store.sqlite')
  app = createApp({ dbPath, ...production })
  await app.close()
  const f = await fixture(t, { dbPath, production: false })
  app = f
  assert.equal((await f.request('/api/catalog')).data.settings.checkoutOpen, false)
  for (const path of ['/api/orders', '/api/quote', '/api/auth/register', '/api/subscribe']) {
    const response = await f.request(path, { method: 'POST', data: {} })
    assert.equal(response.status, 503, path)
    assert.equal(response.data.code, 'checkout_closed', path)
  }
  await f.close()
})

test('production refuses sample orders even when the demo setting was switched off', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'autokala-mode-'))
  t.after(async () => {
    const target = resolve(temporary)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-mode-`))
    await rm(target, { recursive: true, force: true })
  })
  const dbPath = join(temporary, 'store.sqlite')
  const store = createStore({ dbPath, seed: false })
  store.db.prepare("INSERT INTO meta(key,value) VALUES ('demo_content_v1','{}')").run()
  store.close()
  assert.throws(() => createApp({ dbPath, ...production }), /without demo data/)
})

test('malformed addresses are client errors and server errors log only the method, path and stack', async t => {
  const logged = []
  const f = await fixture(t, { logger: { error: (...parts) => logged.push(parts.join(' ')) } })
  for (const path of ['//', '///', '//:80/', '/\\', '//[', '/%', '/api/%zz']) assert.ok([400, 404].includes((await f.request(path, { headers: { Accept: 'text/html' } })).status), path)
  assert.deepEqual(logged, [])
  const secret = `secret-${randomUUID()}`
  f.store.db.exec('DROP TABLE products')
  const failed = await f.request(`/api/catalog?token=${secret}`, { headers: { Cookie: `autokala_session=${secret}`, 'X-Receipt-Token': secret } })
  assert.equal(failed.status, 500)
  assert.deepEqual(Object.keys(failed.data), ['error'])
  assert.equal(logged.length, 1)
  assert.match(logged[0], /^Request failed: GET \/api\/catalog Error: no such table/)
  assert.match(logged[0], /store\.mjs/)
  assert.equal(logged[0].includes(secret), false)
})
