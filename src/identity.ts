// Letterforms share a baseline, rake and checkered period with the livery.
// The small tab icon uses the same G path at a different optical size.
const G =
  'M99 24H41C32 24 29 28 29 39V45C29 56 33 59 43 59H70V49H46V33H99V82H35C11 82 0 69 0 45V37C0 14 13 0 37 0H99Z'
const I = 'M0 0H31V82H0Z'
const T = 'M0 0H92V24H61V82H31V24H0Z'
const P = 'M0 0H60Q94 0 94 30Q94 61 60 61H30V82H0ZM30 23V39H55Q65 39 65 31Q65 23 55 23Z'
const checks = 'M0 39h16v15H0ZM16 54h16v14H16ZM0 68h16v14H0ZM32 39h16v15H32ZM32 68h16v14H32Z'
const letters: [string, number][] = [
  [G, 0],
  [I, 106],
  [T, 143],
  [checks, 211],
  [G, 265],
  [P, 371],
]
export function svgMark() {
  return (
    '<svg viewBox="0 0 488 82" aria-hidden="true"><g fill="currentColor" fill-rule="evenodd" transform="matrix(1 0 -.285 1 23.37 0)">' +
    letters
      .map(
        ([d, x]) =>
          '<path d="' +
          d +
          '" transform="translate(' +
          x +
          ' 0)"' +
          (d === checks ? ' fill="#f33919"' : '') +
          '/>',
      )
      .join('') +
    '</g></svg>'
  )
}
export const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 148"><rect width="148" height="148" rx="25" fill="#fcfcf9"/><g transform="matrix(.94 0 -.268 1 30 19)"><path d="${G}" fill="#101b17"/><path transform="translate(85 29)" d="${checks}" fill="#f33919"/></g></svg>`
let outlines: Path2D[] | undefined
export function wordmark(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color = '#092922',
  dot = '#f33919',
  center = false,
) {
  outlines ??= letters.map(([path]) => new Path2D(path))
  // Keep the original nominal print width so this fits existing signboards.
  const s = (size * 3.06) / 488
  g.save()
  g.translate(x - (center ? 244 : 0) * s + 23.37 * s, y - 41 * s)
  g.transform(s, 0, -0.285 * s, s, 0, 0)
  for (const [i, [d, x]] of letters.entries()) {
    g.save()
    g.fillStyle = d === checks ? dot : color
    g.translate(x, 0)
    g.fill(outlines[i], 'evenodd')
    g.restore()
  }
  g.restore()
}
