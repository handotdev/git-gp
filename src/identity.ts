// One set of outlines for HTML, timing sheets, the 3D gantry and exports.
// Coordinates are on a 114 unit em with the baseline at 84.
const G =
  'M47 23H71V80C71 101 58 113 34 113C14 113 4 106 2 94H27C28 97 31 98 36 98C43 98 47 94 47 87V78C42 83 37 86 28 86C12 86 0 74 0 54C0 35 12 21 29 21C37 21 43 24 47 29ZM35.5 40C28.5 40 24 45 24 54C24 62 28.5 67 35.5 67C43 67 47 62 47 54C47 45 43 40 35.5 40Z'
const I = 'M75 23H99V84H75ZM75 0H99V18H75Z'
const T = 'M109 7H133V23H150V40H133V60Q133 66 140 66H148V84H133Q109 84 109 62V40H103V23H109Z'
const P =
  'M0 23H24V29Q31 21 42 21C60 21 71 34 71 54C71 72 60 86 42 86Q31 86 24 79V112H0ZM35.5 40C28 40 24 45 24 54C24 62 28 67 35.5 67C43 67 47 62 47 54C47 45 43 40 35.5 40Z'
const period = 'M153 61H177V84H153Z'
const letters: [string, number][] = [
  [G + I + T, 0],
  [G, 181],
  [P, 256],
]
export function svgMark() {
  return (
    '<svg viewBox="0 0 348 114" aria-hidden="true"><g fill="currentColor" fill-rule="evenodd" transform="translate(25 0) skewX(-13)">' +
    letters.map(([d, x]) => '<path d="' + d + '" transform="translate(' + x + ' 0)"/>').join('') +
    '<path d="' +
    period +
    '" fill="#f33919"/></g></svg>'
  )
}
export function wordmark(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color = '#092922',
  dot = '#f33919',
  center = false,
) {
  g.save()
  const s = size / 114
  g.translate(x - (center ? 174 : 0) * s + 25 * s, y - 57 * s)
  g.transform(s, 0, -0.230868 * s, s, 0, 0)
  g.fillStyle = color
  for (const [path, x] of letters) {
    g.save()
    g.translate(x, 0)
    g.fill(new Path2D(path), 'evenodd')
    g.restore()
  }
  g.fillStyle = dot
  g.fill(new Path2D(period))
  g.restore()
}
