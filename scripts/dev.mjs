import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const apiPort = process.env.API_PORT || '3001'
const sitePort = process.env.PORT || '8443'
const children = []
let closing = false
function stop(code = 0) {
  if (closing) return
  closing = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
  // The API allows itself 10 seconds to close, so this only ends a child that is stuck.
  setTimeout(() => { for (const child of children) child.kill('SIGKILL') }, 12000).unref()
}
if (Number(apiPort) === Number(sitePort)) {
  console.error(`PORT and API_PORT are both ${sitePort}. Here PORT is the site (default 8443) and API_PORT is the API (default 3001). Unset PORT or choose another value for one of them.`)
  process.exitCode = 1
} else {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop())
  for (const [script, port] of [['server/index.mjs', apiPort], ['node_modules/vite/bin/vite.js', sitePort]]) {
    const child = spawn(process.execPath, [resolve(ROOT, script)], { cwd: ROOT, stdio: 'inherit', env: {...process.env, PORT: port} })
    children.push(child)
    child.on('error', error => { console.error(error.message); stop(1) })
    child.on('exit', (code, signal) => stop(code ?? (signal ? 1 : 0)))
  }
}
