// The Vercel function gets exactly the same generator and physics as
// the client, with no dependency on runtime TypeScript support.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { arenaOrigins } from './hosting.mjs'
await build({
  entryPoints: ['server/records.mjs'],
  outfile: 'server/compiled-records.mjs',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  packages: 'external',
})

// Ship the socket host only to deployments that use it. Keep the archive
// in the server function, outside Vite's public tree.
let archive = ''
if (arenaOrigins(process.env).length) {
  await mkdir('.work', { recursive: true })
  await build({
    entryPoints: ['server/arena.mjs'],
    outfile: '.work/arena.cjs',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    bundle: true,
    minify: true,
  })
  archive = execFileSync('tar', ['-czf', '-', '-C', '.work', 'arena.cjs']).toString('base64')
}
await writeFile('server/compiled-arena.mjs', 'export default ' + JSON.stringify(archive) + '\n')
