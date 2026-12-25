# git.gp

**Race your commits.** Each active day becomes a tower. Empty days become water. Take a month off and you might come back to a suspension bridge.

[Play git.gp](https://git-gp.vercel.app) · [Watch the 18-second race](https://git-gp.vercel.app/?reel=1) · [Race the ghost](https://git-gp.vercel.app/?example=1)

![git.gp — Your commits build the track.](public/og.jpg)

## Start the game

Use Node.js 22.18+ with npm and a WebGL 2 browser. From this folder run

```sh
npm start
```

Open [localhost:4267](http://127.0.0.1:4267). The first start installs locked dependencies, builds the game and starts one HTTP and WebSocket server. Later starts can run offline. For development use `npm ci` and `npm run dev`.

Enter a GitHub username or paste a profile or repository link, then choose **Race**. You can also open a track directly at `/username`. Your contribution calendar appears as the racing line starts to draw. The menu in the top right opens **Home & Away**, **How to drive** and **Settings**.

Choose **Race demo track** for a 5.31 km sprint with 23 turns. A 40-day streak lights up the first sector. The 37-day break becomes a 445 m bridge. Watch for the right-left combination after the crossing. Or open the [demo ghost](http://127.0.0.1:4267/?example=1), [18-second film](http://127.0.0.1:4267/?reel=1), [night cut](http://127.0.0.1:4267/?reel=1&night=1) or [uncut replay](http://127.0.0.1:4267/?film=1).

## Play with friend

1. Select **Play with friend** and race a GitHub profile or **Race demo track**.
2. Use **Copy link** and send it privately. Your friend opens it and taps **Join race**. You drive the red car. Your friend drives the blue one.
3. When both drivers are ready, choose **Start race**. You can hold the throttle through all five lights. Touch drivers accelerate automatically.

You share one road. Brake late and you can push the car ahead wide. Press the speaker in the lobby to hear contact. Press **H** or choose **Hide HUD** in the race menu for a clear view. The race menu leaves the clock running. Reload the same tab to recover a lost connection within 15 seconds. After the finish, choose **Rematch** on both screens to swap lanes and race again on the same track.

This mode is unranked. There are no ghosts, solo bests, saved replays or record claims in a private race. Opening a profile directly still starts **Single player**. For the separate two-track challenge use **Home & Away**.

## Drive

| Action | Keyboard |
| --- | --- |
| Accelerate, brake, steer | W S A D or arrows |
| Reverse | Release the throttle and hold ↓ or S through a stop |
| Drift | Hold either Shift key as you steer into a bend. Release on lime for a boost |
| Restart once racing | R |
| Pause, year map, photo mode | Esc or P, M, F |
| Change camera, hold for rear view, switch light | V, B, N |

Hold the throttle during the five red lights. The wait varies each race. Restarting returns you to the grid for a fresh countdown. All five reds switch off at once as the clock starts. Both drivers in a live room get the same signal.

The mirror opens automatically in reverse. To look behind while racing, hold B, the left bumper on a gamepad, or the turn sign on the screen. On the starting grid you can back up 36 m to the hatched apron. To return to a checkpoint, choose **Pause → Race tools → Recover car**.

When a recorded lap is available, its ghost appears by default. Toggle **Show ghost car** in the pause menu to hide it and keep the timing comparison. This browser remembers your choice.

Look for 100 m and 50 m boards before the tighter turns. When the turn sign goes red, brake toward the speed shown. The car loses grip if you enter too fast. A graze scrubs speed while a hard angled impact rotates the car. Countersteer to leave the wall. Time trials set a bronze, silver and gold time for each calendar. On the demo aim for 1:30.000, 1:21.500 and 1:16.000.

You can start a drift just before a bend. The white meter fills as you steer through the corner and turns lime when the boost is ready. Release Drift while it's lime, up to 0.3 seconds after the slide ends. Each continuous bend earns one boost. Keep the throttle down to carry it onto the straight. Hitting a wall cancels both the charge and an active boost.

On touchscreens the car accelerates automatically. Slide one thumb between the arrows while the other moves from Brake to Drift. On a standard gamepad steer with the left stick, use RT and LT for throttle and brake, and A to drift. Sound starts muted. Settings include reduced motion, auto-throttle and graphics quality.

Tap a day on the finish calendar to watch that section. **Race data** compares monthly splits. Pick a point on the plot to watch or practice 420 m against your previous line. Practice leaves the result intact. Choose **Share** to download a PNG or share the poster through a compatible app. **Post on X** opens the composer directly with your caption and track link. Paste the copied poster into your post. If clipboard access is blocked, attach the downloaded PNG. **Make clip** cuts a personal 18-second film, with a share link and local video export on compatible browsers.

## Solo records and challenges

Each GitHub username gets a fresh track and an open record at **midnight UTC**. The route uses the last 365 completed days of activity. Each new date changes how the road winds around the blocks, even on a quiet week.

You race alone until someone claims **Today's record**. A first or faster lap earns the **New record** badge. Choose **Claim record** and sign in with GitHub to publish your username, time and verified ghost. Everyone races the same course for the rest of that UTC day. A faster claim replaces the ghost. A tie keeps the first winner.

Choose **Not now** to keep the run local. You can still choose **Publish record** from the results menu before midnight UTC. If the day ends while you drive or sign in, you keep the lap locally. **Race again** loads the new track. [OAuth setup](docs/hosting.md#world-records) is required to publish from a self-hosted installation.

- **Share → Share link** copies the short track URL for a solo GitHub race. Friends follow the current record there. For Home & Away, imports and the demo, the same button copies a self-contained challenge. Use **Save replay** to keep the exact recording.
- **Home & Away** scores both years by combined time. Exchange links after each player completes both legs. **Live room** starts both cars together and switches to challenge links on disconnect.

The calendar owner and the record holder can be different people. Anyone with a challenge link or replay file can read its calendars and inputs. GitHub verifies the account publishing a record. The server replays the inputs to check the finish time. Automated inputs are possible.

## Course generation

Each week offers several possible streets. A dynamic program scores the smooth path through ten weeks at a time, accounting for the position of active days, corner radius, direction and the shores of open bays. It commits five weeks of the route before planning again. Local changes can reshape a sector while the other parts of the city stay familiar.

New courses use generator version 2. Version 1 links keep their original roads. Personal bests are separate by course version. The game also remembers how the pedals and tires worked when each replay was recorded, including races saved before reverse was available.

## Build and verify

```sh
npm test
npm run build
```

The game works with only public GitHub profile data by default. For the supported GraphQL source, use a dedicated public-only token on the server. [Setup and hosting](docs/hosting.md) covers credentials, JSON imports and live-room limits. See [test report](TESTS.md), [vehicle and capture tools](docs/films.md), [progress log](PROGRESS.md) and [third-party notices](public/credits.txt).
