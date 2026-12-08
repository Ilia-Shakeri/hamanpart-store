import { dirname, resolve } from 'node:path'
import { closeSync, existsSync, mkdirSync, openSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { databasePath, requireProductionDatabase } from './environment.mjs'

process.umask(0o077)
let db
let check
let claimed
try {
  requireProductionDatabase()
  const source = databasePath()
  if (!process.argv[2]) throw new Error('Destination required: node server/backup.mjs <path.sqlite>')
  const target = resolve(process.argv[2])
  if (target === source || existsSync(target)) throw new Error('Destination must be a new file.')
  if (!existsSync(source)) throw new Error('Source database missing.')
  mkdirSync(dirname(target),{recursive:true})
  // SQLite accepts an empty target. Creating it exclusively means a failed run only ever removes its own file.
  closeSync(openSync(target,'wx'))
  claimed = target
  db = new DatabaseSync(source)
  db.exec('PRAGMA busy_timeout=5000')
  db.prepare('VACUUM INTO ?').run(target)
  check = new DatabaseSync(target,{readOnly:true})
  if (check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Backup integrity failed.')
  if (!check.prepare("SELECT 1 FROM sqlite_master WHERE name='meta'").get() || !check.prepare("SELECT 1 FROM meta WHERE key='schema_version'").get()) throw new Error('Source is not a store database.')
  const { products,orders } = check.prepare('SELECT (SELECT COUNT(*) FROM products) AS products,(SELECT COUNT(*) FROM orders) AS orders').get()
  claimed = undefined
  console.log(`Backup ready: ${target} (${products} products, ${orders} orders)`)
} catch (error) { console.error(error.message); process.exitCode=1 }
finally {
  check?.close()
  db?.close()
  if (claimed) rmSync(claimed,{force:true})
}
