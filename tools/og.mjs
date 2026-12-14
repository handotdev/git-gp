// Render the link preview from the same letterforms and type as the home screen.
// Run with node tools/og.mjs after changing the identity. No dev server needed.
import { readFile } from 'node:fs/promises'
import { svgMark } from '../src/identity.ts'
import { browser } from './browser.mjs'

const font = await readFile(
  'node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2',
)
const b = await browser()
try {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } })
  await p.setContent(`<!doctype html><style>
    @font-face {
      font-family: "Instrument Sans";
      src: url(data:font/woff2;base64,${font.toString('base64')}) format("woff2");
      font-weight: 400 700;
    }
    body {
      margin: 0;
      height: 100vh;
      display: grid;
      place-content: center;
      justify-items: center;
      gap: 43px;
      background: #fcfcf9;
      color: #101b17;
      font: 465 45px/1.14 "Instrument Sans";
      letter-spacing: -0.037em;
    }
    svg { width: 694px }
  </style>${svgMark()}<span>Your commits build the track.</span>`)
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: 'public/og.jpg', quality: 99 })
} finally {
  await b.close()
}
