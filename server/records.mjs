import { lookup } from './calendar.mjs'
import { handleOK, iso, raceDay, year } from '../src/calendar.ts'
import { course, dailyTrack, DAILY_GENERATOR } from '../src/course.ts'
import { HANDLING, MAX_TICKS, HZ } from '../src/drive.ts'
import { id, Replay, RECORD_SERIES, rankedHandling } from '../src/replay.ts'
import { blobStore, localStore } from './record-store.mjs'
import { githubOAuth } from './github.mjs'

const MAX_BODY = Math.ceil((MAX_TICKS * 4) / 3) + 1024
const namespace = 'gp-' + DAILY_GENERATOR + '-h' + RECORD_SERIES + '-'
// The last release stored a single undated v2 winner per username. Honor
// matching records on rollout day without reading this key on future days.
const lastUndatedDay = '2026-12-14'
const rates = new Map()
const invalid = (status, message) => {
  throw Object.assign(Error(message), { status })
}
function rateLimit(req) {
  const ip = process.env.VERCEL ? req.headers['x-real-ip'] || 'edge' : req.socket.remoteAddress
  const now = Date.now()
  let entry = rates.get(ip)
  if (!entry || now >= entry.end) {
    if (rates.size >= 4000) rates.delete(rates.keys().next().value)
    rates.set(ip, (entry = { end: now + 60000, cost: 0 }))
  }
  entry.cost += req.method === 'POST' ? 6 : 1
  if (entry.cost > 75) invalid(429, 'Try again in a minute.')
}

async function submission(req) {
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
    invalid(403, 'Different origin.')
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) invalid(415, 'Expected JSON.')
  const large = () => invalid(413, 'Recording too long.')
  if (Number(req.headers['content-length']) > MAX_BODY) large()
  let raw = req.body
  if (raw === undefined) {
    let total = 0
    const chunks = []
    for await (const chunk of req) {
      total += chunk.length
      if (total > MAX_BODY) large()
      chunks.push(chunk)
    }
    raw = Buffer.concat(chunks).toString('utf8')
  }
  if (typeof raw === 'object' && !Buffer.isBuffer(raw)) raw = JSON.stringify(raw)
  if (Buffer.byteLength(raw) > MAX_BODY) large()
  try {
    return JSON.parse(raw)
  } catch {
    invalid(400, 'Invalid JSON.')
  }
}

function validateShape(body) {
  const run = body?.run
  if (
    typeof body?.course !== 'string' ||
    !/^gp\.\d+\.[a-z\d]{1,7}$/.test(body.course) ||
    run?.handling !== HANDLING ||
    run.demo !== undefined ||
    !Number.isSafeInteger(run.ms) ||
    run.ms < 42000 ||
    run.ms > (MAX_TICKS * 1000) / HZ ||
    typeof run.keys !== 'string' ||
    !/^[\w-]+$/.test(run.keys) ||
    Math.abs((Math.floor((run.keys.length * 3) / 4) * 1000) / HZ - run.ms) > 9
  )
    invalid(400, 'Invalid recording.')
  // Never persist arbitrary client fields or claimed player identities.
  return { ms: run.ms, keys: run.keys, handling: HANDLING }
}

// Take one server timestamp for the entire attempt, including OAuth,
// calendar lookup and conditional write retries. A lap never changes days.
export async function challenge(handle, body, store, calendar = lookup, driver, now = Date.now()) {
  if (!handleOK(handle)) invalid(400, 'Invalid username.')
  handle = handle.toLowerCase()
  const day = iso(now)
  const key = namespace + day + '-' + handle + '.json'
  const run = body === undefined ? null : validateShape(body)
  if (run && !handleOK(driver)) invalid(401, 'Sign in with GitHub to publish a record.')
  let checked
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await store.read(key)
    let best = current?.value
    if (!best && day === lastUndatedDay) {
      const old = await store.read('gp-2-h4-' + handle + '.json')
      if (old && raceDay(old.value.track) === day) best = old.value
    }
    if (
      best &&
      (best.track.handle !== handle ||
        !rankedHandling(best.run.handling) ||
        best.track.origin !== 'github' ||
        raceDay(best.track) !== day)
    )
      throw Error('Corrupt record.')
    if (!run) return { record: best ?? null }
    const track = best?.track ?? checked?.track ?? dailyTrack(year(await calendar(handle, { now })))
    if (
      track.origin !== 'github' ||
      track.handle !== handle ||
      raceDay(track) !== day ||
      id(track) !== body.course
    )
      invalid(409, 'The record is on a different edition of this course.')
    if (!checked) {
      try {
        const replay = new Replay(course(track), run)
        if (replay.samples.some((sample) => sample.v < 0)) run.reverse = true
      } catch {
        invalid(422, 'The recording does not match this finish.')
      }
      checked = { track, run, driver }
    }
    if (best && best.run.ms <= run.ms) return { record: best, won: false }
    if (await store.write(key, checked, current?.etag))
      return { record: checked, won: true, previous: best?.run.ms ?? null }
  }
  invalid(503, 'Busy finish line. Try again.')
}
export function makeRecordAPI(store, calendar = lookup, oauth = githubOAuth(), clock = Date.now) {
  return async function handler(req, res) {
    const now = clock()
    const day = iso(now)
    const reply = (code, data) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'private, no-store')
      res.statusCode = code
      res.end(JSON.stringify({ day, ...data }))
    }
    try {
      if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'Use GET or POST.' })
      const params = new URL(req.url, 'http://localhost').searchParams
      const name = params.get('user')
      if (params.size !== 1 || !handleOK(name)) return reply(400, { error: 'Enter one GitHub username.' })
      rateLimit(req)
      if (req.method === 'GET') {
        const result = await challenge(name, undefined, store, calendar, undefined, now)
        return reply(200, { ...result, clientId: oauth.client(req) })
      }
      const body = await submission(req)
      validateShape(body)
      if (body.day !== undefined && body.day !== day) invalid(409, 'This daily track has closed.')
      const driver = await oauth.driver(req, body.proof)
      reply(200, await challenge(name, body, store, calendar, driver, now))
    } catch (e) {
      if (e.status && [400, 401, 403, 409, 413, 415, 422, 429].includes(e.status))
        return reply(e.status, { error: e.message })
      reply(503, { error: 'World records unavailable.' })
    }
  }
}
// Preview tracks have a real UTC race day but no production leaderboard,
// even if an integration accidentally supplies storage or OAuth variables.
export const recordAPI =
  process.env.VERCEL_ENV === 'preview'
    ? makeRecordAPI({ read: () => null }, lookup, githubOAuth({ clientId: '', secret: '' }))
    : makeRecordAPI(process.env.VERCEL === '1' ? blobStore : localStore())
