import { chromium } from 'playwright-core'
export const base = process.env.GP_URL || 'http://127.0.0.1:4267'
export async function browser() {
  const mac = process.platform === 'darwin'
  return chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      (mac ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome'),
    headless: true,
    args: [
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--enable-webgl',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      ...(mac ? ['--use-angle=metal'] : []),
    ],
  })
}
if (process.argv[1].endsWith('browser.mjs')) {
  const b = await browser(),
    p = await b.newPage()
  console.log(
    await p.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')
      return gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    }),
  )
  await b.close()
}
