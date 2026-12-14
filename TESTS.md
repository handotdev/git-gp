# git.gp verification

Tested December 13–14, 2026 UTC on an Apple M4 Pro with Node 22.18. The browser drivers are automated. No physical phone or gamepad was available.

## Race and replay

- `npm test` passed 33 tests. The generator and driving agent completed 256 calendars, including empty, one active day, dense, weekends, extreme outliers and long breaks. Finishes ranged from 66.035 to 82.662 seconds with zero agent rail hits. Across these runs the generator made 236 local repairs. Minimum centerline clearance was 15.0 m. Peak grade was 9.2542%. A second sweep with `node tools/audit.mjs` covered 2,048 calendars, 9 to 29 turns and finishes from 66.476 to 86.400 seconds with no rail hits.
- The new grid has five lamps with a variable all-red hold and a 720 ms fade. Four screen sizes exercised the full sequence, Enter, R, pause, held inputs, first gear, reverse, onboard view, recovery and replay. A wall-clock test drove to the back of the grid and reversed again on the first turn. The saved result verified at 1:27.420. A pre-reverse replay preserved three seconds of stationary braking.
- A version 1 replay still runs on its original road in 1:08.091 and re-encodes byte for byte. The same input bytes produced identical complete car states at simulated 30, 60 and 144 Hz. Tests include idle launch, rail contact, repeated recovery, timing-beam interpolation, malformed inputs, import limits, replay length, checksum, size and result mismatches.
- On the demo course, Chrome gave 1:44.859 with 30 hits holding throttle and 1:14.749 with steering, braking and drift. Two-thumb emulation gave 1:14.907. Both controlled runs earned 23 boosts and stayed clear of the barriers.
- The verified computer replay finished in 1:15.322 in Chrome, Firefox, WebKit and mobile WebKit. Their test drivers put down identical 1:14.843 runs.
- Practice reproduced the original timer to the millisecond across every demo bend, both boundaries and the bridge. Six viewport tests checked retry, pause, recovery, rematch and preservation of the original replay URL, scores and local best.

## Friends and data

- Fresh desktop and emulated touch contexts exchanged both Home & Away legs, reloaded progress, advanced the receiver's clock 53 days, returned results and rematched. The aggregate was 2:28.771 against 2:28.756. The final lead change was at 5,157 m in Away turn 22, December 9.
- Live drivers shared one start signal per leg. Two browser sessions connected through the Node relay and exchanged both forward and reverse positions. Packet tests include sudden recovery and delayed full-speed slides. Disconnects before the start, while racing either leg, while waiting for a finish and between legs led to the asynchronous path.
- Live public GitHub profile lookups worked on dense, sparse and empty histories. A real UTC rollover advanced the start from December 13 to December 14, 2025. The 364 shared days of the sampled history matched. A separate authenticated GitHub CLI GraphQL check agreed with the public source on dense and empty cases. The application GraphQL transport, errors and credential handling use test fixtures. No personal token is deployed.
- Checked failed requests, missing accounts, denied storage, JSON and replay imports, cropping, phone controls, shared film links and repeated course changes. A clean directory with no dependencies or build output launched successfully using `npm start`. The compiled game passed the public smoke checks including a byte range, a live API request and a two-context lobby.

## Frame pacing and pictures

The earlier version 1 profile used full throttle-only races in GPU-enabled headless Chrome via Metal on the M4 Pro, with automatic quality and a 60 Hz display cadence. The figures are requestAnimationFrame intervals. Portrait is a touch emulation using the Mac GPU. Physical midrange phone frame rates remain unmeasured.

| Course and viewport | Render pixels | Race fps | p99 ms | Median draws |
| --- | --- | ---: | ---: | ---: |
| Demo 1440 × 900 | 1440 × 900 | 60 | 16.8 | 89 |
| Portrait 390 × 844 at 3× | 799 × 1728 | 60 | 16.8 | 45 |
| Offshore 1600 × 900 | 1600 × 900 | 60 | 16.8 | 68 |
| Harbour 1512 × 982 at 2× | 2244 × 1457 | 60 | 16.8 | 89 |
| Night 1440 × 900 | 1440 × 900 | 60 | 16.8 | 92 |
| Night 1512 × 982 at 2× | 2244 × 1457 | 60 | 16.8 | 92 |

Reviewed recorded frames from the [blockout](review/01-blockout/sheet.png), [glass and water](review/02-glass/sheet.png), [road pass](review/03-road/sheet.png) and final cuts. Reframed the opening dive, tightened the chase and bridge cameras, repaired the low-quality night road and separated the launch cue from the portrait calendar. Rebuilt the [car](review/Mare-07.png) from Python and matched the GLB bytes. Chrome, Playwright WebKit and Firefox exercised the race and replay. Layout checks spanned 34 sizes from 320 × 568 to 3440 × 1440.

Each short H.264 social edit decoded to 540 frames with AAC at 48 kHz. The matching wide, vertical and night movement traces were identical. Mean first-to-last RGB differences were under 0.1 of 255 on a reduced grid. The 1080p60 continuous replay includes the entire run from the grid to the finish. Audio checks used signal measurements including loudness and peak levels.

## Repeat

Run `npm test`, `npm run format:check` and `npm run build`. With `npm run dev` running, use `node tools/grid.mjs`, `node tools/duel.mjs`, `node tools/room.mjs real reverse`, `node tools/inputs.mjs`, `node tools/practice.mjs` and `DURATION=125 node tools/perf.mjs`. Chrome is required. Use `GP_URL=http://127.0.0.1:4267 npm run test:public` with **npm start** for the compiled app. [Capture instructions](docs/films.md) cover the films and audio.
