import { writeFileSync } from 'node:fs'
import { favicon } from '../src/identity.ts'
import { browser } from './browser.mjs'

// Rasterise the same paths at their intended sizes. The home-screen
// version has a full bleed ground so the OS can apply its own corners.
const b = await browser()
const sizes = [16, 32, 48]
const pngs = []
try {
  const page = await b.newPage()
  for (const size of [...sizes, 180]) {
    const result = await page.evaluate(
      async ({ svg, size }) => {
        const art = new Image()
        art.src =
          'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(svg.replace('<svg ', '<svg width="' + size + '" height="' + size + '" '))
        await art.decode()
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d')
        if (size === 180) {
          ctx.fillStyle = '#f6f3e8'
          ctx.fillRect(0, 0, size, size)
        }
        const inset = size === 180 ? 8 : 0
        ctx.drawImage(art, inset, inset, size - 2 * inset, size - 2 * inset)
        return canvas.toDataURL().split(',')[1]
      },
      { svg: favicon, size },
    )
    pngs.push(Buffer.from(result, 'base64'))
  }
} finally {
  await b.close()
}
writeFileSync('public/apple-touch-icon.png', pngs.pop())
// ICO directory followed by one PNG stream per pixel density.
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
for (const [i, size] of sizes.entries()) {
  const entry = 6 + 16 * i
  header[entry] = header[entry + 1] = size
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(pngs[i].length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += pngs[i].length
}
writeFileSync('public/favicon.ico', Buffer.concat([header, ...pngs]))
writeFileSync('public/icon.svg', favicon + '\n')
