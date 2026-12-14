import { defineConfig } from 'vite'

// Cache the rendering engine independently of game and livery updates.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
export default defineConfig({
  plugins: [
    {
      name: 'git-gp-share-image',
      transformIndexHtml(html) {
        return host && /^[\w.-]+$/.test(host)
          ? html.replaceAll('content="/og.jpg', 'content="https://' + host + '/og.jpg')
          : html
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
