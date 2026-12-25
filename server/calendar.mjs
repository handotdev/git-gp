// Only these fields ever leave the adapter. Never forward an upstream error
// body, auth scope, profile metadata or the contents of a private repository.
const DAY = 86400000
const date = (n) => new Date(n).toISOString().slice(0, 10)
const userPattern = /^[a-z0-9](?:[a-z0-9]|-(?!-)){0,38}$/i
const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']
const graph = `query Calendar($login: String!, $start: DateTime!, $end: DateTime!) {
  user(login: $login) {
    login
    contributionsCollection(from: $start, to: $end) {
      contributionCalendar { weeks { contributionDays { date contributionCount contributionLevel } } }
    }
  }
}`
export class CalendarError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
const error = (code, msg) => {
  throw new CalendarError(code, msg)
}
const missing = () => error(404, 'No public GitHub user found under that name.')
const broken = () => error(502, 'GitHub returned an incomplete calendar. Try again or import a year.')
const limit = () => error(429, 'Too many lookups. Try later or import your calendar.')
const failed = () => error(503, 'GitHub is unavailable. Try again, import a year or run a demo.')
export async function getData(response) {
  if (response.status === 404) missing()
  if (response.status === 429 || (response.headers.get('x-ratelimit-remaining') === '0' && !response.ok))
    limit()
  if (response.status === 401 || response.status === 403)
    error(503, 'Calendar access is temporarily unavailable.')
  if (!response.ok) failed()
  if (Number(response.headers.get('content-length')) > 1500000) broken()
  let raw = '',
    size = 0
  const decoder = new TextDecoder()
  if (!response.body) broken()
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 1500000) broken()
    raw += decoder.decode(chunk, { stream: true })
  }
  return raw + decoder.decode()
}
export function graphDays(result) {
  if (result.errors?.length) {
    if (result.errors.some((e) => e.type === 'NOT_FOUND')) missing()
    if (result.errors.some((e) => e.type === 'RATE_LIMITED')) limit()
    failed()
  }
  if (result.data?.user === null) missing()
  const weeks = result.data?.user?.contributionsCollection?.contributionCalendar?.weeks
  if (!Array.isArray(weeks) || weeks.length > 55) broken()
  return weeks.flatMap((w) =>
    w.contributionDays.map((d) => [d.date, d.contributionCount, levels.indexOf(d.contributionLevel)]),
  )
}
function attr(str, name) {
  return new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(str)?.[1]
}
// The optional no-token source is GitHub's publicly visible profile calendar.
// Treat any format drift or hidden counts as unavailable, never fill in zeroes.
export function profileDays(html) {
  const tips = new Map()
  for (const m of html.matchAll(
    /<tool-tip\s([^>]+)>\s*(No|\d[\d,]*) contributions? on [^<]+<\/tool-tip>/gi,
  )) {
    const id = attr(m[1], 'for')
    if (id) tips.set(id, m[2] === 'No' ? 0 : Number(m[2].replaceAll(',', '')))
  }
  let days = []
  for (const m of html.matchAll(/<td\s([^>]+)>/gi)) {
    const dt = attr(m[1], 'data-date')
    if (!dt) continue
    days.push([dt, tips.get(attr(m[1], 'id')), Number(attr(m[1], 'data-level'))])
  }
  if (days.length < 365 || days.length > 373) broken()
  return days
}
export function normalize(days, handle, t0, source) {
  const cells = new Map()
  for (const [dt, n, l] of days) {
    if (
      cells.has(dt) ||
      !Number.isInteger(n) ||
      n < 0 ||
      n > 2147483647 ||
      !Number.isInteger(l) ||
      l < 0 ||
      l > 4 ||
      !!n !== !!l
    )
      broken()
    cells.set(dt, [n, l])
  }
  const counts = [],
    bands = []
  for (let i = 0; i < 365; i++) {
    const d = cells.get(date(t0 + i * DAY))
    if (!d) broken()
    counts.push(d[0])
    bands.push(d[1])
  }
  return { handle, start: date(t0), counts, levels: bands, origin: 'github', source }
}
export async function lookup(
  handle,
  {
    token = process.env.GP_PUBLIC_TOKEN,
    now = Date.now(),
    request = fetch,
    profile = process.env.GP_PUBLIC_PROFILES !== '0',
  } = {},
) {
  if (typeof handle !== 'string' || !userPattern.test(handle) || handle.endsWith('-'))
    error(400, 'Enter a valid GitHub username.')
  const t0 = Math.floor(now / DAY) * DAY - 365 * DAY,
    start = date(t0),
    end = date(t0 + 364 * DAY)
  const headers = { 'User-Agent': 'git.gp public contribution calendar', 'Accept-Language': 'en-US' }
  const signal = AbortSignal.timeout(10500)
  try {
    if (token) {
      const response = await request('https://api.github.com/graphql', {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { ...headers, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: graph,
          variables: { login: handle, start: start + 'T00:00:00Z', end: end + 'T23:59:59Z' },
        }),
      })
      return normalize(graphDays(JSON.parse(await getData(response))), handle, t0, 'graphql')
    }
    if (!profile) error(503, 'Public lookups are off. Import your calendar or try a demo.')
    const years = [...new Set([start.slice(0, 4), end.slice(0, 4)])]
    const days = await Promise.all(
      years.map(async (y) => {
        const url =
          'https://github.com/users/' + handle + '/contributions?from=' + y + '-01-01&to=' + y + '-12-31'
        return profileDays(await getData(await request(url, { headers, signal, redirect: 'error' })))
      }),
    )
    return normalize(days.flat(), handle, t0, 'profile')
  } catch (e) {
    if (e instanceof CalendarError) throw e
    failed()
  }
}
const cache = new Map(),
  pending = new Map(),
  rates = new Map()
export async function calendarAPI(req, res) {
  // New room requests keep the profile handle out of the URL and
  // shared caches. The existing solo GET contract stays unchanged.
  const room = req.method === 'POST' && typeof req.headers['x-gp-calendar'] === 'string'
  const reply = (status, body, ttl = 0) => {
    if (room) ttl = 0
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader(
      'Cache-Control',
      ttl ? 'public, max-age=' + Math.min(ttl, 90) + ', s-maxage=' + ttl : 'no-store',
    )
    res.statusCode = status
    res.end(JSON.stringify(body))
  }
  try {
    if (req.method !== 'GET' && !room) return reply(405, { error: 'Use GET.' })
    if (room && (!req.headers.origin || new URL(req.headers.origin).host !== req.headers.host))
      return reply(403, { error: 'Use this game’s race form.' })
    const params = new URL(req.url, 'http://localhost').searchParams
    const handle = (room ? req.headers['x-gp-calendar'] : params.get('user') || '').toLowerCase()
    if (handle.length > 39 || params.size !== (room ? 0 : 1))
      return reply(400, { error: 'Enter one username.' })
    const now = Date.now(),
      key = date(now) + '/' + handle
    const hit = cache.get(key)
    if (hit?.expires > now) return reply(200, hit.data, Math.floor((hit.expires - now) / 1000))
    const ip = process.env.VERCEL ? req.headers['x-real-ip'] || 'edge' : req.socket.remoteAddress
    const rate = rates.get(ip) || { hits: 0, end: now + 60000 }
    if (rate.end < now) {
      rate.end = now + 60000
      rate.hits = 0
    }
    if (++rate.hits > 25 || pending.size >= 16) limit()
    if (rates.size > 3000) rates.delete(rates.keys().next().value)
    rates.set(ip, rate)
    let p = pending.get(key)
    if (!p) {
      p = lookup(handle, { now }).finally(() => pending.delete(key))
      pending.set(key, p)
    }
    const data = await p
    // GitHub can answer after the UTC rollover. Cache time starts when
    // this response leaves, so subtract the lookup time before setting it.
    const sent = Date.now()
    const midnight = now - (now % DAY) + DAY
    const ttl = Math.min(1200, Math.floor((midnight - sent) / 1000))
    if (ttl <= 0) return reply(200, data)
    if (cache.size >= 450) cache.delete(cache.keys().next().value)
    cache.set(key, { data, expires: sent + ttl * 1000 })
    reply(200, data, ttl)
  } catch (e) {
    if (e instanceof CalendarError) reply(e.code, { error: e.message }, e.code === 404 ? 60 : 0)
    else reply(503, { error: 'Calendar service unavailable.' })
  }
}
