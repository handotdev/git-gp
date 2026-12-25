# git.gp private racing

Use `git rev-parse HEAD` in `.work/git-gp-multiplayer` on `codex/git-gp-multiplayer`. Started at production `3d59932`. The original sound and UI changes remain in the other checkout. Stop at preview. Private captures, traces, deployment URLs and hashes live in the sibling `git-gp-multiplayer-review` folder. Keep these files local.

## Verified on December 25 UTC

- Baseline in `baseline`. Vercel production `dpl_GutWRorsZxEpzEpV3RoPYvjmVnuv`, git.gp, www.git.gp and git-gp.vercel.app. Recorded the old home, an 87.685 s solo lap, Home & Away, controls, mirror and 60 Hz timings.
- First hosted proof `71badde` survived a 308 s wait but its stopped Sandbox could not wake. First complete playable `6854e88` shared at 09:06 uses a short-lived code snapshot. Subsequent preview owners use overlapping 40-minute windows without snapshots. Cold room and late join across a rollover passed in `boundary` and `cold-sharded`.
- Last hosted QA `42de608` ran two rooms on one owner. Four demo races over 333 s and a delayed WebKit guest after a suspended phone host. See `third-long` and `third-vacant`. An earlier WebKit start missed the target. Warming the grid and confirming both rendered it kept the four measured lamp cuts within 5 ms.
- Kept both wheels and wings honest using the mesh footprint. Repeated rear impact, bridge squeeze, brush and near miss. Corrected a parked rail escape, quiet knock, duplicate hit risk, swallowed steering tap, false grid on reconnect and interrupted start. `drills/lap1` reproduced all six hits and a 6 ms finish. `thread-d` cleared by 7 cm without a touch.
- `engine-e` passed 18.84 million paired ticks, 3.62 million close samples and 1,024 reverse cases. `endurance5` ran 24 rooms for 1,824 s with 384 matched results and no remaining sockets. `qa-e`, `check-bank` and `solo-e` passed after retrying Chrome with local access and correcting the dated empty-profile fixture.
- `8a64b96` keeps the camera below the start beam. Clipping fell from 264 to 0 of 1,536 views across eight layouts. `boom-f` also checks both cars on two actual race tapes.
- `bench-f` measured keyboard, touch, 30 and 120 Hz, braking and brushing. A delay spike in the ordinary braking test correctly triggered a connection warning. Keep that failed capture separate from the isolated rerun.
- `4ba251f` reduced backward corrections after a missed brake. Warming both driving views before launch reduced the 30 Hz frame hitch from 100 ms to 33.5 ms on both cars. `warm-a`, `warm-b` and `warm-c` preserve the alternatives. The full 120 Hz repeat in `late-tests` passed after distinguishing an open lane on a repeated tick from a wheel battle in `bench-g`.
- After an actual hit, a held input can reach the owner earlier. Confirmations arriving 250 to 600 ms late use a quieter sound without delayed sparks or shake. `late-tests` verified it with a real stalled connection at 30, 60 and 120 Hz, then restored a moving guest after a refresh and checked the outcome when the guest left.

- The old clock mistook a phone's blocked graphics setup for a slow link. Restart its measurement with three new echoes. `load-clock-b` and `cpu-b` cleared startup warnings on ordinary links, still flagged stalls and gave 15.9 ms p95 steering vs 15.6 solo at 6x Chrome main-thread slowdown. `TOUCH.md` covers all six test cases.

- Measured the lamp cut on separate local browser engines in `resync`. Chrome and Firefox were 1.9 ms apart. Chrome touch and WebKit were 0.2 ms apart. The delayed-grid, same-tab invite, two outages with refresh and controller checks passed on the new clock. `885fbbc` is the last pushed head before this tuning pass. Run `git rev-parse HEAD` for the exact current revision.

## Repeat

Run `npm ci`, `npm test`, `npm run build` and `npm run format:check`. With `npm run dev`, use `DURATION=60 node tools/perf.mjs friend solo clean ordinary difficult asymmetric skipped`. For a private demo trace after building use `NETWORK=ordinary node tools/trace.mjs quarter bridge photo`. Repeat the exact hosted UI checks with `GP_URL=<preview> OUT=<private> npm run test:pair`. More cases are in [TESTS.md](TESTS.md).

Next complete the 32-case browser comparison under `bench-h`. Then verify the exact branch head from a clean checkout on an isolated preview, record the public UI and compare production. Record the immutable URL and commit in the private review report without changing the deployed tree.
