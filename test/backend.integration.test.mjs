import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { createApp } from '../server/app.mjs'
import { hashPassword, verifyPassword } from '../server/auth.mjs'
import { contactPhone, phone } from '../server/validation.mjs'

const customer = { name: 'خریدار آزمون', email: 'buyer@example.test', phone: '09123456789', address: 'تهران، خیابان آزمون، پلاک ۱۲', postalCode: '1234567890' }
const orderInput = (items = [{ productId: 1, quantity: 1 }], extra = {}) => ({ items, customer, note: '', idempotencyKey: randomUUID(), ...extra })

async function fixture(t, options = {}) {
  const app = createApp({ dbPath: ':memory:', inquiryMode: false, logger: { error() {} }, ...options })
  await new Promise((done) => app.server.listen(0, '127.0.0.1', done))
  const base = `http://127.0.0.1:${app.server.address().port}`
  let closed = false
  const close = async () => { if (!closed) { closed = true; await app.close() } }
  t.after(close)
  function client(initialCookie = '', host = '') {
    let cookie = initialCookie
    return {
      get cookie() { return cookie },
      async request(path, { method = 'GET', data, headers = {}, raw } = {}) {
        const response = await fetch(`${host ? `http://${host}` : base}${path}`, {
          method,
          headers: { ...(host ? { Host: host } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
          body: raw ?? (data !== undefined ? JSON.stringify(data) : undefined),
          signal: AbortSignal.timeout(10000),
        })
        const nextCookie = response.headers.get('set-cookie')
        if (nextCookie) cookie = nextCookie.split(';')[0]
        const text = await response.text()
        return { status: response.status, headers: response.headers, data: text ? JSON.parse(text) : null }
      },
    }
  }
  async function admin() {
    const email = `admin-${randomUUID()}@example.test`
    const password = `test-${randomUUID()}`
    app.store.db.prepare('INSERT INTO users(name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)').run('مدیر آزمون', email, await hashPassword(password), 'admin', new Date().toISOString())
    const result = client('',`localhost:${app.server.address().port}`)
    const login = await result.request('/api/auth/login', { method: 'POST', data: { email, password } })
    assert.equal(login.status, 200)
    return result
  }
  return { ...app, base, client, admin, close }
}

async function register(client, name = 'کاربر آزمون') {
  const data = { name, email: `${randomUUID()}@example.test`, password: `test-${randomUUID()}`, role: 'admin' }
  const result = await client.request('/api/auth/register', { method: 'POST', data })
  assert.equal(result.status, 201)
  assert.equal(result.data.user.role, 'customer')
  assert.equal('password_hash' in result.data.user, false)
  return data
}

test('health, catalog revalidation and headers work without a session', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  assert.equal((await c.request('/health/live')).data.live, true)
  assert.equal((await c.request('/health/ready')).data.ready, true)
  const catalog = await c.request('/api/catalog')
  assert.equal(catalog.status, 200)
  assert.ok(catalog.data.products.length >= 12)
  assert.equal(catalog.data.settings.storeName, 'هامان پارت')
  assert.equal(catalog.data.settings.demo, true)
  assert.equal(catalog.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(catalog.headers.get('cache-control'), 'no-cache')
  assert.ok(catalog.headers.get('etag'))
  assert.equal((await c.request('/api/catalog', { headers: { 'If-None-Match': catalog.headers.get('etag') } })).status, 304)
  assert.equal((await c.request('/api/session')).data.user, null)
})

test('development readiness supports the API before a site build exists', async (t) => {
  const f = await fixture(t,{distPath:join(tmpdir(),`autokala-missing-${randomUUID()}`)})
  const c = f.client()
  assert.equal((await c.request('/health/live')).status,200)
  const ready = await c.request('/health/ready')
  assert.equal(ready.status,200)
  assert.deepEqual(ready.data,{ready:true,staticBuilt:false})
})

test('inquiry catalog keeps prices private unless published and accepts stock without a price', async t => {
  const f = await fixture(t, { inquiryMode: true })
  const publicClient = f.client()
  const admin = await f.admin()
  const catalog = await publicClient.request('/api/catalog')
  assert.equal(catalog.data.settings.contactPhone, '09123273969')
  assert.equal(catalog.data.settings.checkoutOpen, false)
  assert.ok(catalog.data.products.every(({ price, oldPrice }) => price === null && oldPrice === null))
  const { id, ...template } = f.store.catalog().products[0]
  const created = await admin.request('/api/admin/products', { method: 'POST', data: { ...template, sku: 'NO-PRICE-2026', price: null, oldPrice: null } })
  assert.equal(created.status, 201)
  assert.equal(created.data.product.price, null)
  const path = `/api/admin/products/${id}`
  const update = await admin.request(path, { method: 'PATCH', data: { price: 250000, oldPrice: null, priceVisible: true } })
  assert.equal(update.status, 200)
  assert.equal((await publicClient.request('/api/catalog')).data.products.find(item => item.id === id).price, 250000)
  assert.equal((await admin.request(path, { method: 'PATCH', data: { priceVisible: false } })).status, 200)
  assert.equal((await publicClient.request('/api/catalog')).data.products.find(item => item.id === id).price, null)
  assert.equal(f.store.catalog().products.find(item => item.id === id).price, 250000)
  assert.equal((await publicClient.request('/api/quote', { method: 'POST', data: { items: [{ productId: id, quantity: 1 }] } })).status, 503)
})

test('inquiry newsletter is private and articles only enter the public catalog when published', async t => {
  const f = await fixture(t, { inquiryMode: true })
  const publicClient = f.client()
  const admin = await f.admin()
  const subscribe = phone => publicClient.request('/api/subscribe', { method: 'POST', data: { phone, consent: true } })
  assert.equal((await subscribe('۰۹۱۲۱۱۱۲۲۳۳')).status, 201)
  assert.equal((await subscribe('+989121112233')).status, 201)
  for (const path of ['/api/admin/subscribers', '/api/admin/articles']) {
    assert.equal((await publicClient.request(path)).status, 404)
    assert.equal((await f.client('', `localhost:${f.server.address().port}`).request(path)).status, 401)
  }
  const list = await admin.request('/api/admin/subscribers')
  assert.equal(list.headers.get('cache-control'), 'no-store')
  assert.deepEqual(list.data.subscribers.map(row => row.phone), ['09121112233'])
  const article = { title: 'چک کردن کد فنی قطعه', summary: 'راهنمای خرید', body: 'پیش از خرید کد قطعه را با دفترچه خودرو مقایسه کنید.', published: false }
  assert.equal((await admin.request('/api/admin/articles', {method:'POST',data:article})).status, 201)
  assert.deepEqual((await publicClient.request('/api/catalog')).data.articles, [])
  const { id } = (await admin.request('/api/admin/articles')).data.articles[0]
  const update = published => admin.request(`/api/admin/articles/${id}`, {method:'PATCH',data:{...article,published}})
  assert.equal((await update(true)).status, 200)
  assert.equal((await publicClient.request('/api/catalog')).data.articles[0].title, article.title)
  assert.equal((await update(false)).status, 200)
  assert.deepEqual((await publicClient.request('/api/catalog')).data.articles, [])
})

test('quote rejects bad quantities and uses database prices with merged duplicate lines', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const price = f.store.catalog().products[0].price
  for (const quantity of [0, -1, 1.5, '2', 100, null]) {
    assert.equal((await c.request('/api/quote', { method: 'POST', data: { items: [{ productId: 1, quantity }] } })).status, 400)
  }
  for (const items of [[], [{ productId: -1, quantity: 1 }], [{ productId: 999999, quantity: 1 }], [{ productId: 1, quantity: 99 }, { productId: 1, quantity: 1 }]]) {
    assert.equal((await c.request('/api/quote', { method: 'POST', data: { items } })).status, 400)
  }
  const quote = await c.request('/api/quote', { method: 'POST', data: { items: [{ productId: 1, quantity: 1, price: 1 }, { productId: 1, quantity: 2, price: -1 }], subtotal: 1, shipping: 0, total: 1 } })
  assert.equal(quote.status, 200)
  assert.equal(quote.data.items.length, 1)
  assert.equal(quote.data.items[0].quantity, 3)
  assert.equal(quote.data.subtotal, price * 3)
  assert.equal(quote.data.total, quote.data.subtotal + quote.data.shipping)
})

test('checkout rejects malformed customer fields before reserving stock', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const stock = f.store.catalog().products[0].stock
  for (const change of [{ phone: '123' }, { postalCode: '1111111111' }, { email: 'invalid' }, { address: 'short' }, { name: '' }]) {
    const result = await c.request('/api/orders', { method: 'POST', data: orderInput(undefined, { customer: { ...customer, ...change } }) })
    assert.equal(result.status, 400)
  }
  assert.equal(f.store.catalog().products[0].stock, stock)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0)
})

test('refused phone numbers say what to type and contact numbers accept pasted separators', () => {
  for (const value of ['', '123', '02112345678', '0912345678x']) assert.throws(() => phone(value), { status: 400, message: 'شماره موبایل باید ۱۱ رقم باشد و با ۰۹ شروع شود.' }, value)
  for (const value of ['', '123', '00212345678']) assert.throws(() => contactPhone(value), { status: 400, message: 'شماره تماس باید ۱۱ رقم باشد و با ۰ شروع شود.' }, value)
  assert.throws(() => phone('0'.repeat(31)), { status: 400, message: 'شماره موبایل درست نیست.' })
  for (const value of ['021.1234.5678', '021\u20131234\u20135678', '\u200e+98 21 1234 5678']) assert.equal(contactPhone(value), '02112345678', value)
})

test('a postal code may carry spaces, dashes, Persian digits and direction marks but needs ten digits', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  for (const postalCode of ['12345-67891', ' ۱۲۳۴۵ ۶۷۸۹۱ ', '\u202a1234567891\u202c']) {
    const result = await c.request('/api/orders', { method: 'POST', data: orderInput(undefined, { customer: { ...customer, postalCode } }) })
    assert.equal(result.status, 201)
    assert.equal(result.data.order.customer.postalCode, '1234567891')
  }
  for (const postalCode of ['12345-6789', '123456789012', '11111-11111', 1234567891, null]) {
    assert.equal((await c.request('/api/orders', { method: 'POST', data: orderInput(undefined, { customer: { ...customer, postalCode } }) })).status, 400)
  }
})

test('order price is authoritative and idempotent retries reserve stock once', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const before = f.store.catalog().products[0]
  const input = orderInput([{ productId: 1, quantity: 2, price: 1 }], { total: 1, shipping: -500 })
  const first = await c.request('/api/orders', { method: 'POST', data: input })
  assert.equal(first.status, 201)
  assert.equal(first.data.order.status, 'pending_payment')
  assert.equal(first.data.order.subtotal, before.price * 2)
  assert.equal(first.data.order.total, first.data.order.subtotal + first.data.order.shipping)
  assert.ok(first.data.receiptToken)
  const replay = await c.request('/api/orders', { method: 'POST', data: input })
  assert.equal(replay.status, 201)
  assert.equal(replay.headers.get('idempotency-replayed'), 'true')
  assert.equal(replay.data.order.id, first.data.order.id)
  assert.equal(replay.data.receiptToken, first.data.receiptToken)
  assert.equal(f.store.catalog().products[0].stock, before.stock - 2)
  const conflict = await c.request('/api/orders', { method: 'POST', data: { ...input, note: 'درخواست دیگر' } })
  assert.equal(conflict.status, 409)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1)
})

test('insufficient stock rolls the full order back', async (t) => {
  const f = await fixture(t)
  const before = f.store.catalog().products.slice(0, 2)
  const result = await f.client().request('/api/orders', { method: 'POST', data: orderInput([{ productId: before[0].id, quantity: 1 }, { productId: before[1].id, quantity: before[1].stock + 1 }]) })
  assert.equal(result.status, 409)
  assert.deepEqual(f.store.catalog().products.slice(0, 2).map(p => p.stock), before.map(p => p.stock))
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0)
})

test('checkout rejects a stale displayed total without reserving stock and permits an explicit refreshed total', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const admin = await f.admin()
  const items = [{ productId:1,quantity:1 }]
  const initial = await c.request('/api/quote',{method:'POST',data:{items}})
  const stock = f.store.catalog().products[0].stock
  const config = f.store.settings()
  assert.equal((await admin.request('/api/admin/settings',{method:'PATCH',data:{shippingFee:config.shippingFee+1000}})).status,200)
  const input = orderInput(items,{expectedTotal:initial.data.total})
  const stale = await c.request('/api/orders',{method:'POST',data:input})
  assert.equal(stale.status,409)
  assert.match(stale.data.error,/مبلغ را دوباره/)
  assert.equal(f.store.catalog().products[0].stock,stock)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,0)
  for (const expectedTotal of [-1,0,1.5,'1',null,Number.MAX_SAFE_INTEGER+1]) assert.equal((await c.request('/api/orders',{method:'POST',data:{...input,expectedTotal}})).status,400)
  const fresh = await c.request('/api/quote',{method:'POST',data:{items}})
  const accepted = await c.request('/api/orders',{method:'POST',data:{...input,expectedTotal:fresh.data.total}})
  assert.equal(accepted.status,201)
  assert.equal(accepted.data.order.total,fresh.data.total)
  assert.equal(f.store.catalog().products[0].stock,stock-1)
  const replay = await c.request('/api/orders',{method:'POST',data:{...input,expectedTotal:fresh.data.total}})
  assert.equal(replay.headers.get('idempotency-replayed'),'true')
  assert.equal(replay.data.order.id,accepted.data.order.id)
})

test('concurrent buyers cannot sell the last unit twice', async (t) => {
  const f = await fixture(t)
  f.store.db.prepare('UPDATE products SET stock=1 WHERE id=1').run()
  const before = await f.client().request('/api/catalog')
  const responses = await Promise.all([f.client().request('/api/orders', { method: 'POST', data: orderInput() }), f.client().request('/api/orders', { method: 'POST', data: orderInput() })])
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409])
  assert.equal(f.store.catalog().products[0].stock, 0)
  const after = await f.client().request('/api/catalog', { headers: { 'If-None-Match': before.headers.get('etag') } })
  assert.equal(after.status, 200)
  assert.equal(after.data.products[0].stock, 0)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1)
})

test('a product edit waiting for its body preserves stock reserved by another request', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const before = f.store.catalog().products[0]
  const bytes = Buffer.from(JSON.stringify({ name: `${before.name} تازه` }))
  const started = new Promise(done => f.server.once('request', done))
  let pending
  const response = new Promise((done,reject) => {
    pending = httpRequest({ hostname:'127.0.0.1',port:f.server.address().port,path:`/api/admin/products/${before.id}`,method:'PATCH',headers:{Host:`localhost:${f.server.address().port}`,Cookie:admin.cookie,'Content-Type':'application/json','Content-Length':bytes.length} },res => {
      const chunks = []
      res.on('data',chunk => chunks.push(chunk))
      res.on('end',() => done({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks).toString())}))
      res.on('error',reject)
    })
    pending.on('error',reject)
    pending.write(bytes.subarray(0,1))
  })
  await started
  const reserved = await f.client().request('/api/orders',{method:'POST',data:orderInput([{productId:before.id,quantity:1}])})
  pending.end(bytes.subarray(1))
  assert.equal(reserved.status,201)
  const changed = await response
  assert.equal(changed.status,200)
  assert.equal(changed.data.product.stock,before.stock-1)
  assert.equal(f.store.catalog().products[0].stock,before.stock-1)
})

test('a stale inventory edit cannot overwrite stock reserved since the form opened', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const before = f.store.catalog().products[0]
  assert.equal((await f.client().request('/api/orders',{method:'POST',data:orderInput()})).status,201)
  const path = `/api/admin/products/${before.id}`
  const stale = await admin.request(path,{method:'PATCH',data:{stock:before.stock+5,expectedStock:before.stock}})
  assert.equal(stale.status,409)
  assert.equal(f.store.catalog().products[0].stock,before.stock-1)
  assert.equal((await admin.request(path,{method:'PATCH',data:{stock:before.stock+5,expectedStock:null}})).status,400)
  const fresh = await admin.request(path,{method:'PATCH',data:{stock:before.stock+5,expectedStock:before.stock-1}})
  assert.equal(fresh.status,200)
  assert.equal(fresh.data.product.stock,before.stock+5)
})

test('guest order data requires its receipt token and does not leak by identifier', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const result = await c.request('/api/orders', { method: 'POST', data: orderInput() })
  const path = `/api/orders/${result.data.order.id}`
  assert.equal((await c.request('/api/orders')).status, 401)
  assert.equal((await c.request(path)).status, 404)
  assert.equal((await c.request(path, { headers: { 'X-Receipt-Token': 'wrong' } })).status, 404)
  assert.equal((await c.request(path, { headers: { 'X-Receipt-Token': 'é'.repeat(43) } })).status, 404)
  const another = await c.request('/api/orders', { method: 'POST', data: orderInput() })
  const token = result.data.receiptToken
  for (const wrong of [another.data.receiptToken, `${token[0] === 'A' ? 'B' : 'A'}${token.slice(1)}`]) {
    assert.match(wrong, /^[\w-]{43}$/)
    assert.equal((await c.request(path, { headers: { 'X-Receipt-Token': wrong } })).status, 404)
  }
  const receipt = await c.request(path, { headers: { 'X-Receipt-Token': result.data.receiptToken } })
  assert.equal(receipt.status, 200)
  assert.equal(receipt.data.order.customer.email, customer.email)
  const other = f.client()
  await register(other)
  assert.equal((await other.request(path)).status, 404)
  assert.equal((await other.request('/api/orders')).data.orders.length, 0)
})

test('customer login, own orders, role boundary and logout work', async (t) => {
  const f = await fixture(t)
  const anonymous = f.client()
  assert.equal((await anonymous.request('/api/admin/overview')).status, 404)
  const owner = f.client()
  const credentials = await register(owner)
  const session = await owner.request('/api/session')
  assert.equal(session.data.user.email, credentials.email)
  assert.equal((await owner.request('/api/admin/overview')).status, 404)
  assert.equal((await owner.request('/api/admin/settings', { method: 'PATCH', data: { shippingFee: 0 } })).status, 404)
  const created = await owner.request('/api/orders', { method: 'POST', data: orderInput() })
  assert.equal(created.status, 201)
  assert.equal((await owner.request(`/api/orders/${created.data.order.id}`)).status, 200)
  assert.equal((await owner.request('/api/orders')).data.orders[0].id, created.data.order.id)
  const second = f.client()
  await register(second)
  assert.equal((await second.request(`/api/orders/${created.data.order.id}`)).status, 404)
  const staleCookie = owner.cookie
  assert.equal((await owner.request('/api/auth/logout', { method: 'POST', data: {} })).status, 200)
  assert.equal((await f.client(staleCookie).request('/api/session')).data.user, null)
  assert.equal((await owner.request('/api/orders')).status, 401)
  assert.equal((await owner.request('/api/auth/login', { method: 'POST', data: { ...credentials, password: 'incorrect-password' } })).status, 401)
  const login = await owner.request('/api/auth/login', { method: 'POST', data: credentials })
  assert.equal(login.status, 200)
  assert.match(login.headers.get('set-cookie'), /HttpOnly/)
  assert.match(login.headers.get('set-cookie'), /SameSite=Lax/)
  assert.equal((await owner.request('/api/orders')).data.orders.length, 1)
})

test('bad Origin and cross-site writes fail, allowed same-origin writes work', async (t) => {
  const f = await fixture(t)
  const data = { items: [{ productId: 1, quantity: 1 }] }
  assert.equal((await f.client().request('/api/quote', { method: 'POST', data, headers: { Origin: 'https://wrong.example' } })).status, 403)
  assert.equal((await f.client().request('/api/quote', { method: 'POST', data, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  assert.equal((await f.client().request('/api/quote', { method: 'POST', data, headers: { Origin: f.base } })).status, 200)
})

test('admin product, category and settings changes reach the catalog and quote', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const prior = await admin.request('/api/catalog')
  const category = await admin.request('/api/admin/categories', { method: 'POST', data: { title: 'قطعه آزمون', icon: 'filter' } })
  assert.equal(category.status, 201)
  const sample = f.store.catalog().products[0]
  const input = { ...sample, sku: `TEST-${randomUUID()}`, name: 'قطعه آزمون ثبت کالا', category: 'قطعه آزمون', price: 100000, oldPrice: null, stock: 4 }
  const created = await admin.request('/api/admin/products', { method: 'POST', data: input })
  assert.equal(created.status, 201)
  const id = created.data.product.id
  assert.equal((await admin.request('/api/admin/products', { method: 'POST', data: input })).status, 409)
  assert.equal((await admin.request(`/api/admin/products/${id}`, { method: 'PATCH', data: { stock: -1 } })).status, 400)
  assert.equal((await admin.request(`/api/admin/products/${id}`, { method: 'PATCH', data: { price: 120000, stock: 7 } })).status, 200)
  const settings = await admin.request('/api/admin/settings', { method: 'PATCH', data: { shippingFee: 42000, freeShippingThreshold: 500000 } })
  assert.equal(settings.status, 200)
  const catalog = await admin.request('/api/catalog', { headers: { 'If-None-Match': prior.headers.get('etag') } })
  assert.equal(catalog.status, 200)
  assert.equal(catalog.data.products.find(p => p.id === id).price, 120000)
  assert.equal(catalog.data.products.find(p => p.id === id).stock, 7)
  const quote = await admin.request('/api/quote', { method: 'POST', data: { items: [{ productId: id, quantity: 1 }] } })
  assert.equal(quote.data.total, 162000)
  assert.equal((await admin.request('/api/admin/settings', { method: 'PATCH', data: { freeShippingThreshold: null } })).status, 200)
  const noThreshold = await admin.request('/api/quote', { method: 'POST', data: { items: [{ productId: id, quantity: 5 }] } })
  assert.equal(noThreshold.data.total, 642000)
  assert.equal((await admin.request('/api/admin/settings', { method: 'PATCH', data: { demo: false } })).status, 400)
})

test('order status machine blocks skips and cancellation restores exactly once', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const before = f.store.catalog().products[0].stock
  const created = await f.client().request('/api/orders', { method: 'POST', data: orderInput([{ productId: 1, quantity: 2 }]) })
  const path = `/api/admin/orders/${created.data.order.id}`
  assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'shipped' } })).status, 409)
  assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'cancelled' } })).status, 200)
  assert.equal(f.store.catalog().products[0].stock, before)
  assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'cancelled' } })).status, 200)
  assert.equal(f.store.catalog().products[0].stock, before)
  assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'paid' } })).status, 409)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM order_events WHERE order_id=?').get(created.data.order.id).n, 2)
  assert.equal((await admin.request('/api/admin/overview')).data.metrics.revenue, 0)
})

test('paid orders require sequential fulfilment and paid-only revenue', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const created = await f.client().request('/api/orders', { method: 'POST', data: orderInput() })
  const path = `/api/admin/orders/${created.data.order.id}`
  for (const status of ['paid', 'processing', 'shipped', 'completed']) {
    assert.equal((await admin.request(path, { method: 'PATCH', data: { status } })).status, 200)
    if (status === 'paid') assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'cancelled' } })).status, 409)
  }
  assert.equal((await admin.request(path, { method: 'PATCH', data: { status: 'paid' } })).status, 409)
  const overview = await admin.request('/api/admin/overview')
  assert.equal(overview.data.metrics.revenue, created.data.order.total)
  assert.equal(overview.data.metrics.orders, 1)
})

test('JSON body, size limit, consent and auth throttle reject abuse', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  assert.equal((await c.request('/api/quote', { method: 'POST', raw: '{}', headers: { 'Content-Type': 'text/plain' } })).status, 415)
  assert.equal((await c.request('/api/quote', { method: 'POST', raw: '{broken', headers: { 'Content-Type': 'application/json' } })).status, 400)
  assert.equal((await c.request('/api/quote', { method: 'POST', raw: 'null', headers: { 'Content-Type': 'application/json' } })).status, 400)
  assert.equal((await c.request('/api/quote', { method: 'POST', data: { padding: 'x'.repeat(65536) } })).status, 413)
  assert.equal((await c.request('/api/subscribe', { method: 'POST', data: { phone: '09123456789', consent: false } })).status, 400)
  assert.equal((await c.request('/api/subscribe', { method: 'POST', data: { phone: '۰۹۱۲۳۴۵۶۷۸۹', consent: true } })).status, 201)
  assert.equal((await c.request('/api/subscribe', { method: 'POST', data: { phone: '+989123456789', consent: true } })).status, 201)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM subscribers').get().n, 1)
  for (let i = 0; i < 15; i++) assert.equal((await c.request('/api/auth/login', { method: 'POST', data: { email: 'bad@example.test', password: 'short' } })).status, 400)
  const blocked = await c.request('/api/auth/login', { method: 'POST', data: { email: 'bad@example.test', password: 'short' } })
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 850)
  assert.ok(Number(blocked.headers.get('retry-after')) <= 900)
  for (let i = 0; i < 2; i++) assert.equal((await c.request('/api/subscribe', { method: 'POST', data: { phone: '09123456789', consent: true } })).status, 201)
  const subscriptionBlocked = await c.request('/api/subscribe', { method: 'POST', data: { phone: '09123456789', consent: true } })
  assert.equal(subscriptionBlocked.status, 429)
  assert.ok(Number(subscriptionBlocked.headers.get('retry-after')) >= 1)
  assert.ok(Number(subscriptionBlocked.headers.get('retry-after')) <= 60)
})

test('persistent orders, stock and receipt secret survive database reopen', async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), 'autokala-tests-'))
  let first
  let second
  t.after(async () => {
    await second?.close()
    await first?.close()
    const resolved = resolve(temporary)
    assert.ok(resolved.startsWith(`${resolve(tmpdir())}${sep}autokala-tests-`))
    await rm(resolved, { recursive: true, force: true })
  })
  const dbPath = join(temporary, 'store.sqlite')
  first = await fixture(t, { dbPath })
  const before = first.store.catalog().products[0].stock
  const input = orderInput()
  const created = await first.client().request('/api/orders', { method: 'POST', data: input })
  assert.equal(created.status, 201)
  await first.close()
  second = await fixture(t, { dbPath })
  const receipt = await second.client().request(`/api/orders/${created.data.order.id}`, { headers: { 'X-Receipt-Token': created.data.receiptToken } })
  assert.equal(receipt.status, 200)
  assert.equal(receipt.data.order.total, created.data.order.total)
  assert.equal(second.store.catalog().products[0].stock, before - 1)
  const retried = await second.client().request('/api/orders', { method: 'POST', data: input })
  assert.equal(retried.data.order.id, created.data.order.id)
  assert.equal(second.store.catalog().products[0].stock, before - 1)
  await second.close()
})

test('expired unpaid reservations restore stock once while paid orders remain reserved', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const before = f.store.catalog().products[0].stock
  const created = await f.client().request('/api/orders', { method: 'POST', data: orderInput([{ productId: 1, quantity: 2 }]) })
  assert.equal(created.status, 201)
  assert.ok(Date.parse(created.data.order.expiresAt) > Date.now())
  f.store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), created.data.order.id)
  assert.equal(f.store.expireReservations(), 1)
  assert.equal(f.store.expireReservations(), 0)
  assert.equal(f.store.catalog().products[0].stock, before)
  assert.equal(f.store.db.prepare('SELECT status FROM orders WHERE id=?').get(created.data.order.id).status, 'cancelled')
  const paid = await f.client().request('/api/orders', { method: 'POST', data: orderInput() })
  assert.equal((await admin.request(`/api/admin/orders/${paid.data.order.id}`, { method: 'PATCH', data: { status: 'paid' } })).status, 200)
  f.store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), paid.data.order.id)
  assert.equal(f.store.expireReservations(), 0)
  assert.equal(f.store.catalog().products[0].stock, before - 1)
  assert.equal(f.store.db.prepare('SELECT status FROM orders WHERE id=?').get(paid.data.order.id).status, 'paid')
})

test('checkout clears an expired reservation before checking the next buyer stock', async (t) => {
  const f = await fixture(t)
  f.store.db.prepare('UPDATE products SET stock=1 WHERE id=1').run()
  const old = await f.client().request('/api/orders', { method: 'POST', data: orderInput() })
  assert.equal(old.status, 201)
  f.store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), old.data.order.id)
  const next = await f.client().request('/api/orders', { method: 'POST', data: orderInput() })
  assert.equal(next.status, 201)
  assert.notEqual(next.data.order.id, old.data.order.id)
  assert.equal(f.store.db.prepare('SELECT status FROM orders WHERE id=?').get(old.data.order.id).status, 'cancelled')
  assert.equal(f.store.catalog().products[0].stock, 0)
})

test('order pagination is bounded and reports use persisted status totals', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const owner = f.client()
  await register(owner)
  const orders = []
  for (let i = 0; i < 4; i++) {
    const created = await owner.request('/api/orders', { method: 'POST', data: orderInput() })
    assert.equal(created.status, 201)
    orders.push(created.data.order)
  }
  assert.equal((await admin.request(`/api/admin/orders/${orders[0].id}`, { method: 'PATCH', data: { status: 'paid' } })).status, 200)
  assert.equal((await admin.request(`/api/admin/orders/${orders[1].id}`, { method: 'PATCH', data: { status: 'cancelled' } })).status, 200)
  const page = await admin.request('/api/admin/orders?offset=1&limit=2')
  assert.equal(page.status, 200)
  assert.equal(page.data.orders.length, 2)
  assert.deepEqual(page.data.pagination, { total: 4, limit: 2, offset: 1, hasMore: true })
  const end = await owner.request('/api/orders?offset=3&limit=2')
  assert.equal(end.status, 200)
  assert.equal(end.data.orders.length, 1)
  assert.equal(end.data.pagination.hasMore, false)
  assert.equal((await admin.request('/api/admin/orders?limit=201')).status, 400)
  assert.equal((await admin.request('/api/admin/orders?offset=-1')).status, 400)
  assert.equal((await owner.request('/api/orders?offset=-1')).status, 400)
  const pending = await admin.request('/api/admin/orders?status=pending_payment&limit=1')
  assert.equal(pending.status, 200)
  assert.equal(pending.data.orders.length, 1)
  assert.equal(pending.data.orders[0].status, 'pending_payment')
  assert.equal(pending.data.pagination.total, 2)
  const exact = await admin.request(`/api/admin/orders?status=paid&query=${encodeURIComponent(orders[0].id)}`)
  assert.equal(exact.status, 200)
  assert.equal(exact.data.orders[0].id, orders[0].id)
  assert.equal(exact.data.pagination.total, 1)
  assert.equal((await admin.request('/api/admin/orders?status=wrong')).status, 400)
  assert.equal((await admin.request('/api/admin/orders?query=no-such-order')).data.pagination.total, 0)
  assert.equal((await owner.request('/api/subscribe', { method: 'POST', data: { phone: customer.phone, consent: true } })).status, 201)
  const midnight = new Date(Date.now() - 24 * 60 * 60 * 1000)
  midnight.setUTCHours(21, 30, 0, 0)
  f.store.db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(midnight.toISOString(), orders[0].id)
  const tehranDate = new Date(midnight.getTime() + 3.5 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const overview = await admin.request('/api/admin/overview?offset=0&limit=2')
  assert.equal(overview.status, 200)
  assert.equal(overview.data.orders.length, 2)
  assert.equal(overview.data.pagination.total, 4)
  assert.equal(overview.data.metrics.revenue, orders[0].total)
  assert.equal(overview.data.metrics.subscribers, 1)
  assert.equal(overview.data.reports.byStatus.find(row => row.status === 'paid').count, 1)
  assert.equal(overview.data.reports.byStatus.find(row => row.status === 'cancelled').count, 1)
  assert.equal(overview.data.reports.byDay.reduce((sum, row) => sum + row.total, 0), orders[0].total)
  assert.equal(overview.data.reports.byDay.find(row => row.date === tehranDate).total, orders[0].total)
  const filtered = await admin.request('/api/admin/overview?status=cancelled')
  assert.equal(filtered.data.pagination.total, 1)
  assert.equal(filtered.data.metrics.orders, 4)
  assert.equal(filtered.data.metrics.revenue, orders[0].total)
  assert.equal(filtered.data.reports.byStatus.find(row => row.status === 'paid').count, 1)
})

test('schema one migrates on reopen and startup releases an old reservation once', async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), 'autokala-tests-'))
  const opened = []
  t.after(async () => {
    for (const app of opened.reverse()) await app.close()
    const resolved = resolve(temporary)
    assert.ok(resolved.startsWith(`${resolve(tmpdir())}${sep}autokala-tests-`))
    await rm(resolved, { recursive: true, force: true })
  })
  const dbPath = join(temporary, 'legacy.sqlite')
  const first = await fixture(t, { dbPath })
  opened.push(first)
  const before = first.store.catalog().products[0].stock
  const created = await first.client().request('/api/orders', { method: 'POST', data: orderInput() })
  assert.equal(created.status, 201)
  const oldDate = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
  first.store.db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(oldDate, created.data.order.id)
  first.store.db.exec('DROP INDEX orders_expiry; ALTER TABLE orders DROP COLUMN expires_at;')
  first.store.db.prepare("UPDATE meta SET value='1' WHERE key='schema_version'").run()
  await first.close()
  const second = await fixture(t, { dbPath })
  opened.push(second)
  assert.equal(second.store.db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value, '2')
  assert.equal(second.store.catalog().products[0].stock, before)
  const result = await second.client().request(`/api/orders/${created.data.order.id}`, { headers: { 'X-Receipt-Token': created.data.receiptToken } })
  assert.equal(result.status, 200)
  assert.equal(result.data.order.status, 'cancelled')
  assert.ok(Number.isFinite(Date.parse(result.data.order.expiresAt)))
  assert.equal(result.data.order.customer.email, customer.email)
  const settings = { ...second.store.settings(), storeName: 'اتوکالا', shippingFee: 42000 }
  second.store.setSettings(settings)
  await second.close()
  const third = await fixture(t, { dbPath })
  opened.push(third)
  assert.deepEqual((await third.client().request('/api/catalog')).data.settings, { ...settings, storeName: 'هامان پارت', checkoutOpen:true, inquiryMode:false, newsletterOpen:true })
  assert.equal(third.store.catalog().products[0].stock, before)
  assert.equal(third.store.db.prepare('SELECT COUNT(*) AS n FROM order_events WHERE order_id=?').get(created.data.order.id).n, 2)
})

test('only the last valid forwarded address from a trusted local proxy controls auth limits', async (t) => {
  const trusted = await fixture(t, { trustProxy: true })
  const wrongLogin = { email: 'missing@example.test', password: 'wrong-password-long' }
  for (let i = 0; i < 15; i++) {
    const result = await trusted.client().request('/api/auth/login', { method: 'POST', data: wrongLogin, headers: { 'X-Forwarded-For': `198.51.100.${i + 1}, 203.0.113.10` } })
    assert.equal(result.status, 401)
  }
  assert.equal((await trusted.client().request('/api/auth/login', { method: 'POST', data: wrongLogin, headers: { 'X-Forwarded-For': '192.0.2.250, 203.0.113.10' } })).status, 429)
  assert.equal((await trusted.client().request('/api/auth/login', { method: 'POST', data: wrongLogin, headers: { 'X-Forwarded-For': '192.0.2.250, 203.0.113.11' } })).status, 401)
  const untrusted = await fixture(t, { trustProxy: false })
  for (let i = 0; i < 15; i++) {
    assert.equal((await untrusted.client().request('/api/auth/login', { method: 'POST', data: wrongLogin, headers: { 'X-Forwarded-For': `203.0.113.${i + 1}` } })).status, 401)
  }
  assert.equal((await untrusted.client().request('/api/auth/login', { method: 'POST', data: wrongLogin, headers: { 'X-Forwarded-For': '203.0.113.200' } })).status, 429)
})

test('password hashes retain legacy account compatibility while new hashes state their cost', async () => {
  const password = `test-${randomUUID()}`
  const encoded = await hashPassword(password)
  assert.match(encoded, /^scrypt\$16384\$8\$1\$/)
  const legacy = encoded.split('$').slice(-2).join(':')
  assert.equal(await verifyPassword(password, encoded), true)
  assert.equal(await verifyPassword(password, legacy), true)
  assert.equal(await verifyPassword('wrong-password-long', legacy), false)
  assert.equal(await verifyPassword(password, 'broken:hash'), false)
})

test('only eight password hashes run at once and a refused one frees no extra place', async () => {
  const attempt = async () => {
    const results = await Promise.allSettled([...Array.from({ length: 8 }, () => hashPassword('temporary-password')), verifyPassword('temporary-password'), hashPassword('temporary-password')])
    assert.deepEqual(results.map(result => result.status), [...Array(8).fill('fulfilled'), 'rejected', 'rejected'])
    for (const { reason } of results.slice(8)) assert.equal(reason.status, 503)
  }
  await attempt()
  await attempt()
})

const expire = (f, id) => f.store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), id)
const placeOrder = async (client, ...input) => {
  const result = await client.request('/api/orders', { method: 'POST', data: orderInput(...input) })
  assert.equal(result.status, 201)
  return result.data.order
}

test('reading the catalog releases expired reservations and changes its ETag', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const stock = f.store.catalog().products[0].stock
  const order = await placeOrder(c)
  const reserved = await c.request('/api/catalog')
  assert.equal(reserved.data.products[0].stock, stock - 1)
  expire(f, order.id)
  const released = await c.request('/api/catalog', { headers: { 'If-None-Match': reserved.headers.get('etag') } })
  assert.equal(released.status, 200)
  assert.equal(released.data.products[0].stock, stock)
  assert.notEqual(released.headers.get('etag'), reserved.headers.get('etag'))
})

test('the timer releases expired reservations without any request', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const app = createApp({ dbPath: ':memory:', logger: { error() {} } })
  t.after(() => app.close())
  const { id } = app.store.createOrder({ items: [{ productId: 1, quantity: 1 }], customer, note: '', idempotencyKey: randomUUID() }).order
  const status = () => app.store.db.prepare('SELECT status FROM orders WHERE id=?').get(id).status
  expire(app, id)
  t.mock.timers.tick(59999)
  assert.equal(status(), 'pending_payment')
  t.mock.timers.tick(1)
  assert.equal(status(), 'cancelled')
})

test('reads keep working while reservation cleanup fails and only writes report it', async (t) => {
  const errors = []
  const f = await fixture(t, { logger: { error: (...parts) => errors.push(parts.join(' ')) } })
  const admin = await f.admin()
  const owner = f.client()
  await register(owner)
  const order = await placeOrder(owner)
  expire(f, order.id)
  f.store.db.exec("CREATE TRIGGER no_events BEFORE INSERT ON order_events BEGIN SELECT RAISE(ABORT,'cleanup blocked'); END")
  for (const path of ['/api/catalog', '/api/orders', `/api/orders/${order.id}`]) assert.equal((await owner.request(path)).status, 200, path)
  assert.equal((await owner.request('/api/quote', { method: 'POST', data: { items: [{ productId: 1, quantity: 1 }] } })).status, 200)
  for (const path of ['/api/admin/overview', '/api/admin/orders']) assert.equal((await admin.request(path)).status, 200, path)
  assert.deepEqual(errors, ['Reservation cleanup failed: cleanup blocked'])
  assert.equal((await owner.request('/api/orders', { method: 'POST', data: orderInput() })).status, 500)
  assert.equal((await admin.request(`/api/admin/orders/${order.id}`, { method: 'PATCH', data: { status: 'cancelled' } })).status, 500)
  f.store.db.exec('DROP TRIGGER no_events')
  await placeOrder(owner)
  assert.equal((await owner.request(`/api/orders/${order.id}`)).data.order.status, 'cancelled')
})

test('a cleanup that fails on one order still shows the stock it released for another', async (t) => {
  const f = await fixture(t)
  const c = f.client()
  const stock = f.store.catalog().products.map(product => product.stock)
  const broken = await placeOrder(c)
  const healthy = await placeOrder(c, [{ productId: 2, quantity: 1 }])
  assert.equal((await c.request('/api/catalog')).data.products[1].stock, stock[1] - 1)
  f.store.db.prepare("UPDATE orders SET items='not json' WHERE id=?").run(broken.id)
  for (const order of [broken, healthy]) expire(f, order.id)
  const { products } = (await c.request('/api/catalog')).data
  assert.deepEqual([products[0].stock, products[1].stock], [stock[0] - 1, stock[1]])
})

test('readiness fails when the shop data cannot be read while liveness stays up', async (t) => {
  for (const damage of ["DELETE FROM meta WHERE key='settings'", 'DROP TABLE products']) {
    const f = await fixture(t)
    const c = f.client()
    f.store.db.exec(`PRAGMA foreign_keys=OFF; ${damage}`)
    const ready = await c.request('/health/ready')
    assert.equal(ready.status, 503, damage)
    assert.deepEqual(Object.keys(ready.data), ['ready', 'staticBuilt'])
    assert.equal(ready.data.ready, false)
    assert.equal((await c.request('/health/live')).status, 200)
  }
})

test('refusals carry a machine code next to the message', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const c = f.client()
  const post = (path, data) => c.request(path, { method: 'POST', data })
  const refused = (response, code, message) => {
    assert.equal(response.status, 409, code)
    assert.equal(response.data.code, code)
    assert.match(response.data.error, message)
  }
  const tooMany = [{ productId: 1, quantity: f.store.catalog().products[0].stock + 1 }]
  refused(await post('/api/quote', { items: tooMany }), 'stock_conflict', /کافی نیست/)
  refused(await post('/api/orders', orderInput(tooMany)), 'stock_conflict', /کافی نیست/)
  refused(await post('/api/orders', orderInput(undefined, { expectedTotal: 1 })), 'total_changed', /مبلغ را دوباره/)
  const input = orderInput()
  const created = await post('/api/orders', input)
  refused(await post('/api/orders', { ...input, note: 'دیگر' }), 'idempotency_mismatch', /تکراری/)
  refused(await admin.request(`/api/admin/orders/${created.data.order.id}`, { method: 'PATCH', data: { status: 'shipped' } }), 'status_conflict', /مجاز نیست/)
  refused(await admin.request('/api/admin/products/1', { method: 'PATCH', data: { expectedStock: 999 } }), 'stale_product', /موجودی تغییر کرده/)
  const anonymous = await c.request('/api/orders')
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.data.code, 'session_required')
  assert.match(anonymous.data.error, /^ابتدا/)
  assert.deepEqual(Object.keys((await post('/api/quote', { items: [] })).data), ['error'])
})

test('an order claimed for another account is refused before any write', async (t) => {
  const f = await fixture(t)
  const one = f.client()
  await register(one)
  const oneId = (await one.request('/api/session')).data.user.id
  const two = f.client()
  await register(two)
  const guest = f.client()
  const send = (client, input) => client.request('/api/orders', { method: 'POST', data: input })
  for (const [client, ownerId] of [[guest, oneId], [two, oneId], [one, null]]) {
    const refused = await send(client, orderInput(undefined, { ownerId }))
    assert.equal(refused.status, 409)
    assert.equal(refused.data.code, 'owner_mismatch')
  }
  for (const ownerId of [0, -1, 1.5, '1', false]) assert.equal((await send(one, orderInput(undefined, { ownerId }))).status, 400)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0)
  assert.equal(f.store.db.prepare('SELECT COUNT(*) AS n FROM order_events').get().n, 0)
  const input = orderInput()
  const created = await send(one, { ...input, ownerId: oneId })
  assert.equal(created.status, 201)
  const replay = await send(one, input)
  assert.equal(replay.headers.get('idempotency-replayed'), 'true')
  assert.equal(replay.data.order.id, created.data.order.id)
  assert.equal((await send(guest, orderInput(undefined, { ownerId: null }))).status, 201)
  assert.deepEqual(f.store.db.prepare('SELECT user_id FROM orders ORDER BY user_id').all().map(row => row.user_id), [null, oneId])
})

test('parallel retries with one key and many buyers of the last units reserve exactly once each', async (t) => {
  const f = await fixture(t)
  f.store.db.prepare('UPDATE products SET stock=3 WHERE id=1').run()
  const input = orderInput()
  const retries = await Promise.all(Array.from({ length: 4 }, () => f.client().request('/api/orders', { method: 'POST', data: input })))
  assert.deepEqual(retries.map(r => r.status), [201, 201, 201, 201])
  assert.equal(new Set(retries.map(r => r.data.order.id)).size, 1)
  assert.equal(f.store.catalog().products[0].stock, 2)
  const buyers = await Promise.all(Array.from({ length: 5 }, () => f.client().request('/api/orders', { method: 'POST', data: orderInput() })))
  assert.deepEqual(buyers.map(r => r.status).sort(), [201, 201, 409, 409, 409])
  assert.equal(f.store.catalog().products[0].stock, 0)
})

test('admin order search accepts names and phones as people type them', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const c = f.client()
  const target = await placeOrder(c, undefined, { customer: { ...customer, name: 'علی ۲', phone: '09120000007' } })
  const spaced = await placeOrder(c, undefined, { customer: { ...customer, name: 'رضا علی‌نژاد', email: 'r_%\\1@example.test' } })
  const search = async query => (await admin.request(`/api/admin/orders?query=${encodeURIComponent(query)}`)).data.orders.map(order => order.id)
  for (const query of ['علی ۲', 'علی 2', 'علي ٢', '09120000007', '۰۹۱۲۰۰۰۰۰۰۷', '+989120000007', '00989120000007', '0912 000 0007', '(0912) 000-0007', '989120000007', '98 0912 000 0007', '+98 0912 000 0007', '0912.000.0007', '0912\u2013000\u20130007', '0912\u2060000\u20600007', '\u202a+98 912 000 0007\u202c', target.id, target.id.toLowerCase()]) assert.deepEqual(await search(query), [target.id], query)
  for (const query of ['علی‌نژاد', 'علی نژاد', 'رضا  علي نژاد', 'r_%\\1@']) assert.deepEqual(await search(query), [spaced.id], query)
  for (const query of ['%', '_']) assert.deepEqual(await search(query), [spaced.id], query)
  assert.equal((await search('AK-')).length, 2)
  assert.deepEqual(await search('0912 000 0008'), [])
})

test('names need visible characters and cannot hide direction overrides', async (t) => {
  const f = await fixture(t)
  const send = name => f.client().request('/api/orders', { method: 'POST', data: orderInput(undefined, { customer: { ...customer, name } }) })
  for (const name of ['\u200c\u200c\u200c', 'ا\u200c\u200c', '\u200f \u200f', '\u202eرضا', 'رضا\u2066']) assert.equal((await send(name)).status, 400, JSON.stringify(name))
  const accepted = await send('نیک‌نام رضایی')
  assert.equal(accepted.status, 201)
  assert.equal(accepted.data.order.customer.name, 'نیک‌نام رضایی')
})

test('product codes and categories that only look different are duplicates', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const { id, ...sample } = f.store.catalog().products[0]
  const add = change => admin.request('/api/admin/products', { method: 'POST', data: { ...sample, sku: `TEST-${randomUUID()}`, ...change } })
  for (const sku of [sample.sku, sample.sku.toLowerCase(), sample.sku.replace('1040', '۱۰۴۰')]) assert.equal((await add({ sku })).status, 409, sku)
  assert.equal((await admin.request('/api/admin/products/2', { method: 'PATCH', data: { sku: sample.sku.toLowerCase() } })).status, 409)
  assert.equal((await admin.request(`/api/admin/products/${id}`, { method: 'PATCH', data: { sku: sample.sku.toLowerCase() } })).status, 200)
  // A twin saved before this rule stays editable.
  f.store.db.prepare('UPDATE products SET sku=? WHERE id=2').run(sample.sku)
  assert.equal((await admin.request('/api/admin/products/2', { method: 'PATCH', data: { stock: 3 } })).status, 200)
  for (const title of ['فیلترها', 'فيلترها', ' فیلترها ', 'روغن  و سيالات', 'برف پاک كن']) assert.equal((await admin.request('/api/admin/categories', { method: 'POST', data: { title, icon: 'filter' } })).status, 409, title)
  const created = await admin.request('/api/admin/categories', { method: 'POST', data: { title: 'باتري  خودرو', icon: 'spark' } })
  assert.equal(created.status, 201)
  assert.equal(created.data.category.title, 'باتری خودرو')
  const product = await add({ category: 'باتري خودرو' })
  assert.equal(product.status, 201)
  assert.equal(product.data.product.category, 'باتری خودرو')
})

test('product edits reject a lower old price, an unknown vehicle and an unknown category', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const before = f.store.catalog().products[0]
  for (const change of [{ oldPrice: before.price - 1 }, { vehicles: ['خودروی ناشناس'] }, { vehicles: [before.vehicles[0], 'خودروی ناشناس'] }, { category: 'دسته ناشناس' }, { visual: 'wheel' }, { color: 'green' }]) {
    assert.equal((await admin.request(`/api/admin/products/${before.id}`, { method: 'PATCH', data: change })).status, 400, JSON.stringify(change))
  }
  assert.deepEqual(f.store.catalog().products[0], before)
  assert.equal((await admin.request(`/api/admin/products/${before.id}`, { method: 'PATCH', data: { oldPrice: before.price } })).status, 200)
})

test('overview counts low stock and subscribers without listing phones and reports the last thirty days', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  f.store.db.prepare('UPDATE products SET stock=6').run()
  f.store.db.prepare('UPDATE products SET stock=5 WHERE id IN (1,2)').run()
  f.store.db.prepare('UPDATE products SET stock=0 WHERE id=3').run()
  assert.equal((await f.client().request('/api/subscribe', { method: 'POST', data: { phone: '09121112233', consent: true } })).status, 201)
  const inside = await placeOrder(f.client(), [{ productId: 4, quantity: 1 }])
  const outside = await placeOrder(f.client(), [{ productId: 5, quantity: 1 }])
  const daysAgo = days => {
    const date = new Date(Date.now() + 3.5 * 60 * 60 * 1000)
    date.setUTCDate(date.getUTCDate() - days)
    return date.toISOString().slice(0, 10)
  }
  for (const [order, days] of [[inside, 29], [outside, 30]]) f.store.db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(`${daysAgo(days)}T08:30:00.000Z`, order.id)
  const overview = await admin.request('/api/admin/overview')
  // Each order leaves its product at five.
  assert.equal(overview.data.metrics.lowStock, 5)
  assert.equal(overview.data.metrics.subscribers, 1)
  assert.equal('subscribers' in overview.data, false)
  assert.equal(JSON.stringify(overview.data).includes('09121112233'), false)
  assert.deepEqual(overview.data.reports.byDay.map(row => row.date), [daysAgo(29)])
})

test('the thirty-day report starts at midnight in Tehran', async (t) => {
  const f = await fixture(t)
  // 22:00 UTC is already the next day in Tehran.
  const now = Date.parse(`${new Date().toISOString().slice(0, 10)}T22:00:00.000Z`)
  t.mock.method(Date, 'now', () => now)
  const admin = await f.admin()
  const today = Date.parse(new Date(now + 3.5 * 60 * 60 * 1000).toISOString().slice(0, 10))
  const midnight = today - 29 * 24 * 60 * 60 * 1000 - 3.5 * 60 * 60 * 1000
  for (const [productId, time] of [[4, midnight], [5, midnight - 1000]]) {
    const order = await placeOrder(f.client(), [{ productId, quantity: 1 }])
    f.store.db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(new Date(time).toISOString(), order.id)
  }
  const { byDay } = (await admin.request('/api/admin/overview')).data.reports
  assert.deepEqual(byDay.map(row => [row.date, row.count]), [[new Date(today - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10), 1]])
})

test('large public and admin JSON compresses on request while order receipts never do', async (t) => {
  const f = await fixture(t)
  const admin = await f.admin()
  const raw = (path, { host, headers = {}, data } = {}) => new Promise((done, reject) => {
    const req = httpRequest({ hostname: '127.0.0.1', port: f.server.address().port, path, method: data ? 'POST' : 'GET', headers: { ...(host ? { Host: host } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end(data && JSON.stringify(data))
  })
  const gzip = { 'Accept-Encoding': 'gzip, br' }
  const plain = await raw('/api/catalog')
  const zipped = await raw('/api/catalog', { headers: gzip })
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(zipped.headers['content-encoding'], 'gzip')
  assert.equal(Number(zipped.headers['content-length']), zipped.body.length)
  assert.ok(zipped.body.length <= 2500, String(zipped.body.length))
  assert.deepEqual(gunzipSync(zipped.body), plain.body)
  assert.equal((await raw('/api/catalog', { headers: { 'Accept-Encoding': 'gzip;q=0' } })).headers['content-encoding'], undefined)
  assert.equal(zipped.headers.etag, plain.headers.etag)
  const cached = await raw('/api/catalog', { headers: { ...gzip, 'If-None-Match': zipped.headers.etag } })
  assert.equal(cached.status, 304)
  assert.equal(cached.body.length, 0)
  for (const response of [plain, zipped, cached]) assert.equal(response.headers.vary, 'Accept-Encoding')
  f.store.db.prepare('UPDATE products SET stock=99 WHERE id=1').run()
  const note = 'یادداشت آزمون '.repeat(60)
  const order = await raw('/api/orders', { headers: gzip, data: orderInput(undefined, { note }) })
  assert.equal(order.status, 201)
  assert.ok(order.body.length > 1024)
  assert.equal(order.headers['content-encoding'], undefined)
  const changed = await raw('/api/catalog', { headers: { ...gzip, 'If-None-Match': zipped.headers.etag } })
  assert.equal(JSON.parse(gunzipSync(changed.body)).products[0].stock, 98)
  const session = { host: `localhost:${f.server.address().port}`, headers: { ...gzip, Cookie: admin.cookie } }
  for (const path of ['/api/admin/overview', '/api/admin/orders']) {
    const response = await raw(path, session)
    assert.equal(response.headers['content-encoding'], 'gzip', path)
    assert.equal(response.headers['cache-control'], 'no-store', path)
    assert.equal(JSON.parse(gunzipSync(response.body)).orders[0].note, note.trim(), path)
  }
})

test('HEAD mirrors GET on health and catalog without a body', async (t) => {
  const f = await fixture(t, { distPath: join(tmpdir(), `autokala-missing-${randomUUID()}`) })
  const c = f.client()
  for (const path of ['/health/live', '/health/ready', '/api/catalog']) {
    const get = await fetch(f.base + path)
    const head = await fetch(f.base + path, { method: 'HEAD', headers: { Accept: 'text/html' } })
    assert.equal(head.status, get.status, path)
    assert.equal(head.headers.get('content-type'), get.headers.get('content-type'), path)
    assert.equal(head.headers.get('etag'), get.headers.get('etag'), path)
    assert.equal(await head.text(), '', path)
  }
  f.store.db.exec("DELETE FROM meta WHERE key='settings'")
  assert.equal((await fetch(`${f.base}/health/ready`, { method: 'HEAD' })).status, 503)
  assert.equal((await fetch(`${f.base}/api/session`, { method: 'HEAD' })).status, 404)
  assert.equal((await c.request('/health/live')).headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()')
})
