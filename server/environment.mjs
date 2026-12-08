import { realpathSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Node loads a script under its real path, while argv keeps the symlink it was started through.
export function isMain(url) { try { return realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(url)) } catch { return false } }

export const databasePath = (env = process.env) => resolve(env.DB_PATH || 'server/data/store.sqlite')

export function requireProductionDatabase(env = process.env) {
  if (env.NODE_ENV === 'production' && (!env.DB_PATH || !isAbsolute(env.DB_PATH))) throw new Error('Production requires an absolute DB_PATH on persistent storage.')
}

export function productionWarnings(env = process.env) {
  if (env.NODE_ENV !== 'production') return []
  const warnings = []
  if (!['127.0.0.1','::1','localhost'].includes(env.HOST || '127.0.0.1')) warnings.push(`HOST=${env.HOST} accepts plain HTTP from other machines; bind to 127.0.0.1 behind the TLS proxy.`)
  if (env.TRUST_PROXY !== 'true') warnings.push('TRUST_PROXY is not true; behind a proxy all visitors share one request and login limit.')
  return warnings
}
