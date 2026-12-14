// The repository is runnable with a single "npm start" on a fresh clone.
// Everything after the first install and build can run offline.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
function npm(...args) {
  const proc = spawnSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: 'inherit' })
  if (proc.error) throw proc.error
  if (proc.status !== 0) process.exit(proc.status || 1)
}
function modified(file) {
  if (!existsSync(file)) return 0
  const s = statSync(file)
  if (s.isDirectory())
    return Math.max(s.mtimeMs, ...readdirSync(file).map((name) => modified(join(file, name))))
  return s.mtimeMs
}
if (!process.env.npm_execpath) throw new Error('Run npm start from the git.gp project folder.')
const installed = modified('node_modules/.package-lock.json')
if (
  installed < modified('package-lock.json') ||
  !existsSync('node_modules/vite') ||
  !existsSync('node_modules/ws')
) {
  npm('ci', '--include=dev', '--no-fund', '--no-audit')
}
const built = modified('dist/index.html')
if (
  !built ||
  [
    'src',
    'public',
    'index.html',
    'vite.config.ts',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
  ].some((file) => modified(file) > built)
) {
  npm('run', 'build')
}
await import('../server/index.mjs')
