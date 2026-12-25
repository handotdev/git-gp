// One real key or one finger per action. The browser still owns dispatch,
// pointer capture, the visible touch pads and auto-throttle.
import { strict as assert } from 'node:assert'

const keypads = new WeakMap()
export async function useTouch(page) {
  keypads.set(page, await page.context().newCDPSession(page))
}
export async function key(page, letter, down = true) {
  const touch = keypads.get(page)
  const code = { w: 'gas', a: 'ArrowLeft', d: 'ArrowRight', s: 'ArrowDown', Shift: 'ShiftLeft' }[letter]
  if (!touch || !code) return down ? page.keyboard.down(letter) : page.keyboard.up(letter)
  if (code === 'gas') return
  const points = []
  if (down) {
    const box = await page.locator('[data-key=' + code + ']').boundingBox()
    assert(box, 'touch control missing')
    points.push({ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2, force: 0.88 })
  }
  await touch.send('Input.dispatchTouchEvent', {
    type: down ? 'touchStart' : 'touchEnd',
    touchPoints: points,
  })
}
