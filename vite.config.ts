import { defineConfig } from 'vite'
import { arenaOrigins } from './server/hosting.mjs'
import { cardMeta, homeCard, inviteCard, isInvitePath } from './src/cards.ts'

const host =
  (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) ||
  process.env.VERCEL_PROJECT_PRODUCTION_URL ||
  process.env.VERCEL_URL
const origin = host && /^[\w.-]+$/.test(host) ? 'https://' + host : ''

function page(html: string, card: typeof homeCard) {
  const marker = '<title>git.gp</title>'
  if (!html.includes(marker)) throw Error('Missing share card slot in index.html')
  const tags = Object.entries(cardMeta(card, origin)).map(([key, value]) => {
    const attr = key.startsWith('og:') ? 'property' : 'name'
    return `<meta ${attr}="${key}" content="${value}" />`
  })
  return html.replace(marker, [`<title>${card.title}</title>`, ...tags].join('\n    '))
}

export default defineConfig({
  // Only Vercel serves the external rewrites in vercel.json.
  define: {
    ...(process.env.VERCEL_ENV === 'preview' && { 'import.meta.env.VITE_POSTHOG_TOKEN': "''" }),
    'import.meta.env.VERCEL': process.env.VERCEL === '1',
    'import.meta.env.GP_MANAGED_ROOMS': arenaOrigins(process.env).length > 0,
  },
  plugins: [
    {
      name: 'git-gp-share-cards',
      transformIndexHtml(html, ctx) {
        if (ctx.server) {
          const path = (ctx.originalUrl || ctx.path).split('?')[0]
          return page(html, isInvitePath(path) ? inviteCard : homeCard)
        }
      },
      // Both static responses boot the same hashed game bundle.
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          const entry = bundle['index.html']
          if (entry?.type !== 'asset') this.error('Missing git.gp HTML entry')
          const html = String(entry.source)
          entry.source = page(html, homeCard)
          this.emitFile({ type: 'asset', fileName: 'invite.html', source: page(html, inviteCard) })
        },
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(path) {
          if (path.includes('/node_modules/three/build/three.core')) return 'three-core'
          if (path.includes('/node_modules/three/')) return 'three-gl'
        },
      },
    },
  },
})
