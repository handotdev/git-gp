# Calendars and hosting

## GitHub

`GET /api/calendar?user=octocat` returns the 365 days before midnight today in UTC, oldest first. Only a validated GitHub handle is accepted. The response contains the handle, inclusive start, counts, green levels and source labels. A public profile can include anonymous counts the user has chosen to show. No commit messages or repository details are queried.

1. **GraphQL** is selected whenever the server has `GP_PUBLIC_TOKEN`. Use a dedicated, expiring fine-grained token with public repositories only and no additional account permissions. Use an account with no private access. Do not grant `read:user`, private repository or organization access. Never use a personal development token or a `VITE_` variable. See [GitHub authentication](https://docs.github.com/en/graphql/guides/forming-calls-with-graphql) and [contribution visibility](https://docs.github.com/en/graphql/reference/users#contributionscollection).
2. Set `GP_PUBLIC_TOKEN` in the deployment's server environment and redeploy. For a local zsh session, `read -rs GP_PUBLIC_TOKEN` accepts a hidden value. Then run `export GP_PUBLIC_TOKEN` and `npm start`. Check `/api/calendar?user=torvalds` for `"source":"graphql"`. Unset the variable when finished. A rejected token produces an error.
3. With no token, the server reads the public contribution grid and tooltips on GitHub, validates every included date and returns `"source":"profile"`. GitHub can change this HTML or restrict automated traffic. Set `GP_PUBLIC_PROFILES=0` to turn off that fallback.

The adapter coalesces duplicate lookups and caches complete calendars for up to 20 minutes, expiring at the UTC day boundary. Rate controls apply per process. Hidden counts, missing dates, missing users and access or network errors are distinct from a valid empty calendar. On a static-only host use imports and demos.

## World records

A username entered on the home page opens an anonymous time trial. The first accepted drive fixes the public year for that username and generation of the game. This keeps the same course playable after midnight. Drivers can choose **Pause → Race latest year** when the current calendar differs. That run is unranked. A shared `#world=octocat` link always asks for the current leader. A friend's challenge always uses its embedded opponent.

`GET /api/record?user=octocat` reads the fastest verified controls and frozen public contribution counts. `POST` accepts a course digest and at most ten minutes of controls. For a new track the server obtains its own calendar from GitHub. It rebuilds the course and simulates every tick, checking the exact time and rejecting extra inputs, old physics and marked demo runs. Earlier finishes win ties. This verifies the physics, not the human behind the wheel. A script can also generate valid controls. The player supplies no identity. No room, demo, imported file, replay or practice run is submitted.

Vercel production uses a linked private Blob store with server credentials from the integration. Connect a private store to the production environment and redeploy before testing a new installation. The function bypasses the read cache, creates each key once, then uses conditional writes with the current ETag. The public API only returns the record. Storage keys are separated by generator, handling revision and lowercase profile. There is no paid fallback. Local development and single-process Node hosting use `.work/records` on disk. Keep that directory on persistent storage. Run `node tools/world.mjs` with the development server running to test a disposable local leaderboard in independent browsers.

## Import

Download [the sample](../public/sundaze.json). Use a valid `handle`, a UTC `start` in YYYY-MM-DD format and exactly 365 nonnegative integer `counts`. Optional `levels` must be 365 integers from 0 to 4, with 0 only on empty days. The game can also import a raw response to the [server query](../server/calendar.mjs) with 365 consecutive days.

Open the menu in the top right. Choose **Settings → Import JSON** or **Race a friend → Use two JSON files**. Open a `.gp` file from **Settings → Open replay**. Files stay in the browser until you choose to share a challenge. Imported calendars are labeled.

## Deploy

- Vercel uses [vercel.json](../vercel.json), Vite's `dist` and the three functions in `api/`. No build secrets are required. `VITE_ROOM_URL` can point to a separate WebSocket endpoint at build time. Treat it as public.
- On one Node host, `npm start` serves the game, adapter and relay on the same port. Default bind is `127.0.0.1:4267`. Set `HOST` and `PORT` for the host. Forward WebSocket upgrades at `/api/room` and preserve the public Host and Origin through the TLS proxy.
- A room lives in memory on one process. The configured Vercel Function has a 300-second limit and new connections can land on different instances. Use prompt starts for live play. If a room expires, fills up or lands on another server, the game offers the asynchronous race. See [WebSocket lifecycle and coordination](https://vercel.com/docs/functions/websockets).
- For reliable live pairing across deployments, run a single long-lived Node instance, for example `HOST=0.0.0.0 PORT=4267 GP_ALLOWED_ORIGIN=https://your-game.example npm start` behind TLS. Set the frontend's `VITE_ROOM_URL=wss://rooms.example/api/room` and rebuild. Match the exact game origin, without a trailing slash. Multiple relay workers would need shared room state and pub/sub.

Links carry a compressed, checksummed replay after the `#`. The calendar lookup never receives a replay. The live relay receives a room code, course digest, transient positions and completed input traces. It holds no account or leaderboard. All parties need the same generator version. The browser saves preferences and personal bests locally when storage is available.
