import { circuitName } from './labels.ts'
import { pace } from './pace.ts'
import { svgMark } from './identity.ts'
import { featuredRace } from './feature.ts'
import { gap, time, type Car } from './drive.ts'
import { meter } from './hud.ts'
import type { Course } from './course.ts'
import { totals, battle, type Cup } from './replay.ts'
export const paths = {
  speed: 'M3 4v16h18M6 14l4-6 4 5 6-8',
  film: 'M3 5h18v14H3zM3 9h18M8 5l2 4m4-4 2 4M10 12l4 2-4 2z',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  pin: 'M4 12a8 8 0 1 1 16 0 8 8 0 0 1-16 0ZM12 1v4m0 14v4M1 12h4m14 0h4',
  arrow: 'M3 12h17M14 5l7 7-7 7',
  back: 'M20 12H3m7 7-7-7 7-7',
  down: 'M12 3v13m-6-6 6 6 6-6M4 17v4h16v-4',
  up: 'M12 16V3m-6 6 6-6 6 6M4 17v4h16v-4',
  play: 'M6 3l14 9-14 9z',
  repeat: 'M4 4v6h6M4 10a8 8 0 1 1 1 7',
  close: 'M5 5l14 14M5 19 19 5',
  trophy: 'M6 4h12v5a6 6 0 0 1-12 0zM12 15v5m-4 1h8M6 6H2v1a5 5 0 0 0 5 5m11-6h4v1a5 5 0 0 1-5 5',
  two: 'M8 11a4 4 0 1 0 0-8 4 4 0 1 0 0 8ZM1.5 20v-2c0-5 13-5 13 0v2m1-16a3.5 3.5 0 1 1 0 7m2 4c3 0 5 1.5 5 4v1',
  pause: 'M7 4h3v16H7zM15 4h3v16h-3z',
  settings: 'M3 6h9m4 0h5M3 12h3m4 0h11M3 18h11m4 0h3M12 4v4m-6 2v4m8 2v4',
  moon: 'M20.9 14.27A9.3 9.3 0 0 1 9.74 3.1 9.3 9.3 0 1 0 20.9 14.27ZM17 3v5m-2.5-2.5h5',
  mute: 'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m-6 0 6-6',
  sound: 'M3 9h4l5-5v16l-5-5H3zM16 8c2 2 2 6 0 8m3-11c4 4 4 10 0 14',
  copy: 'M8 8h12v13H8zM4 16V3h12',
  swap: 'M3 8h17m-5-5 5 5-5 5m6 3H4m5-5-5 5 5 5',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3h.01',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
}
export type Icon = keyof typeof paths
export const icon = (name: Icon) =>
  `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" stroke="currentColor" fill="${['play', 'pause'].includes(name) ? 'currentColor' : 'none'}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="${paths[name]}"/></svg>`
export const button = (action: string, label: string, i?: Icon, cls = 'link', after = false) =>
  `<button type="button" class="${cls}" data-do="${action}" aria-label="${label}" title="${label}">${i && !after ? icon(i) : ''}${cls.includes('only') ? '' : label}${i && after ? icon(i) : ''}</button>`
export const btn = (a: string, title: string, i: Icon = 'arrow') => button(a, title, i, 'btn', true)
export const close = button('close', 'Close', 'close', 'only')
export const word = '<div class="word" role="img" aria-label="git.gp">' + svgMark() + '</div>'
export function head(sound: boolean, home = false, timing = false) {
  return `<header>${home ? word : button('home', 'Garage', 'back')}
    <div class="actions">
      ${home ? button('cup', 'Home & Away', 'two', 'duo') : ''}
      ${timing ? button('timing', 'Race data', 'speed', 'duo') : ''}
      <button class="only" type="button" data-do="night" aria-pressed="false" aria-label="Night race" title="Night race (N)">${icon('moon')}</button>
      ${button('sound', sound ? 'Mute' : 'Enable sound', sound ? 'sound' : 'mute', 'only')}
      ${button('options', 'Settings', 'settings', 'only')}
    </div></header>`
}
export function field(id: string, placeholder = 'GitHub username') {
  return `<label class="field"><span aria-hidden="true">@</span><input id="${id}" name="${id}" placeholder="${placeholder}" aria-label="${placeholder}" maxlength="40" required autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></label>`
}
export const actions = (inner: string) => '<div class="actions">' + inner + '</div>'
export function homePage(sound: boolean) {
  return `<div class="page home">
    ${head(sound, true)}
    <div class="spread">
    <div class="hero"><h1><span>Race your</span> <span>commits<b>.</b></span></h1></div>
    <div class="marque"><img src="/mare.webp" fetchpriority="high" width="1960" height="1058" draggable="false" alt="Red git.gp open-wheel racing car"><div class="inspect" role="slider" aria-label="Rotate car in degrees" aria-valuemin="0" aria-valuemax="359" aria-valuenow="54" tabindex="0"></div></div>
    <section class="entry">
      <form id="solo">${field('user')}<button class="btn race" type="submit">Race my year ${icon('arrow')}</button></form>
      ${actions(button('example', 'Race demo'))}
    </section>
    </div>
    <footer>${button('guide', 'How to drive', 'help')}</footer>
  </div>`
}
export function readyPage(cup: Cup, sound: boolean, leg: number, slot: 'a' | 'b', saved: boolean) {
  const title = cup.tracks.length === 2 ? 'Home & Away' : cup.a.length ? 'Beat my time' : 'Time trial'
  const opponent = slot === 'a' ? cup.b[leg] : cup.a[leg]
  const feature = featuredRace(cup, opponent)
  const name = circuitName(cup.tracks[leg])
  return `<div class="page">
    ${head(sound)}
    <div class="hero">
      <div class="overline">${title} ${cup.tracks.length > 1 ? ' / ' + (leg + 1) + ' of 2' : ''}</div>
      <h1 class="chron${!opponent && name.length > 12 ? ' long' : ''}">${opponent ? time(opponent.ms) : name}</h1>
      <p>${opponent ? (opponent.demo || cup.demo ? 'Target time · computer ghost' : 'Target time · recorded ghost') : cup.tracks.length === 1 ? 'Your circuit is ready.' : 'Two circuits. Lowest combined time wins.'}</p>
    </div>
    <section class="entry">
      ${actions(
        btn(
          'start',
          saved
            ? 'Continue challenge'
            : cup.tracks.length === 1
              ? opponent
                ? 'Race the ghost'
                : 'Race my year'
              : 'Race ' + (leg === 0 ? 'home' : 'away'),
        ) +
          (feature
            ? button('film', 'Watch photo finish', 'play', 'outline')
            : opponent
              ? button('watchOther', 'Watch replay', 'play', 'outline')
              : ''),
      )}
      ${cup.tracks.length === 2 ? '<p class="fine opponents"><span>' + circuitName(cup.tracks[0]) + '</span> → <span>' + circuitName(cup.tracks[1]) + '</span></p>' : ''}
    </section>
    <footer>${button('guide', 'How to drive', 'help')}${word}${button('file', 'Save challenge', 'down')}</footer>
  </div>`
}
export function results(
  cup: Cup,
  sound: boolean,
  leg: number,
  slot: 'a' | 'b',
  isBest: boolean,
  t: Course,
  live: boolean,
  c: Car,
  latest = false,
) {
  const own = cup[slot][leg],
    other = slot === 'a' ? cup.b[leg] : cup.a[leg]
  const duo = cup.tracks.length === 2,
    last = leg === cup.tracks.length - 1
  const win = other && own.ms < other.ms,
    diff = other ? own.ms - other.ms : 0
  const solo = !duo && !other ? pace(t, own.ms) : undefined
  const rank = solo?.earned?.name
  const label = duo
    ? (leg ? 'Away' : 'Home') + ' / ' + (leg + 1) + ' of 2'
    : other
      ? win
        ? 'You win'
        : diff
          ? 'Target missed'
          : 'Dead heat'
      : rank
        ? rank + (isBest ? '  ·  Personal best' : '  ·  Time trial')
        : isBest
          ? 'Personal best'
          : 'Finish'
  const note = other
    ? gap(diff) + ' s  ·  ' + (live ? 'live rival' : 'vs ghost')
    : solo?.next
      ? ((own.ms - solo.next.ms) / 1000).toFixed(3) +
        ' s to ' +
        solo.next.name +
        '  ·  ' +
        c.hits +
        (c.hits === 1 ? ' hit' : ' hits')
      : meter(t.length) +
        '  ·  ' +
        Math.round(c.peak * 3.6) +
        ' km/h  ·  ' +
        c.boosts +
        (c.boosts === 1 ? ' boost' : ' boosts')
  return `<div class="page finish">
    ${head(sound, false, true)}
    <div class="hero">
      <div class="overline">${label}</div>
      <h1 class="chron">${time(own.ms)}</h1>
      <p class="fine">${note}</p>
    </div>
    <section class="entry">
      ${actions(
        (!last
          ? btn('next', 'Race away')
          : duo && other
            ? btn('scores', 'Combined results', 'trophy')
            : btn('share', duo ? 'Challenge a friend' : 'Beat my time', 'link')) +
          (live ? '' : button('rematch', 'Rematch', 'repeat', 'outline')),
      )}
      ${actions(button('poster', 'Race poster', 'down') + button('reel', 'Make clip', 'film') + button('watch', 'Watch replay', 'play'))}
    </section>
    <footer>${latest ? button('latest', 'Latest year', 'repeat') : button('home', 'New circuit', 'back')}${word}${button('file', 'Save replay', 'down')}</footer>
  </div>`
}
export function scores(cup: Cup, slot: 'a' | 'b', live: boolean) {
  const { a, b, margin } = totals(cup)
  const won = slot === 'a' ? a < b : b < a
  const change = battle(cup)
  const row = (x: string, y: string, z: string) =>
    '<div class="tableRow"><span>' + x + '</span><span>' + y + '</span><span>' + z + '</span></div>'
  return `<div class="overline">Home & Away · Full time</div>
    <h2>${!margin ? 'Dead heat' : won ? 'You win' : 'Rival wins'}</h2>
    <p class="winner">${Math.abs(margin).toLocaleString('en-US')} ms ${margin ? 'ahead' : 'apart'}</p>
    <div class="scores">
    ${row('Circuit', slot === 'a' ? 'You' : 'Rival', slot === 'b' ? 'You' : 'Rival')}
    ${cup.tracks.map((t, i) => row(circuitName(t), time(cup.a[i].ms), time(cup.b[i].ms))).join('')}
    ${row('Total', time(a), time(b))}
    </div>
    <p class="fine">${change ? 'Last lead change · ' + (change.leg ? 'Away' : 'Home') + ' / ' + (change.corner ? 'Turn ' + change.corner : 'Straight') + ' · ' + change.day + ' · ' + Math.round(change.s) + ' m' : 'No change of leader across the two legs.'}</p>
    ${change ? button('decisive', 'Watch lead change', 'play', 'outline') : ''}
    ${actions(btn('share', 'Send result', 'link') + (live ? '' : button('again', 'Rematch', 'repeat', 'outline')))}`
}
export function cupPage() {
  return `<div class="overline">02 / Two players</div>
    <h2>Home & Away</h2>
    <p>Race both calendars. The lowest combined time wins.</p>
    <form id="duel">
      ${field('a', 'Home username')}${field('b', 'Away username')}
      <div class="mode"><label><input type="radio" name="mode" value="async" checked> Challenge link</label><label><input type="radio" name="mode" value="live"> Live room</label></div>
      <p class="fine" id="rule">Drive both legs, then send your replays to a friend.</p>
      <button class="btn" type="submit">Build both circuits ${icon('arrow')}</button>
    </form>
    ${actions(button('demoCup', 'Race two demo tracks', 'play') + button('pairImport', 'Use two JSON files', 'up'))}
    <p class="tiny">Usernames label circuits. They don’t verify player identity.</p>`
}
export function guide() {
  return `<div class="overline">Driver briefing</div><h2>Take the inside line.</h2>
    <p>Every tower is an active day. Gaps open into water. The longest streak lights up one arch per day.</p>
    <div class="keys">
      <span>Throttle / brake</span><b>W S &nbsp; ↑ ↓</b>
      <span>Steer</span><b>A D &nbsp; ← →</b>
      <span>Drift</span><b>Shift or Space</b>
      <span>Restart / recover</span><b>R &nbsp; C</b>
      <span>Pause / map / photo</span><b>Esc &nbsp; M &nbsp; F</b>
      <span>Camera / mirror / night</span><b>V &nbsp; B &nbsp; N</b>
    </div>
    <p>When a turn sign goes red, brake down to the speed shown. Release the throttle and hold the brake through a stop to reverse. Hold drift through a bend and release when the meter turns lime for a burst of speed.</p>
    <p class="fine">Touch uses auto-throttle. Slide between the arrows to steer and from Brake to Drift to corner. On a gamepad, use the left stick, RT to accelerate, LT to brake and A to drift.</p>
    <p class="fine">Hold B, the left bumper or the turn sign to look behind you. The mirror opens automatically in reverse.</p>
    <p class="fine">Every username gets a world record. The first finish fixes its course. The fastest verified run becomes the anonymous ghost. Until then, race a computer pace car. Pause to drive a newer year unranked.</p>
    <p class="fine">Pick a day on the finish calendar to replay it. In Race data, select a corner and choose Practice to try it again.</p>
    ${actions(btn('close', 'Understood') + button('challenge', 'Race the demo ghost', undefined, 'outline'))}`
}
export const pause = (
  watch: boolean,
  practice = false,
  grid = false,
  latest = false,
) => `<div class="overline">${practice ? 'Practice' : watch ? 'Replay' : 'Time trial'}</div><h2>Paused</h2>
  ${actions(btn('resume', 'Resume', 'play') + (grid ? '' : button('rematch', 'Restart', 'repeat', 'outline')))}
  ${actions(button('map', 'Year map', 'map') + (watch ? '' : button('view', 'Camera', 'camera') + (practice ? '' : button('recover', 'Recover', 'repeat'))) + button('options', 'Settings', 'settings'))}
  ${latest ? actions(button('latest', 'Race latest year · unranked', 'repeat')) : ''}
  ${practice ? button('endPractice', 'Back to race data', 'back') : button(watch ? 'endwatch' : 'home', watch ? 'Exit replay' : 'Leave circuit', 'back')}`
export const config = (
  o: {
    sound: boolean
    music: boolean
    motion: boolean
    gas: boolean
    quality: string
    night: boolean
  },
  files = false,
) => `<div class="overline">Garage</div><h2>Settings</h2>
  <div class="opts">
  ${[
    ['sound', 'Sound'],
    ['music', 'Calendar soundtrack'],
    ['night', 'Night race'],
    ['motion', 'Reduced motion'],
    ['gas', 'Auto-throttle'],
  ]
    .map(
      ([k, label]) =>
        '<label>' +
        label +
        '<input type="checkbox" id="' +
        k +
        '" ' +
        (o[k as keyof typeof o] ? 'checked' : '') +
        '></label>',
    )
    .join('')}
    <label>Graphics<select id="quality">${['Auto', 'High', 'Low'].map((q) => '<option ' + (o.quality === q ? 'selected' : '') + '>' + q + '</option>').join('')}</select></label>
  </div>
  <p class="fine">Touch controls always use auto-throttle. Reduced motion skips the dive and fixes the camera’s field of view.</p>
  ${files ? actions(button('import', 'Import JSON', 'up') + button('open', 'Open replay', 'play')) : ''}
  <p class="tiny">git.gp is an independent game. <a href="/credits.txt" target="_blank" rel="noopener">Libraries and typefaces</a></p>
  ${btn('close', 'Done')}`
export const modal = (body: string, noClose = false) =>
  `<section class="veil"><article role="dialog" aria-modal="true" aria-label="git.gp" tabindex="-1">${noClose ? '' : close}${body}</article></section>`
export const raceTools = (touch: boolean, watching: boolean, live = false) => `<div class="race-tools">
  <div class="race-buttons">${watching ? button('endwatch', 'Exit replay', 'close', 'only') : ''}${live ? button('leave', 'Leave room', 'close', 'only') : button('pause', 'Pause', 'pause', 'only')}</div>
  ${
    touch && !watching
      ? `<div class="pads">
    <div><button aria-label="Left" data-key="ArrowLeft">${icon('back')}</button><button aria-label="Right" data-key="ArrowRight">${icon('arrow')}</button></div>
    <div><button aria-label="Drift" data-key="Space">Drift</button><button aria-label="Brake" data-key="ArrowDown">Brake</button></div>
    </div>`
      : ''
  }</div>`
