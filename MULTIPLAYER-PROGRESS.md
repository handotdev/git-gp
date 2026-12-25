# git.gp private racing

Feature worktree `.work/git-gp-multiplayer`, branch `codex/git-gp-multiplayer`. Run `git rev-parse HEAD` for the exact revision. Leave the original checkout with the unfinished sound and UI changes alone. Stop at preview. URLs, private traces and retest details live only in the sibling `git-gp-multiplayer-review` folder.

## December 25 UTC

- Production baseline `3d59932`, Vercel `dpl_GutWRorsZxEpzEpV3RoPYvjmVnuv`, git.gp, www.git.gp and git-gp.vercel.app. See `baseline` for the original home, 87.685 s solo lap, Home & Away, mirror and 60 Hz timings.
- Hosted proof `71badde` survived a 308 s wait but its stopped Sandbox could not restart. First playable `6854e88` shared at 09:06. Subsequent room owners use overlapping 40-minute windows. Late join and cold start passed in `boundary` and `cold-sharded`. Last hosted QA `42de608` ran four demo races over 333 s on the same owner as a suspended host and delayed WebKit guest.
- `engine-e` covered 18.84 million paired ticks, 3.62 million close states and 1,024 reverse cases. `endurance5` kept 24 rooms active for 1,824 s with 384 results and no remaining sockets. `drills/lap1` reproduced all six knocks and a 6 ms finish. `thread-d` cleared by 7 cm.
- Cleared 264 clipped views in `boom-f`, preserved short brake taps, fixed a false reconnect grid and warmed both quality levels before the lights. `warm-b` removed the 100 ms hitch. `cpu-b` cleared startup warnings on the emulated phone. `resync` measured lamp cuts 1.9 ms apart in Chrome and Firefox and 0.2 ms in Chrome touch and WebKit.
- `bench-h` at `2c2c48f` measured 140,542 intervals and 4,691 steering presses. One stalled update grouped the axles differently on each screen. Confirming on arrival fixed `axle-before.log`. The offline driver previously saw a 42 m jump after a push. `return-b` tested both seats, short interruptions, a reload and a reserved seat display on longer outages.
- `menu-diagnosis` caught a 219 ms audio hitch. Connecting the default device asynchronously when supported kept the Chrome touch test under 20 ms in `menu-next/on`. WebKit and Firefox still had one longer frame in `menu-engines`. The controller, audio, link and mirror tests in `drive-last` and all 131 tests, build and formatting in `unit21.log` passed.

- The next 32 cases at `0bee73e` passed. Reviewing `bench-i/phone/difficult.json` caught a 1.33 m sideways correction in a clear lane. `bursts-after` cut the largest lateral step from 1.21 / 1.22 m to 0.15 / 0.15 m in the recorded opening. `bursts-before/real` also lost the first of two knocks. Both returned in order at 30, 60 and 120 Hz. `unit22.log` passed all 134 tests, build and format.

## Repeat

Run `npm ci`, `npm test`, `npm run build`, `npm run format:check`. With `npm run dev`, run `DURATION=60 node tools/perf.mjs friend solo clean ordinary difficult asymmetric skipped` and `node tools/disconnect.mjs push`. Recreate a private trace after building with `NETWORK=ordinary node tools/trace.mjs quarter bridge photo`. Use `GP_URL=<preview> OUT=<private> npm run test:pair` for public UI checks. See [TESTS.md](TESTS.md).

Next repeat the 32 timing cases under `bench-j`. Build from a clean checkout. Verify the exact preview in signed-out browsers, record the race, then compare production and write the immutable URL and commit in the private review report.
