import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile, readFile, readdir, stat, chmod, access } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../server/app.mjs'
import { createStore } from '../server/store.mjs'
import { createSession, verifyPassword } from '../server/auth.mjs'

const execute = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)),'..')

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(),'autokala-cli-'))
  const dbPath = join(directory,'store.sqlite')
  const passwordPath = join(directory,'password.txt')
  const password = `temporary-${randomUUID()}`
  const stores = []
  t.after(async () => {
    for (const store of stores) store.close()
    const target = resolve(directory)
    assert.ok(target.startsWith(`${resolve(tmpdir())}${sep}autokala-cli-`))
    await rm(target,{recursive:true,force:true})
  })
  await writeFile(passwordPath,password,{mode:0o600})
  const run = (script,args = [],{env = {},cwd = root} = {}) => execute(process.execPath,[resolve(root,'server',script),...args],{cwd,env:{...process.env,DB_PATH:dbPath,ADMIN_PASSWORD_FILE:passwordPath,...env},maxBuffer:1024*1024,timeout:45000})
  const open = () => { const store = createStore({dbPath}); stores.push(store); return store }
  return {directory,dbPath,passwordPath,password,run,open}
}

test('admin command creates only a hashed account and intentional reset revokes old sessions', async t => {
  const f = await fixture(t)
  const args = ['--email','operator@example.test','--name','مدیر آزمون']
  const first = await f.run('admin.mjs',args)
  assert.equal(`${first.stdout}${first.stderr}`.includes(f.password),false)
  const store = f.open()
  const user = store.db.prepare('SELECT * FROM users WHERE email=?').get('operator@example.test')
  assert.equal(user.role,'admin')
  assert.equal(await verifyPassword(f.password,user.password_hash),true)
  assert.equal(user.password_hash.includes(f.password),false)
  createSession(store,user.id,true)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,1)
  await assert.rejects(() => f.run('admin.mjs',args),error => /Account exists/.test(error.stderr))
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,1)
  const nextPassword = `replacement-${randomUUID()}`
  await writeFile(f.passwordPath,nextPassword,{mode:0o600})
  const reset = await f.run('admin.mjs',[...args,'--reset'])
  assert.equal(`${reset.stdout}${reset.stderr}`.includes(nextPassword),false)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0)
  const next = store.db.prepare('SELECT * FROM users WHERE id=?').get(user.id)
  assert.equal(await verifyPassword(nextPassword,next.password_hash),true)
  assert.equal(await verifyPassword(f.password,next.password_hash),false)
})

test('admin command rejects password arguments and oversized password files', async t => {
  const f = await fixture(t)
  const args = ['--email','operator@example.test','--name','مدیر آزمون']
  await assert.rejects(() => f.run('admin.mjs',[...args,'--password','unused-value']),error => /no password arguments/.test(error.stderr))
  await writeFile(f.passwordPath,'x'.repeat(1025))
  await assert.rejects(() => f.run('admin.mjs',args),error => /Password file too large/.test(error.stderr))
  assert.equal(f.open().db.prepare('SELECT COUNT(*) AS n FROM users').get().n,0)
})

test('backup command copies current WAL data and refuses to replace either database', async t => {
  const f = await fixture(t)
  const store = f.open()
  const order = store.createOrder({items:[{productId:1,quantity:2}],customer:{name:'خریدار آزمون',email:'buyer@example.test',phone:'09123456789',address:'تهران، نشانی آزمون، پلاک ۴',postalCode:'1234567890'},note:'Backup regression',idempotencyKey:'backup-order-regression'}).order
  const target = join(f.directory,'backup.sqlite')
  await f.run('backup.mjs',[target])
  const backup = new DatabaseSync(target,{readOnly:true})
  try {
    assert.equal(backup.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    assert.equal(backup.prepare('SELECT total FROM orders WHERE id=?').get(order.id).total,order.total)
    assert.equal(backup.prepare('SELECT stock FROM products WHERE id=1').get().stock,store.catalog().products[0].stock)
    assert.equal(backup.prepare("SELECT value FROM meta WHERE key='receipt_secret'").get().value,store.db.prepare("SELECT value FROM meta WHERE key='receipt_secret'").get().value)
  } finally { backup.close() }
  const before = await readFile(target)
  await assert.rejects(() => f.run('backup.mjs',[target]),error => /new file/.test(error.stderr))
  await assert.rejects(() => f.run('backup.mjs',[f.dbPath]),error => /new file/.test(error.stderr))
  assert.deepEqual(await readFile(target),before)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,1)
})

test('admin command refuses inline passwords and an unknown reset, and names the database it used', async t => {
  const f = await fixture(t)
  const args = ['--email','operator@example.test','--name','مدیر آزمون']
  await assert.rejects(() => f.run('admin.mjs',[...args,'--password=unused-value']),error => /no password arguments/.test(error.stderr))
  const created = await f.run('admin.mjs',args)
  assert.ok(created.stdout.includes(f.dbPath))
  assert.equal(created.stderr.includes('password file'),false)
  await assert.rejects(() => f.run('admin.mjs',['--email','oprator@example.test','--name','مدیر آزمون','--reset']),error => error.code === 1 && /No such account/.test(error.stderr))
  const store = f.open()
  assert.deepEqual(store.db.prepare('SELECT email FROM users').all().map(row => row.email),['operator@example.test'])
})

test('data commands refuse a production database path that is not absolute and write nothing', async t => {
  const f = await fixture(t)
  for (const [script,args] of [['admin.mjs',['--email','operator@example.test','--name','مدیر آزمون']],['backup.mjs',['copy.sqlite']],['demo.mjs',[]]]) {
    for (const DB_PATH of ['','data/store.sqlite']) await assert.rejects(() => f.run(script,args,{cwd:f.directory,env:{NODE_ENV:'production',DB_PATH}}),error => error.code === 1 && /absolute DB_PATH/.test(error.stderr),script)
  }
  assert.deepEqual(await readdir(f.directory),['password.txt'])
})

test('new databases and backups are readable by their owner only', {skip:process.platform === 'win32' && 'POSIX file modes'}, async t => {
  const f = await fixture(t)
  await chmod(f.passwordPath,0o644)
  // The child inherits the umask, so a loose one proves the command sets its own.
  const previous = process.umask(0o022)
  try {
    const created = await f.run('admin.mjs',['--email','operator@example.test','--name','مدیر آزمون'],{env:{DB_PATH:join(f.directory,'data','store.sqlite')}})
    assert.match(created.stderr,/read the password file/)
    await f.run('backup.mjs',[join(f.directory,'backups','copy.sqlite')],{env:{DB_PATH:join(f.directory,'data','store.sqlite')}})
    await f.run('demo.mjs',[],{env:{DB_PATH:join(f.directory,'demo','store.sqlite')}})
  } finally { process.umask(previous) }
  for (const path of ['data','data/store.sqlite','backups','backups/copy.sqlite','demo','demo/store.sqlite']) assert.equal((await stat(join(f.directory,path))).mode & 0o077,0,path)
})

test('backup refuses a source without store data and leaves no file behind', async t => {
  const f = await fixture(t)
  const target = join(f.directory,'backup.sqlite')
  const other = new DatabaseSync(join(f.directory,'other.sqlite'))
  other.exec('CREATE TABLE notes (body TEXT)')
  other.close()
  await writeFile(join(f.directory,'empty.sqlite'),'')
  await writeFile(join(f.directory,'text.sqlite'),'not a database '.repeat(100))
  for (const [name,message] of [['empty.sqlite',/not a store/],['other.sqlite',/not a store/],['text.sqlite',/not a database/],['missing.sqlite',/missing/]]) {
    await assert.rejects(() => f.run('backup.mjs',[target],{env:{DB_PATH:join(f.directory,name)}}),error => error.code === 1 && message.test(error.stderr),name)
    await assert.rejects(() => access(target),{code:'ENOENT'},name)
  }
})

test('the server starts from a backup copy with its orders and receipts', async t => {
  const f = await fixture(t)
  const created = f.open().createOrder({items:[{productId:1,quantity:2}],customer:{name:'خریدار آزمون',email:'buyer@example.test',phone:'09123456789',address:'تهران، نشانی آزمون، پلاک ۴',postalCode:'1234567890'},note:'',idempotencyKey:'backup-boot-regression'})
  const target = join(f.directory,'backup.sqlite')
  assert.match((await f.run('backup.mjs',[target])).stdout,/12 products, 1 orders/)
  const app = createApp({dbPath:target,logger:{error() {}}})
  t.after(() => app.close())
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  const response = await fetch(`http://127.0.0.1:${app.server.address().port}/api/orders/${created.order.id}`,{headers:{'X-Receipt-Token':created.receiptToken}})
  assert.equal(response.status,200)
  assert.equal((await response.json()).order.total,created.order.total)
  await app.close()
})
