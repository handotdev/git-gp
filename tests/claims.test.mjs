import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { demo } from '../src/calendar.ts'
import { signIn, resumeClaim } from '../src/claim.ts'
import { course } from '../src/course.ts'
import { event } from '../src/replay.ts'
import { drive } from '../tools/challenge.mjs'
import { githubOAuth } from '../server/github.mjs'

const track = { ...demo(), origin: 'github', handle: 'sample-track' }
const cup = { ...event([track]), a: [drive(course(track))] }
const origin = 'https://test.example'

function tab(t) {
  const memory = new Map()
  const sessionStorage = {
    getItem: (key) => memory.get(key),
    setItem: (key, val) => memory.set(key, val),
    removeItem: (key) => memory.delete(key),
  }
  for (const [key, value] of Object.entries({ sessionStorage, location: { origin } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() =>
      old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key),
    )
  }
  return memory
}

test('one-time GitHub return is bound to the tab, state, exact replay and PKCE verifier', async (t) => {
  const memory = tab(t)
  const url = new URL(await signIn('example', cup, true, true))
  const params = url.searchParams
  assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize')
  assert.equal(params.get('redirect_uri'), origin + '/')
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert(!url.href.includes(track.handle))
  assert(!params.has('scope'))
  assert.throws(() => resumeClaim(new URLSearchParams({ state: 'wrong', code: 'anything' })), /this tab/)
  assert.equal(memory.size, 1)
  const reply = new URLSearchParams({ state: params.get('state'), code: 'returned-code' })
  const saved = resumeClaim(reply)
  assert.equal(saved.proof.code, 'returned-code')
  assert.equal(
    createHash('sha256').update(saved.proof.verifier).digest('base64url'),
    params.get('code_challenge'),
  )
  assert.equal(saved.cup.a[0].keys, cup.a[0].keys)
  assert(saved.personal && saved.night)
  assert.equal(memory.size, 0)
  assert.throws(() => resumeClaim(reply), /expired/)
})

test('cancelled or stale OAuth returns preserve the finish without authorizing a POST', async (t) => {
  const memory = tab(t)
  const prior = []
  for (const denied of [true, false]) {
    const url = new URL(await signIn('example', cup, false, false))
    const state = url.searchParams.get('state')
    assert(!prior.includes(state))
    prior.push(state)
    const params = new URLSearchParams({ state, code: 'returned-code' })
    if (denied) params.set('error', 'access_denied')
    else
      for (const [k, v] of memory)
        memory.set(k, JSON.stringify({ ...JSON.parse(v), at: Date.now() - 16 * 60000 }))
    const saved = resumeClaim(params)
    assert.equal(saved.proof, undefined)
    assert.equal(saved.cup.a[0].ms, cup.a[0].ms)
    assert.equal(memory.size, 0)
  }
})

test('missing client configuration, wrong hosts and tokens with extra permissions fail closed', async () => {
  const req = { headers: { host: 'test.example', origin } }
  const config = { origin, clientId: 'sample', secret: 'sample-secret' }
  const proof = { code: 'sample-code', verifier: 'v'.repeat(43) }
  const disabled = githubOAuth({ ...config, secret: '' })
  assert.equal(disabled.client(req), undefined)
  await assert.rejects(disabled.driver(req, proof), { status: 503 })
  let calls = 0
  const auth = githubOAuth(config, async () => {
    calls++
    return Response.json({ access_token: 'example', scope: 'repo' })
  })
  const other = { headers: { ...req.headers, host: 'other.example' } }
  assert.equal(auth.client(other), undefined)
  await assert.rejects(auth.driver(other, proof), { status: 503 })
  await assert.rejects(auth.driver(req, { ...proof, verifier: 'short' }), { status: 401 })
  assert.equal(calls, 0)
  await assert.rejects(auth.driver(req, proof), { status: 401 })
  assert.equal(calls, 1)
})
