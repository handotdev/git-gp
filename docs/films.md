# The car and the films

Mare 07 is the original open-wheel car in [the Blender scene](../art/Mare-07.blend). The game uses [its GLB](../public/mare.glb), with a shell, two front steering assemblies, rolling slicks, a three-element wing, a driver and a separate rear light. Open the scene to see the studio camera and lights. Rebuild it and its GLB from [the Python model](../art/car.py) with Blender 5 or its matching Python distribution.

```sh
blender --background --python art/car.py
```

Set `RENDER=1` to write the Cycles studio still to `review/Mare-07.png`. The script replaces the generated assets in this project. It uses an empty Blender scene.

## Rebuild the cover

The homepage pairs a Cycles first frame with a WebGL turntable. Both use the same chassis, lens, lighting positions and contact plane. [The bake](../art/studio.py) traces rays around each exported vertex to get soft ambient shadowing. [The browser rig](../src/showroom.ts) evaluates the reflections from six studio lights and two accent strips in real time. It renders on demand and releases its graphics context on entering the race. Rebuild both the still and lighting data after changes to the GLB.

```sh
blender --background --python art/studio.py
SHADOW=1 WIDTH=1024 SAMPLES=32 blender --background --python art/cover.py
WIDTH=1960 SAMPLES=52 VIEWS=9 blender --background --python art/cover.py
ffmpeg -y -i .work/covers/9.png -c:v libwebp -quality 93 -compression_level 6 public/mare.webp
ffmpeg -y -i .work/covers/shadow.png -vf alphaextract -c:v libwebp -quality 91 -compression_level 5 public/contact.webp
node tools/brand.mjs
```

The last command uses Chrome to regenerate SVG, ICO and Apple touch icons from the same paths as the wordmark. The Latin subsets of Rethink Sans, Instrument Sans, Anton and IBM Plex Mono are served locally. Run `node tools/notices.mjs` after font or dependency changes.

## Shoot the seven-millisecond finish

With `npm run dev` on port 4267, use another terminal in this folder. The tools need GPU-enabled Chrome and FFmpeg with libx264. Set `CHROME_PATH` and `FFMPEG` for nonstandard executable locations. The browser scripts use a fresh Playwright context. The example .gp files and the smaller [inline film](../public/sundaze.mp4) are included. Full-size renders stay in the ignored `media/` directory.

```sh
node tools/challenge.mjs
MOVIE=.work/score-final CUT=cut TO=18 node tools/audio.mjs
MOVIE=.work/proof CUT=run node tools/audio.mjs
MOVIE=.work/final-wide CUT=cut RAW=1 FPS=60 W=1920 H=1080 CRF=17 node tools/record.mjs
MOVIE=.work/final-tall CUT=cut RAW=1 FPS=60 W=1080 H=1920 CRF=17 node tools/record.mjs
GP_URL='http://127.0.0.1:4267/?night=1' MOVIE=.work/final-night CUT=cut RAW=1 FPS=60 W=1920 H=1080 CRF=17 node tools/record.mjs
MOVIE=.work/final-run CUT=run RAW=1 FPS=60 W=1920 H=1080 CRF=17 node tools/record.mjs
MOVIE=.work/real-final node tools/realtime.mjs
MOVIE=.work/reverse-final node tools/realtime.mjs reverse
node tools/masters.mjs
node tools/check-media.mjs
node tools/impact.mjs
```

The optional wall comparison shows both physics revisions at quarter speed, with one 120 Hz tick per video frame. Each side gets exactly the same throttle, steering and drift inputs.

The deterministic replay advances in 120 Hz physics steps. Camera cuts sample complete input traces. The red car crosses the beam in 1:15.322, 7 ms ahead of the blue ghost. The last lead change is 34.37 m from the timing beam.

The real-time tests use keyboard events at about 20 Hz, a normal running clock and a canvas recorder. Their exact times vary. The start clip shows the live grid signal and two reverse maneuvers. The keyboard run uses the mirror on the bridge. The uncut replay fixes one start at 10.2 seconds so that video frames and audio cues share the same timeline. The mastering script checks every frame against the original simulation ticks. The 18-second edits compress the opening and sample the same race at its highlights. All music and effects come from the game's Web Audio synthesizer.

The landscape and portrait social copies are 18 s, 30 fps H.264 High with stereo AAC. Landscape is 1920 × 1080. Vertical is composed at 1080 × 1920 and encoded at 1008 × 1792 to fit [X web uploads](https://help.x.com/en/using-x/x-videos). Both have a 60 fps master. Use `tools/watch.py FILE.mp4 0.75 260 4` with Python, Pillow and imageio-ffmpeg to make a frame sheet.

## Your own footage

Finish any race and choose **Make clip**. The game finds a launch, a hard turn or lit streak, a pass, the bridge and the finish. Choose the aspect ratio and export with or without sound. Video encoding depends on the available WebCodecs encoders. A film link replays the same inputs and edit in a fresh browser.

For a demonstration on imported data, `node tools/twin.mjs path/to/year.json` tries 80 pairs of line and launch settings and selects two close completed runs. `node tools/showcase.mjs` saves the poster, clip and challenge from the browser. These drivers are labeled as demos.
