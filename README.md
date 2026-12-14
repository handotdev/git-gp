# git.gp

**Race your GitHub year.** Each active day becomes a tower. Empty days become water. Take a month off and you might come back to a suspension bridge.

![The original vermilion Mare 07 on the Sundaze circuit](public/og.jpg)

## Start the game

Use Node.js 22.18+ with npm and a WebGL 2 browser. From this folder run

```sh
npm start
```

Open [localhost:4267](http://127.0.0.1:4267). The first start installs locked dependencies, builds the game and starts one HTTP and WebSocket server. Later starts can run offline. For development use `npm ci` and `npm run dev`.

You can drag the car to turn and tilt it, or tap for the next angle. With the car focused, arrow keys rotate and Home resets the view. The little red car on the calendar traces the actual demo course. Hover a date to read it. Reduced motion hides the moving preview.

Try **Race the demo** for the 4.85 km Sundaze sprint. A 40-day streak lights up the first sector. The 37-day break becomes a 400 m bridge. Or open the [demo ghost](http://127.0.0.1:4267/?example=1), [18-second film](http://127.0.0.1:4267/?reel=1), [night cut](http://127.0.0.1:4267/?reel=1&night=1) or [uncut replay](http://127.0.0.1:4267/?film=1).

## Drive

| Action | Keyboard |
| --- | --- |
| Accelerate, brake, steer | W S A D or arrows |
| Drift | Hold Space into a bend, release when the meter turns lime |
| Skip countdown, restart, recover | Enter, R, C |
| Pause, year map, photo mode | Esc or P, M, F |
| Change camera, switch light | V, N |

On touchscreens the car accelerates automatically. On a standard gamepad steer with the left stick, use RT and LT for throttle and brake, and A to drift. Sound starts muted. Settings include reduced motion, auto-throttle and graphics quality.

Tap a day on the finish calendar to watch that section. **Race data** compares monthly splits. Pick a point on the plot to watch or practice 420 m against your previous line. Practice leaves the result intact. **Race poster** saves a PNG. **Make clip** cuts a personal 18-second film, with a share link and local video export on compatible browsers.

## Race a friend

**Beat my time** includes the frozen year and recorded controls in the link fragment. A friend needs no account or saved data. Save a `.gp` file if the link is too long for a messenger. **Home & Away** scores both years by combined time. Race both legs, exchange a link, and send the result back. **Live room** starts both cars together when both drivers are ready. If it disconnects, continue with challenge links.

Course labels are unverified. Anyone with a link or replay file can read its calendars and inputs. Runs are checked by simulating the inputs again. The checksum catches copying mistakes. These are friendly races with no identity or competitive integrity guarantees.

## Build and verify

```sh
npm test
npm run build
```

The game works with only public GitHub profile data by default. For the supported GraphQL source, use a dedicated public-only token on the server. [Setup and hosting](docs/hosting.md) covers credentials, JSON imports and live-room limits. See [test report](TESTS.md), [vehicle and capture tools](docs/films.md), [progress log](PROGRESS.md) and [third-party notices](public/credits.txt).
