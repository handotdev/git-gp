import { handleOK } from '../src/calendar.ts'

const reject = (status, message) => {
  throw Object.assign(Error(message), { status })
}

// This OAuth app only identifies the driver of a single lap. The client sends
// a one-use authorization code and its PKCE verifier. No GitHub token, email,
// or client-supplied display name goes into a record or a browser response.
export function githubOAuth(
  {
    clientId = process.env.GITHUB_OAUTH_CLIENT_ID,
    secret = process.env.GITHUB_OAUTH_CLIENT_SECRET,
    origin = process.env.GITHUB_OAUTH_ORIGIN || 'https://git-gp.vercel.app',
  } = {},
  request = fetch,
) {
  const site = new URL(origin)
  return {
    client(req) {
      return clientId && secret && req.headers.host === site.host ? clientId : undefined
    },
    async driver(req, proof) {
      if (!this.client(req)) reject(503, 'GitHub sign-in unavailable.')
      if (req.headers.origin !== site.origin) reject(403, 'Different origin.')
      if (
        typeof proof?.code !== 'string' ||
        !/^[\w-]{8,256}$/.test(proof.code) ||
        typeof proof.verifier !== 'string' ||
        !/^[\w-]{43}$/.test(proof.verifier)
      )
        reject(401, 'Sign in with GitHub to publish a record.')

      const exchange = await request('https://github.com/login/oauth/access_token', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: secret,
          redirect_uri: site.origin + '/',
          code: proof.code,
          code_verifier: proof.verifier,
        }),
      })
      if (!exchange.ok) reject(503, 'GitHub sign-in unavailable.')
      const token = await exchange.json()
      if (!token.access_token || token.scope) reject(401, 'Sign in again to publish this lap.')
      const profile = await request('https://api.github.com/user', {
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + token.access_token,
          'User-Agent': 'git.gp',
        },
      })
      if (!profile.ok) reject(401, 'Could not confirm your GitHub account.')
      const { login, id } = await profile.json()
      if (!handleOK(login) || !Number.isSafeInteger(id) || id <= 0) reject(401, 'Invalid GitHub profile.')
      return login
    },
  }
}
