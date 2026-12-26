# Calendars and hosting

## GitHub

`GET /api/calendar?user=octocat` returns the 365 days before midnight today in UTC, oldest first. Only a validated GitHub handle is accepted. The response contains the handle, inclusive start, counts, green levels and source labels. A public profile can include anonymous counts the user has chosen to show. No commit messages or repository details are queried.

1. **GraphQL** is selected whenever the server has `GP_PUBLIC_TOKEN`. Use a dedicated, expiring fine-grained token with public repositories only and no additional account permissions. Use an account with no private access. Do not grant `read:user`, private repository or organization access. Never use a personal development token or a `VITE_` variable. See [GitHub authentication](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql) and [contribution visibility](https://docs.github.com/en/graphql/reference/users#contributionscollection).
2. Set `GP_PUBLIC_TOKEN` in the deployment's server environment and redeploy. For a local zsh session, `read -rs GP_PUBLIC_TOKEN` accepts a hidden value. Then run `export GP_PUBLIC_TOKEN` and `npm start`. Check `/api/calendar?user=torvalds` for `"source":"graphql"`. Unset the variable when finished. A rejected token produces an error.
3. With no token, the server reads the public contribution grid and tooltips on GitHub, validates every included date and returns `"source":"profile"`. GitHub can change this HTML or restrict automated traffic. Set `GP_PUBLIC_PROFILES=0` to turn off that fallback.

The adapter coalesces duplicate lookups and caches complete calendars for up to 20 minutes, expiring at the UTC day boundary. Rate controls apply per process. Hidden counts, missing dates, missing users and access or network errors are distinct from a valid empty calendar. On a static-only host use imports and demos.

## World records

Enter a username, paste a GitHub profile or repository URL, or visit `/octocat` to race. Pasted URLs are parsed in the browser. Only the owner is sent to the service. A single-segment rewrite to `/index.html` serves direct links on Vercel and the included Node server. Older `#world=octocat` links also work.

You can race without signing in. Each profile gets a new ranked track at midnight UTC. The generator uses the calendar start date to choose routes around the blocks, so a quiet day can still bring new corners. The first verified record fixes the course for the rest of that UTC day, even if GitHub later adjusts contribution counts. Until then, the track has no ghost. A friend’s challenge always uses its embedded opponent.

### Enable named records

1. Register a [GitHub OAuth App](https://github.com/settings/developers) with the homepage and callback set to the production origin with a trailing slash. Here both are `https://git-gp.vercel.app/`. Leave the device flow disabled. A separate app is appropriate for a different origin.
2. Set `GITHUB_OAUTH_CLIENT_ID` and the sensitive `GITHUB_OAUTH_CLIENT_SECRET` only in the server’s production environment. For another host, also set `GITHUB_OAUTH_ORIGIN` to that origin, including its scheme and port. Never prefix secrets with `VITE_`. The credentials are separate from any calendar token.
3. Connect a private Vercel Blob store to production and redeploy. The integration supplies the server token. Local development and single-process Node hosting use `.work/records` instead. Keep that directory on persistent storage.
4. Check `GET /api/record?user=octocat` on the configured host. It returns the UTC race date in `day`, a record or `null`, and the public OAuth client ID when sign-in is enabled. Missing credentials or an unrelated preview host disable publishing.

A first or faster finish offers GitHub sign-in. Choosing **Not now** keeps the recording local. After approval, a [one-use code and PKCE verifier](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) accompany the course digest and controls in a same-origin `POST` to the record endpoint. The OAuth flow requests [public profile access with no extra scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps). The server reads the driver’s login from GitHub, discards the access token and ignores client-supplied names. The public record contains the frozen calendar, replay, time and driver’s login. Do not log request bodies or OAuth query parameters.

The server reads the race date when the request arrives. It checks the submitted date, fetches its own calendar for a new course, verifies the course digest and simulates up to ten minutes of controls. An old course cannot claim today's record. Laps that miss midnight during a race or GitHub sign-in stay local. A restart opens the current track.

Storage keys include the generator, leaderboard series, UTC date and lowercase profile. A new day uses a fresh key without a scheduled job or deletion. Earlier winners remain in storage. On December 14, 2026 UTC, the server also checks for a matching undated record from the previous release. Saved replays retain their original generator and physics.

Conditional writes compare the latest ETag and preserve the first finish in a tie. The server rejects extra inputs, old physics and marked demo runs. Automated inputs can still produce valid times. The game submits no live room, friend challenge, demo, import or practice run.

With the development server running, use `node tools/world.mjs` to exercise a disposable leaderboard and simulated GitHub authorization in independent browsers. `node tools/results.mjs` checks profile links, posters, sharing and the finish grid without publishing anything.

After a production release, run `GP_URL=https://git-gp.vercel.app node tools/results.mjs signin` to check the public sign-in configuration. The test uses a simulated first-place finish and intercepts the redirect to GitHub. It verifies the callback origin, permissions and PKCE challenge, then simulates cancellation and checks that the lap stays local. It never authorizes an account or uploads a recording.

## PostHog analytics

Set `VITE_POSTHOG_TOKEN` to the public PostHog project token and `VITE_POSTHOG_HOST` to `https://us.i.posthog.com` before building. Both values are required for analytics. Never use a personal API key. Leave the token unset in development and previews to keep them out of production reports. See [.env.example](../.env.example).

On Vercel, keep [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables) enabled. With `VERCEL=1`, the SDK sends requests to `/_gp-pitwall` on the game origin and links to `https://us.posthog.com`. The [rewrites](../vercel.json) send `/static/` and `/array/` under this prefix to the US asset host before forwarding other requests to US ingestion. Standalone Node and Vite runs use the configured host directly.

The [Vercel proxy](https://posthog.com/docs/advanced/proxy/vercel) adds Edge Requests and Fast Data Transfer usage. External rewrites can forward cookies and authorization headers. The SDK uses local storage. Review the proxy before adding site-wide authentication cookies.

The browser loads the SDK separately and skips it when Do Not Track or Global Privacy Control is active. Events use anonymous browser and session IDs. The game labels profile links as `/:username` and sends only the referring origin. It excludes raw paths, queries, fragments, player names, calendars, recordings and OAuth data. Session replay, automatic interaction recording and person profiles are disabled.

| Event | When it counts |
| --- | --- |
| `$pageview`, `$pageleave`, `$web_vitals` | Document visits, exits and numeric page timings. Changes to the race URL do not start new visits. |
| `track_requested`, `track_load_failed` | A valid home submission, direct profile link or demo request, and any failure shown for that request. |
| `race_started` | First playable tick after the lights go out. Restarts are marked. Watching and practice are excluded. |
| `race_finished` | Crossing the line, with lap time in milliseconds, personal best, impacts and boosts. |
| `multiplayer_room_created`, `multiplayer_joined` | The room assigns a new host or guest seat. A reconnect keeps the existing seat. |
| `multiplayer_invite_copied`, `multiplayer_invite_opened` | The clipboard write succeeds, or a browser without a seat opens a well-formed invite. These can repeat. Opening a link does not join the room. |
| `multiplayer_room_failed` | Creating or joining fails before the driver has a seat. Only a fixed reason category is sent. |
| `multiplayer_round_ended` | The host receives the official outcome. `end_reason` is `finish`, `timeout` or `left`. Only `finish` counts as both drivers finishing. |
| `share_opened`, `share_action` | Opening the sheet and choosing a method. `x_composer` records opening the composer. It cannot confirm publication. |
| `record_claim_started`, `record_claimed` | Leaving for GitHub and receiving a confirmed win from the record API. |

Private races use `race_mode=multiplayer` and `player_role=host` or `guest`. The older live relay keeps `race_mode=live`. Both private drivers report `race_started` at the server's start signal and `race_finished` at their own confirmed crossing. Filter starts to the host to count races once. Filter those starts to `round_type=rematch` for rematches. A cancelled grid does not count. These are browser observations, so blocking analytics or closing the host's tab can leave a race uncounted.

Run `node tools/analytics.mjs` with Chrome installed to exercise the browser SDK against a disposable local collector. It supplies its own test token, simulates a GitHub callback and checks a private race, a rematch and page reloads. Invite pages are classified as `/room`. Room IDs and seat tickets stay out of analytics.

After a release, check that `/_gp-pitwall/static/array.js` serves JavaScript and `/_gp-pitwall/array/<project-token>/config` serves JSON. In an analytics-enabled session, check for successful same-origin POSTs to `/_gp-pitwall/e/` and confirm events arrive in PostHog. The game bundles its SDK and disables flag polling, so asset and `/flags/` requests may be absent during normal play.

## Import

Download [the sample](../public/sundaze.json). Use a valid `handle`, a UTC `start` in YYYY-MM-DD format and exactly 365 nonnegative integer `counts`. Optional `levels` must be 365 integers from 0 to 4, with 0 only on empty days. The game can also import a raw response to the [server query](../server/calendar.mjs) with 365 consecutive days.

Open the menu in the top right. Choose **Settings → Import JSON** or **Home & Away → Use two JSON files**. Open a `.gp` file from **Settings → Open replay**. Files stay in the browser until you choose to share a challenge. Imported calendars are labeled.

## Deploy

- Vercel uses [vercel.json](../vercel.json), Vite's `dist` and the four functions in `api/`. No build secrets are required. `VITE_ROOM_URL` can point to a separate WebSocket endpoint at build time. Treat it as public.
- On one Node host, `npm start` serves the game, adapter and relay on the same port. Default bind is `127.0.0.1:4267`. Set `HOST` and `PORT` for the host. Forward WebSocket upgrades at `/api/room` and `/api/race` and preserve the public Host and Origin through the TLS proxy.
- A Home & Away room lives in memory on one process. The configured Vercel Function has a 300-second limit and new connections can land on different instances. Use prompt starts for live play. If a room expires, fills up or lands on another server, the game offers the asynchronous race. See [WebSocket lifecycle and coordination](https://vercel.com/docs/functions/websockets).
- For reliable live pairing across deployments, run a single long-lived Node instance, for example `HOST=0.0.0.0 PORT=4267 GP_ALLOWED_ORIGIN=https://your-game.example npm start` behind TLS. Set the frontend's `VITE_ROOM_URL=wss://rooms.example/api/room` and rebuild. Match the exact game origin, without a trailing slash. Multiple relay workers would need shared room state and pub/sub.

### Play with friend

Share links use `/race/join#race=<key>`. Serve `dist/invite.html` at `/race/join` with or without a trailing slash. It loads the same game as `dist/index.html` and includes the multiplayer title, description and `/og-race.jpg` for link previews. Crawlers receive only the public path. Older `/#race=<key>` links still join through the homepage and retain its preview. Single-segment names including `/race` and `/join` remain GitHub tracks.

The single-track race uses `/api/race`. One Node process holds both seats, the host’s calendar, physics at 120 Hz and the finish clock. On a separate server the client derives that path from a `VITE_ROOM_URL` ending in `/api/room`. Use one owner with the exact allowed game origin as above. The 300-second Home & Away relay cannot host this mode by itself.

The time gap uses the last forward crossing of the trailing driver's position on the track. The server sends one signed split for both seats. The leader sees a negative time and the trailing driver sees a positive time. The readout clears when the cars are level or the confirmed race state falls behind.

In Vercel production, `www.git.gp` and `git-gp.vercel.app` share the same race server. The apex redirects to `www`. The build and function use `VERCEL_ENV` and `VERCEL_PROJECT_PRODUCTION_URL` to select the fixed origins in [hosting.mjs](../server/hosting.mjs). Leave `VITE_ROOM_URL` unset to use this configuration. For a review, set `GP_PREVIEW_RACES=1` at build and runtime only for that preview. Open the unique deployment URL. Each preview has its own server and disables the analytics client, record storage and GitHub sign-in.

A same-origin POST to `/api/arena` uses project OIDC to find or start one ephemeral Vercel Sandbox per deployment and 40-minute window in sfo1. The bundled server has no project credentials and outbound networking is disabled. Both race modes use secure WebSockets to that server. Joining only looks up a running server. A public window prefix routes a room through a window change. A deployment change requires a fresh invite for anyone who has yet to join. New rooms keep enough time on the server to finish. [Sandbox usage and data transfer](https://vercel.com/docs/sandbox/pricing) can incur charges.

An invite carries a random room key in the URL fragment. Only an explicit join takes the open seat. A separate per-tab ticket allows a 15-second in-race reconnect. Keep links private. Avoid logging fragments, socket messages, calendar bodies or session storage. Lobbies last 15 minutes. The trailing driver has up to 45 seconds after the first finish within a four-minute race limit. A room including rematches lasts at most 35 minutes. If its owner stops, create a new race.

### Home & Away and challenges

Challenge links carry a compressed, checksummed replay after the `#`. The calendar lookup never receives a replay. The live relay receives a room code, course digest, transient positions and completed input traces. It holds no account or leaderboard. All parties need the same generator version. The browser saves preferences and personal bests locally when storage is available.
