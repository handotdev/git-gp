# git.gp

**Race your commits.** Each active day becomes a tower. Empty days become water. Take a month off and you might come back to a suspension bridge.

[Play git.gp](https://git-gp.vercel.app) · [Watch the 18-second race](https://git-gp.vercel.app/?reel=1) · [Race the ghost](https://git-gp.vercel.app/?example=1)

![The vermilion git.gp car on the demo track](public/og.jpg)

## Start the game

Use Node.js 22.18+ with npm and a WebGL 2 browser. From this folder run

```sh
npm start
```

Open [localhost:4267](http://127.0.0.1:4267). The first start installs locked dependencies, builds the game and starts one HTTP and WebSocket server. Later starts can run offline. For development use `npm ci` and `npm run dev`.

You can drag the car to turn and tilt it, or tap for the next angle. With the car focused, arrow keys rotate and Home resets the view. Hover over a day to see its date and contributions. The racing line appears at the start of the race.

Choose **Race demo** for a 5.31 km sprint with 23 turns. A 40-day streak lights up the first sector. The 37-day break becomes a 445 m bridge. Watch for the right-left combination after the crossing. Or open the [demo ghost](http://127.0.0.1:4267/?example=1), [18-second film](http://127.0.0.1:4267/?reel=1), [night cut](http://127.0.0.1:4267/?reel=1&night=1) or [uncut replay](http://127.0.0.1:4267/?film=1).

## Drive

| Action | Keyboard |
| --- | --- |
| Accelerate, brake, steer | W S A D or arrows |
| Reverse | Release the throttle and hold ↓ or S through a stop |
| Drift | Hold either Shift key into a bend, release when the meter turns lime |
| Restart once racing, recover | R, C |
| Pause, year map, photo mode | Esc or P, M, F |
| Change camera, hold for rear view, switch light | V, B, N |

Hold the throttle during the five red lights. The wait varies each race. Restarting returns you to the grid for a fresh countdown. All five reds switch off at once as the clock starts. Both drivers in a live room get the same signal.

The mirror opens automatically in reverse. To look behind while racing, hold B, the left bumper on a gamepad, or the turn sign on the screen. On the starting grid you can back up 36 m to the hatched apron.

Look for 100 m and 50 m boards before the tighter turns. When the turn sign goes red, brake toward the speed shown. The car loses grip if you enter too fast. A graze scrubs speed while a hard angled impact rotates the car. Countersteer to leave the wall. Time trials set a bronze, silver and gold time for each calendar. On the demo aim for 1:30.000, 1:21.500 and 1:16.000.

On touchscreens the car accelerates automatically. Slide one thumb between the arrows while the other moves from Brake to Drift. On a standard gamepad steer with the left stick, use RT and LT for throttle and brake, and A to drift. Sound starts muted. Settings include reduced motion, auto-throttle and graphics quality.

Tap a day on the finish calendar to watch that section. **Race data** compares monthly splits. Pick a point on the plot to watch or practice 420 m against your previous line. Practice leaves the result intact. **Race poster** saves a PNG. **Make clip** cuts a personal 18-second film, with a share link and local video export on compatible browsers.

## Race a friend

Enter a GitHub name to race its **world record**. The first driver races alone. The server replays each new contender and shares the fastest anonymous ghost. The first record freezes the track, so the same race works tomorrow. If the year has changed, choose **Pause → Race latest year** for a fresh unranked drive.

Choose **Beat my time → Fastest lap link** to send a short URL that follows the current leader. The default **Beat my time** link includes the frozen year and recorded controls in the link fragment. A friend needs no account or saved data. Save a `.gp` file if the link is too long for a messenger. **Home & Away** scores both years by combined time. Race both legs, exchange a link, and send the result back. **Live room** starts both cars together when both drivers are ready. If it disconnects, continue with challenge links.

Course labels are unverified. Anyone with a link or replay file can read its calendars and inputs. Runs are checked by simulating the inputs again. The checksum catches copying mistakes. These are friendly races with no identity or competitive integrity guarantees.

## Course generation

Each week offers several possible streets. A dynamic program scores the smooth path through ten weeks at a time, accounting for the position of active days, corner radius, direction and the shores of open bays. It commits five weeks of the route before planning again. Local changes can reshape a sector while the other parts of the city stay familiar.

New courses use generator version 2. Version 1 links keep their original roads. Personal bests are separate by course version. The game also remembers how the pedals and tires worked when each replay was recorded, including races saved before reverse was available.

## Build and verify

```sh
npm test
npm run build
```

The game works with only public GitHub profile data by default. For the supported GraphQL source, use a dedicated public-only token on the server. [Setup and hosting](docs/hosting.md) covers credentials, JSON imports and live-room limits. See [test report](TESTS.md), [vehicle and capture tools](docs/films.md), [progress log](PROGRESS.md) and [third-party notices](public/credits.txt).
