import { binary, pack, unpack, type Cup } from './replay.ts'

const pending = 'git.gp.claim'
export type Proof = { code: string; verifier: string }
const random = () => binary(crypto.getRandomValues(new Uint8Array(32)))

// Only the current tab has the recording and verifier. GitHub receives a
// random state and the S256 challenge, never a replay or track identifier.
export async function signIn(clientId: string, cup: Cup, night: boolean, personal: boolean) {
  const state = random()
  const verifier = random()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const replay = pack(cup)
  try {
    sessionStorage.setItem(
      pending,
      JSON.stringify({ state, verifier, replay, clientId, night, personal, at: Date.now() }),
    )
  } catch {
    throw Error('Allow site storage to keep this lap while you sign in.')
  }
  const url = new URL('https://github.com/login/oauth/authorize')
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: location.origin + '/',
    state,
    code_challenge: binary(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString()
  return url.href
}

export function resumeClaim(params: URLSearchParams) {
  const stored = sessionStorage.getItem(pending)
  const expired = 'Sign-in expired. Return to your results and try again.'
  if (!stored) throw Error(expired)
  const { state, verifier, replay, clientId, night, personal, at } = JSON.parse(stored)
  if (!state || params.get('state') !== state) throw Error('This sign-in did not start in this tab.')
  sessionStorage.removeItem(pending)
  const cup = unpack(replay)
  if (
    cup.tracks.length !== 1 ||
    cup.tracks[0].origin !== 'github' ||
    cup.demo ||
    !cup.a[0] ||
    cup.a[0].demo ||
    cup.b.length
  )
    throw Error('This lap cannot be published.')
  const code = params.get('code')
  const proof: Proof | undefined =
    code && !params.has('error') && Date.now() - at < 15 * 60 * 1000 ? { code, verifier } : undefined
  return { cup, clientId, night: !!night, personal: !!personal, proof }
}
