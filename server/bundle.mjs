// The Vercel function gets exactly the same generator and physics as
// the client, with no dependency on runtime TypeScript support.
import { build } from 'esbuild'
await build({
  entryPoints: ['server/records.mjs'],
  outfile: 'server/compiled-records.mjs',
  platform: 'node',
  format: 'esm',
  target: 'node22',
  bundle: true,
  packages: 'external',
})
