# git.gp verification

Tested December 13–14, 2026 UTC on an Apple M4 Pro, Node 22.18. The production build, formatting check and 72 automated tests passed. Browser driving was automated. Phone screens, touch and a standard gamepad were emulated.

## First visit

- Checked the home and results credits in 34 layouts and measured clearance under 24 record prompts. Keyboard activation opened the X profile in a separate tab and left the game in place. The X composer and native share tests received the same multiline invitation with a single link. X navigation was intercepted locally.

- Opened the compiled [desktop](review/04-city/cover.jpg) and [phone](review/04-city/cover-mobile.png) pages in Chrome, WebKit and Firefox. On a fresh Chrome visit the page requested HTML, the small entry script, CSS, one font and an icon. It fetched no 3D engine, car, calendar or record.
- In five Chrome layouts the menu, driving guide, friend setup and settings worked without WebGL. The first race created one context. Returning home stopped the frame loop. A second race reused the context.
- Tested keyboard navigation, touch targets, a reduced viewport for the on-screen keyboard, handles pasted with an @ and invalid names. When a slow first lookup completed, it left a newer username or demo in place.

- Tested profile, repository and organization URLs, long links, existing usernames, mixed case, query strings, fragments and invalid hosts. The solo form and both Home & Away fields extract the owner. The compiled game opened a direct night race with the same profile.
- Inspected the [countdown keys](review/04-city/keys.jpg), [pause panel](review/04-city/pause.jpg), [results](review/04-city/results.jpg) and [share sheet](review/04-city/share.jpg). Confirmed that selecting a day on the finish calendar opens the replay. Stressed the layout with two distinct 39-character names.
- The browser downloaded five posters from recorded runs. Checked the PNG dimensions, replay controls and times. A simulated share picker and clipboard received the PNG. With clipboard access denied, the X flow downloaded the identical file and prompted the driver to attach it. The test opened the composer directly in a new tab while the clipboard write was still pending. It intercepted both requests before they reached X.
- On Vercel the share sheet had exactly one **Share link** button, second after **Post on X**, with and without native file sharing. When text copying failed, the same action selected the whole URL for manual copying. No second link action appeared.

## Driving and timing

| 5.31 km demo | Finish | Rail hits | Boosts |
| --- | ---: | ---: | ---: |
| Accelerator held, no steering | 1:45.864 | 16 | 0 |
| Keyboard, fixed input schedule | 1:14.733 | 0 | 23 |
| Two thumbs, auto-throttle | 1:15.113 | 0 | 23 |
| Keyboard, real-time capture | 1:14.709 | 0 | 23 |
| Keyboard, two reversals in real time | 1:27.515 | 0 | 22 |

- Retested **Race demo track** from a fresh page. The recorder now starts after the first race render. The game ran for 6,099 animation frames, including 482 with the mirror. The resulting 3,050-frame video and saved inputs showed a 1:27.620 run with two reversals, 22 boosts and no collisions.
- Chrome, Firefox, WebKit and mobile WebKit reproduced the 1:15.322 computer run and a 1:14.843 test drive. Identical inputs gave identical car states at simulated 30, 60 and 144 Hz. Legacy recordings from before reverse and before the change to stationary grip both verified.
- Five viewports exercised the [variable start and instant lights out](review/04-city/grid.png). Enter and R left the countdown intact. Holding ↓ reached the back of the grid at −36 m. Tests drove forward to 203.4 m, backed up to 187.5 m and finished with a verified 1:29.271. The live [chase mirror](review/04-city/reverse.jpg) and [onboard view](review/04-city/onboard.jpg) showed the road behind the car.
- A second reverse test drove 1,024 courses, backed up 84.6 km in total and checked 2,022,133 packets. Eight-second stops stayed still on banked roads. It compared 1,006,488 gaps against exact replay positions and checked 256 checkpoint recoveries. The HUD stays neutral when both cars are on or behind the line. Official sectors keep the first crossing.
- Tapping and holding C in a turn matched the steering-only reference. C also left practice running. Both S and ↓ held each side of the grid through a stop and reverse. Angled stops retained their heading. A v4 recording still reached the beam at 1:22.671, and a v5 challenger updated the same record key.
- Practice preserved the recorded time at both course boundaries, the bridge and every demo corner. Six screen sizes covered retry, recovery, rematch and return to the original results.

- Left and right Shift produced identical 8,968-tick runs. Space produced no drift. A full-speed tap starts at one seventh of the old steering impulse, reaching the same full input after seven ticks. Keyboard, touch and gamepad restarts waited on a fresh five-light countdown. At 62 m/s and 0.5 m/s lateral speed a glance retained 61.59 m/s. A 32 m/s lateral impact retained 27.18 m/s. The chassis moved less than one degree on the contact tick. At a sharper angle the same drift input changed heading by 32.10° on contact under v3 and 0.20° under v4. The old 1:44.859 rail replay still verified.

## World records

- A fresh username had no ghost switch. With a record, **Show ghost car** started on and remembered a touch change after reload. Hiding the ghost cleared the car from the chase camera, mirror, map and photo mode. The reference time, driver and lap state stayed intact.

- The **New record** badge appeared on a first lap and an improvement, including after each successful claim. Reopening the winning lap, matching it and finishing behind it all left the badge off. Verified the spacing between the track username and the calendar across 24 Chrome layouts, eight WebKit layouts and eight Firefox layouts. Checked 320 × 480 specifically for badge overflow. Exported the same saved race in each browser and inspected the username above the grid.
- Chrome sessions against a disposable server verified a first lap of 1:18.099, a one-second improvement, a 175 ms gap and a tie. A same-day calendar edit kept the winning route intact. At simulated midnight the same profile opened a new track with no ghost or switch. A slower 1:20.954 became the next day's first record and appeared for a new visitor. A finish from the prior day could still be viewed but could no longer claim a record.
- Checked leap day, skewed device clocks, split calendar and record lookups, late OAuth returns, concurrent writes, and migration of valid same-day records. `node tools/audit.mjs 2048 1 --daily` checked 2,048 daily tracks. All passed geometry checks. The test driver finished in 1:07.132 to 1:26.388 with no wall hits after correcting the second braking marker on double-apex bends.
- Concurrent submissions, equal times, invalid controls, wrong calendars, tampered times, marked demo runs and prior handling versions were checked. The server verifies reproducible inputs. Automated controls are possible.
- The local record offer used a simulated GitHub OAuth provider with a real state check, PKCE challenge, one-use code and server-side profile lookup. Declining and cancelling produced zero writes. Three verified drivers set records across two days. Tests reject fake identities, invalid state, expired or reused responses, wrong origins, extra scopes and a missing client secret.

- Production rejected a time changed by one millisecond. A private, isolated Blob test found a weak ETag on compressed reads. After normalizing it to the quoted object version, the fastest of four simultaneous and sequential drives survived. A stale overwrite failed. The temporary key was removed.

## Generation and friends

- The main suite drove 256 calendars, including empty, single-day, dense, weekend, outlier and long-gap years. The generator made 236 repairs. Minimum centerline clearance was 15 m and peak grade was 9.25%. A separate 2,048-course sweep produced 9–29 turns and finishes from 1:06.476 to 1:26.400, with a median of 1:15.699. Neither sweep recorded a rail hit.
- Two independent browsers exchanged Home & Away links, reloaded, advanced one clock by 53 days, returned the combined result and rematched. Scores were 2:28.771 and 2:28.756. The last lead change was at 5,157 m in Away turn 22 on December 9.
- Live drivers shared a start signal, exchanged reverse positions and agreed on both finishes. The hosted two-leg test ran through Vercel using real clocks. Both browsers reported 3:32.402 and 3:28.810. Disconnects before launch, during both legs, while waiting and between legs led to the asynchronous path. [Live room limits](docs/hosting.md#deploy) still apply.
- Public GitHub lookups covered dense, sparse and empty histories. During a UTC rollover the range advanced one day. The overlapping 364 days matched. A separate GitHub CLI GraphQL check agreed on dense and empty cases. The application GraphQL transport and errors used fixtures. Production uses public profiles without a token.
- A clean source archive launched with `npm start`. A local championship using a live GitHub profile accepted a full keyboard race and returned the faster ghost to a separate mobile session. Checks cover image and replay assets, video seeking, imports and size limits, failed lookups, unavailable storage, missing WebGL and 36 course changes. Geometry, texture and shader counts stayed flat across those changes.

## Rendering

GPU-enabled headless Chrome used Metal, automatic quality and a 60 Hz cadence. These measurements precede the final collision revision and cover full throttle-only races. Portrait uses the Mac GPU. Physical midrange phone performance remains unmeasured.

| Course and viewport | Render pixels | Race fps | p99 ms | Median draws |
| --- | --- | ---: | ---: | ---: |
| Demo 1440 × 900 | 1440 × 900 | 60 | 16.8 | 85 |
| Demo, touch 390 × 844 at 3× | 799 × 1728 | 60 | 16.8 | 43 |
| Offshore 1600 × 900 | 1600 × 900 | 60 | 16.8 | 62 |
| Harbour 1512 × 982 at 2× | 2244 × 1457 | 60 | 16.8 | 85 |
| Night 1440 × 900 | 1440 × 900 | 60 | 16.8 | 90 |
| Night 1512 × 982 at 2× | 2244 × 1457 | 60 | 16.8 | 90 |
| Ghost and mirror 1440 × 900 | 1440 × 900 | 60 | 16.8 | 128 |
| Ghost and mirror, touch 390 × 844 at 3× | 799 × 1728 | 60 | 16.8 | 81 |

[Frame timings](review/04-city/frames.json) include the reveal, lights and race. 0 of 55,508 measured intervals exceeded 34 ms.

Compared recorded [blockout](review/01-blockout/sheet.png), [glass and water](review/02-glass/sheet.png) and [road](review/03-road/sheet.png) passes with the [final landscape](review/04-city/film.png) and [portrait](review/04-city/portrait.png) cuts. Reframed the dive and bridge, repaired the low-quality night road, separated portrait controls from the map and warmed shaders before the city rises. Rebuilt the [car](review/Mare-07.png) in Blender and matched its exported GLB. The [cover](review/04-city/cover.jpg) and race layouts were checked from 320 × 568 to 3440 × 1440 across 34 sizes.

Each 18-second social cut decoded to 540 H.264 frames with stereo AAC at 48 kHz and −15.7 LUFS. Landscape, portrait and night shared the same input trace. Mean RGB differences across the loop were under 0.1 of 255 on a reduced grid. All 5,340 frames of the continuous 1080p60 replay matched their physics ticks.

## Repeat

Run `npm run format:check`, `npm run build`, `npm test`, `node tools/audit.mjs` and `node tools/reverse.mjs 1024`. With `npm run dev` and Chrome, run `node tools/results.mjs`, `node tools/world.mjs`, `node tools/grid.mjs`, `node tools/mirror.mjs`, `node tools/inputs.mjs`, `node tools/duel.mjs`, `node tools/room.mjs real reverse` and `DURATION=125 node tools/perf.mjs`. For the compiled game use `npm start`, then `node tools/cover.mjs` and `node tools/public.mjs assets challenge profile full reverse`. See [capture instructions](docs/films.md).

## Private two-car racing

Run `npm ci`, `npm test`, `npm run build` and `npm run format:check`. The following checks require Chrome. Set `GP_URL=http://127.0.0.1:4267` for a local server or use a trusted review URL for the public pair command. Use separate private `OUT` directories outside the deployment. Keep recordings and input tapes private.

- Public UI on real clocks with `npm run test:pair` or `GP_PROFILE=<profile> node tools/pair.mjs phone separate`. These copy the real invite between clean browser sessions. Use `node tools/pair.mjs long quarter bridge separate pixels` for four demo rematches with independent steering, overtaking and a rendered lights check. The final rematch must begin more than five minutes after the first grid. Each report includes the existing heartbeat timings observed by the browser driver. Use `node tools/pair.mjs host-phone delay suspend webkit` to open the link after five minutes with a suspended host. Use `node tools/pair.mjs phone webkit lobby` for a quick WebKit phone layout check. Both WebKit cases require the matching Playwright browser. The guest checks the size and position of Join race. The local `node tools/room.mjs friend` test also checks every host control in portrait and landscape. Use `node tools/pair.mjs separate dropout` to reload the moving guest, close the tab and check the remaining driver's outcome after the grace period.
- Locally after building, run `NETWORK=ordinary node tools/trace.mjs quarter bridge` and `node tools/trace.mjs replay` with the same `OUT`. This records the demo authority's applied input tape and compares both cars against a collision-free run. Add `road` to hide the HUD through the bridge. Add `photo` to let a leader lift before the last two bends and race the final 420 m at full pace. Try `thread` and `brush` separately. Chrome delivers real events, so a given gap can vary. Use `TRACE=<private-tape.json> node tools/camera.mjs verify` for close camera checks.
- With the local dev server, run `node tools/room.mjs friend`, `node tools/room.mjs links`, `node tools/room.mjs hidden`, `node tools/disconnect.mjs friend`, `node tools/disconnect.mjs push`, `node tools/disconnect.mjs finish`, `node tools/inputs.mjs friend` and `node tools/mirror.mjs friend`. These include instrumented checks unavailable on deployed pages. The push test cuts the leading driver's connection with the following car still on the throttle. It checks the disconnected screen, the other driver's uninterrupted travel and the seat and position after reconnecting. The inputs test monitors the game's own Web Audio mix before and after mute.
- Run `DURATION=55 node tools/perf.mjs friend solo clean ordinary difficult asymmetric skipped` on the same dev server. `PHONE=1` emulates a touch viewport. With that flag, `CPU=4` additionally slows only the touch page’s main thread in Chrome. It still uses the desktop GPU. `NIGHT=1` selects the night theme. `HZ=30` or `HZ=120` changes render scheduling. `VIEW_TAPE=1` checks both clients' predicted states against offline playback of their own packet and draw order. The latency measure ends with the first draw showing the steering input. It excludes display scanout. Scheduled stalls preserve ordered delivery. The skipped case omits selected snapshots deliberately. `LINE=quarter VIEW_TAPE=1 DURATION=20 node tools/perf.mjs friend late` stalls the first impact message by 250 ms. It checks the Web Audio attack on red and silence on blue. Use `LINE=double` in the same command to steer apart and back together during that stall. Both distinct hits should play on red, in order.
- Without a browser, run `node tools/contact.mjs 2048`, `node tools/impact-sweep.mjs 400000` and `DURATION=1800 ROOMS=24 node tools/endurance.mjs` for seeded races, difficult contacts and a real-time local socket soak.
