import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createStore } from '../server/store.mjs'

const customer = { name: 'خریدار آزمون', email: 'buyer@example.test', phone: '09123456789', address: 'تهران، نشانی آزمون، پلاک ۴', postalCode: '1234567890' }
const place = (store, key, productId = 1, userId = null) => store.createOrder({ items: [{ productId, quantity: 1 }], customer, note: '', idempotencyKey: `store-test-order-${key}` }, userId)
const expire = (store, id) => store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 1000).toISOString(), id)
const status = (store, id) => store.db.prepare('SELECT status FROM orders WHERE id=?').get(id).status

async function folder(t) {
  const directory = await mkdtemp(join(tmpdir(), 'autokala-store-'))
  t.after(async () => {
    const target = resolve(directory)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-store-`))
    await rm(target, { recursive: true, force: true })
  })
  return directory
}

function memory(t) {
  const store = createStore({ dbPath: ':memory:', seed: true })
  t.after(() => store.close())
  return store
}

test('processes that open a new database together finish one setup with one receipt secret', async t => {
  const directory = await folder(t)
  const source = `
    import { createStore } from ${JSON.stringify(pathToFileURL(resolve(import.meta.dirname, '../server/store.mjs')).href)}
    process.stdin.once('data', () => { const store = createStore(); console.log(store.receiptToken('X')); store.close(); process.exit() })
    console.log('ready')`
  const children = []
  for (let index = 0; index < 3; index++) {
    const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', source], { env: { ...process.env, NODE_ENV: 'production', DB_PATH: join(directory, 'store.sqlite') }, stdio: ['pipe', 'pipe', 'pipe'] })
    t.after(() => child.kill())
    children.push({ child, output: '', errors: '' })
    child.stdout.on('data', chunk => { children[index].output += chunk })
    child.stderr.on('data', chunk => { children[index].errors += chunk })
    await once(child.stdout, 'data')
  }
  const finished = children.map(({ child }) => once(child, 'close'))
  for (const { child } of children) child.stdin.write('go\n')
  await Promise.all(finished)
  for (const { child, errors } of children) assert.equal(child.exitCode, 0, errors)
  const tokens = children.map(({ output }) => output.replace('ready', '').trim())
  assert.match(tokens[0], /^[\w-]{43}$/)
  assert.equal(new Set(tokens).size, 1)
})

test('a newer schema or another application database is refused without any change', async t => {
  const directory = await folder(t)
  const newer = join(directory, 'newer.sqlite')
  const first = new DatabaseSync(newer)
  first.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO meta VALUES ('schema_version','3')")
  first.close()
  const foreign = join(directory, 'foreign.sqlite')
  const second = new DatabaseSync(foreign)
  second.exec('CREATE TABLE notes (body TEXT)')
  second.close()
  for (const [path, message] of [[newer, /Unsupported database schema version/], [foreign, /another application/]]) {
    const before = await readFile(path)
    assert.throws(() => createStore({ dbPath: path }), message)
    assert.deepEqual(await readFile(path), before)
  }
})

test('a failed schema-one upgrade leaves the old database as it was', async t => {
  const dbPath = join(await folder(t), 'legacy.sqlite')
  const store = createStore({ dbPath, seed: true })
  const id = place(store, 'legacy-upgrade').order.id
  store.db.exec('DROP INDEX orders_expiry; ALTER TABLE orders DROP COLUMN expires_at')
  store.db.prepare("UPDATE meta SET value='1' WHERE key='schema_version'").run()
  store.db.prepare("UPDATE orders SET created_at='broken' WHERE id=?").run(id)
  store.close()
  assert.throws(() => createStore({ dbPath }), /Invalid time value/)
  const db = new DatabaseSync(dbPath)
  try {
    assert.equal(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get().value, '1')
    assert.equal(db.prepare('PRAGMA table_info(orders)').all().some(column => column.name === 'expires_at'), false)
  } finally { db.close() }
})

test('a missing version row keeps the receipt secret and settings', async t => {
  const dbPath = join(await folder(t), 'store.sqlite')
  const store = createStore({ dbPath, seed: false })
  store.setSettings({ ...store.settings(), storeName: 'فروشگاه آزمون', shippingFee: 42000 })
  const token = store.receiptToken('X')
  store.db.prepare("DELETE FROM meta WHERE key='schema_version'").run()
  store.close()
  const reopened = createStore({ dbPath, seed: false })
  try {
    assert.equal(reopened.receiptToken('X'), token)
    assert.equal(reopened.settings().shippingFee, 42000)
  } finally { reopened.close() }
})

test('an error that ends the transaction inside SQLite is reported as itself', t => {
  const store = memory(t)
  store.db.exec("CREATE TRIGGER full_disk BEFORE INSERT ON subscribers WHEN NEW.phone='full' BEGIN SELECT RAISE(ROLLBACK,'disk is full'); END")
  const add = phone => store.db.prepare('INSERT INTO subscribers(phone,consent_at) VALUES (?,?)').run(phone, 'now')
  assert.throws(() => store.transaction(() => { add('before'); add('full') }), /disk is full/)
  assert.throws(() => store.transaction(() => { add('before'); store.transaction(() => add('full')) }), /disk is full/)
  store.transaction(() => add('after'))
  assert.deepEqual(store.db.prepare('SELECT phone FROM subscribers').all().map(row => row.phone), ['after'])
})

test('one unreadable expired order is reported while the others release their stock', t => {
  const store = memory(t)
  const before = store.catalog().products.map(product => product.stock)
  const broken = place(store, 'broken-row').order.id
  const healthy = place(store, 'healthy-row', 2).order.id
  store.db.prepare("UPDATE orders SET items='not json' WHERE id=?").run(broken)
  expire(store, broken)
  expire(store, healthy)
  assert.throws(() => store.expireReservations(), SyntaxError)
  assert.equal(status(store, broken), 'pending_payment')
  assert.equal(status(store, healthy), 'cancelled')
  assert.equal(store.catalog().products[1].stock, before[1])
  assert.equal(store.catalog().products[0].stock, before[0] - 1)
  assert.throws(() => place(store, 'after-broken', 3), SyntaxError)
  assert.equal(store.catalog().products[2].stock, before[2])
})

test('an expiry that loses its transaction changes no order', t => {
  const store = memory(t)
  const ids = ['first', 'middle', 'last'].map((key, index) => place(store, `lost-${key}`, index + 1).order.id)
  const stock = store.catalog().products.map(product => product.stock)
  // Expiry works from the oldest order, so one is written before the failure and one would follow it.
  ids.forEach((id, index) => store.db.prepare('UPDATE orders SET expires_at=? WHERE id=?').run(new Date(Date.now() - 3000 + index * 1000).toISOString(), id))
  store.db.exec(`CREATE TRIGGER full_disk BEFORE INSERT ON order_events WHEN NEW.order_id='${ids[1]}' BEGIN SELECT RAISE(ROLLBACK,'disk is full'); END`)
  assert.throws(() => store.expireReservations(), /disk is full/)
  assert.deepEqual(ids.map(id => status(store, id)), Array(3).fill('pending_payment'))
  assert.deepEqual(store.catalog().products.map(product => product.stock), stock)
  store.db.exec('DROP TRIGGER full_disk')
  assert.equal(store.expireReservations(), 3)
})

test('replay returns the same order after cancellation and expiry but never to another account', t => {
  const store = memory(t)
  const stock = store.catalog().products[0].stock
  const cancelled = place(store, 'replay-cancelled').order.id
  store.transitionOrder(cancelled, 'cancelled', null)
  const expired = place(store, 'replay-expired').order.id
  expire(store, expired)
  for (const [key, id] of [['replay-cancelled', cancelled], ['replay-expired', expired]]) {
    const replay = place(store, key)
    assert.equal(replay.replayed, true)
    assert.equal(replay.order.id, id)
    assert.equal(replay.order.status, 'cancelled')
  }
  assert.equal(store.catalog().products[0].stock, stock)
  store.db.prepare("INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES (7,'کاربر','seven@example.test','x','customer','now')").run()
  assert.throws(() => place(store, 'replay-expired', 1, 7), error => error.status === 409 && error.code === 'idempotency_mismatch')
})
