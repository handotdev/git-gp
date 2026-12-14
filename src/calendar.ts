export const DAY = 86400000
export const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const lastYear = (time = Date.now()) => iso(time - 365 * DAY)
// The first day outside the 365 completed UTC days is the race date.
export const raceDay = (y: Year) => iso(Date.parse(y.start) + 365 * DAY)
export const labels = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
export const weekDays = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  x = clamp((x - a) / (b - a))
  return x * x * (3 - 2 * x)
}
export const ease = (a: number, b: number, x: number) => {
  x = clamp((x - a) / (b - a))
  return x ** 3 * (x * (6 * x - 15) + 10)
}
export const rnd = (n: number) => {
  let x = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
export const palette = ['#e2e5dc', '#a1e598', '#4dcd74', '#14a65d', '#006c45']
export type Year = {
  // Only ranked play and the replay codec select a special generator.
  // Imports and the original block courses use version 2 by default.
  generator?: 1 | 3
  handle: string
  start: string
  counts: number[]
  origin: 'github' | 'demo' | 'import'
  levels?: number[]
}
// A challenge can reconstruct the same calendar in a new object. Keep
// the prepared world only when both the road and all of its labels match.
export function sameYear(a: Year, b: Year) {
  return (
    a === b ||
    (a.handle === b.handle &&
      a.origin === b.origin &&
      a.start === b.start &&
      a.generator === b.generator &&
      a.counts.length === b.counts.length &&
      a.levels?.length === b.levels?.length &&
      a.counts.every((v, i) => v === b.counts[i] && a.levels?.[i] === b.levels?.[i]))
  )
}
export type Cell = {
  id: number
  w: number
  r: number
  n: number
  level: number
  date: string
  month: string
  label: string
}
export const handleOK = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-z\d]([a-z\d]|-(?!-)){0,38}$/i.test(s) && !s.endsWith('-')
export function year(input: any): Year {
  if (!input || !handleOK(input.handle))
    throw Error('Use a GitHub username of up to 39 letters, numbers or hyphens.')
  let { handle, start, counts, levels, origin } = input
  if (
    typeof start !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(start) ||
    !Number.isFinite(Date.parse(start)) ||
    iso(Date.parse(start)) !== start ||
    start < '1970-01-01' ||
    start > '9998-12-31'
  )
    throw Error('Expected a valid start date in YYYY-MM-DD format.')
  if (
    !Array.isArray(counts) ||
    counts.length !== 365 ||
    !Array.from(counts).every((n) => Number.isInteger(n) && n >= 0 && n <= 2147483647)
  )
    throw Error('Expected 365 whole, non-negative daily counts.')
  if (
    levels !== undefined &&
    (!Array.isArray(levels) ||
      levels.length !== 365 ||
      !Array.from(levels).every((n, i) => Number.isInteger(n) && n >= 0 && n <= 4 && !!counts[i] === !!n))
  )
    throw Error('Invalid contribution levels.')
  return {
    handle,
    start,
    counts: [...counts],
    origin: origin === 'github' || origin === 'demo' ? origin : 'import',
    ...(levels ? { levels: [...levels] } : {}),
  }
}
export function importYear(input: any): Year {
  if (input?.counts) return year({ ...input, origin: 'import' })
  const days =
    input?.contributions ||
    input?.data?.user?.contributionsCollection?.contributionCalendar?.weeks?.flatMap(
      (w: any) => w.contributionDays,
    )
  if (
    !Array.isArray(days) ||
    days.length !== 365 ||
    !days.every((d, i) => typeof d?.date === 'string' && d.date === iso(Date.parse(days[0].date) + i * DAY))
  )
    throw Error('Import a calendar with 365 consecutive days. Check the sample JSON for the format.')
  return year({
    handle: input.handle || input.data?.user?.login,
    start: days[0].date,
    counts: days.map((d) => d.count ?? d.contributionCount),
  })
}
export function describe(data: Year) {
  const t0 = Date.parse(data.start),
    pad = new Date(t0).getUTCDay()
  const nz = data.counts.filter(Boolean).sort((a, b) => a - b),
    max = nz.at(-1) || 0,
    peak = max ? data.counts.indexOf(max) : -1
  const total = nz.reduce((n, x) => n + x, 0)
  const rank = (v: number) =>
    [0.25, 0.5, 0.75].reduce((l, q) => l + Number(v > nz[Math.floor((nz.length - 1) * q)]), 1)
  const days: Cell[] = data.counts.map((n, id) => {
    const d = new Date(t0 + id * DAY),
      month = labels[d.getUTCMonth()]
    return {
      id,
      n,
      level: data.levels?.[id] ?? (n ? rank(n) : 0),
      w: Math.floor((pad + id) / 7),
      r: (pad + id) % 7,
      date: iso(+d),
      month,
      label: month + ' ' + d.getUTCDate(),
    }
  })
  const months = days.filter((d, i) => i === 0 || days[i - 1].month !== d.month)
  const spans = (active: boolean) => {
    const runs: { start: number; length: number }[] = []
    for (const d of days)
      if (!!d.n === active) {
        if (!d.id || !!days[d.id - 1].n !== active) runs.push({ start: d.id, length: 0 })
        runs.at(-1)!.length++
      }
    return runs.sort((a, b) => b.length - a.length)
  }
  const gaps = spans(false),
    streak = spans(true)[0],
    end = days[364].date
  const range = [days[0], days[364]].map((d) => d.label + ', ' + d.date.slice(0, 4)).join(' – ')
  return { data, pad, total, peak, max, days, months, gaps, streak, end, range, active: nz.length }
}
export type Calendar = ReturnType<typeof describe>
export function demo(mode = 0): Year {
  const counts = Array.from({ length: 365 }, (_, i) => {
    const w = Math.floor(i / 7),
      r = i % 7,
      k = mode * 5501
    const activity =
      (0.7 + 0.25 * Math.sin(w * 0.77 + k) + 0.09 * Math.cos(w * 2)) * (r === 0 || r === 6 ? 0.52 : 1)
    if (mode === 2 || (!mode && i >= 165 && i <= 201) || (mode === 1 && i > 265 && i < 281)) return 0
    if (i === 220) return mode ? 8 : 54
    if ((i < 68 || i > 91) && rnd(i * 37 + 24 + k) > activity + 0.05) return 0
    return 1 + Math.floor((5 + 22 * activity) * rnd(i + 573 + k) ** 1.55)
  })
  return { counts, handle: ['sundaze', 'monsoon', 'offshore'][mode], origin: 'demo', start: '2025-12-14' }
}
