// The Vercel function gets exactly the same generator and physics as
// the client, with no dependency on runtime TypeScript support.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
await build({
  entryPoints: ['server/records.mjs'],
  outfile: 'server/compiled-records.mjs',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  packages: 'external',
})

// Only opt-in previews need the self-contained socket host. The artifact
// stays in the server function and is never served from Vite's public tree.
let archive = ''
if (process.env.GP_PREVIEW_RACES === '1' && process.env.VERCEL_ENV === 'preview') {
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
