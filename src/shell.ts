import './menus.css'
import { circuitName } from './labels.ts'
import { svgMark } from './identity.ts'
import { featuredRace } from './feature.ts'
import { time } from './drive.ts'
import type { Cup } from './replay.ts'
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
function head(sound: boolean) {
  return `<header>${button('home', 'Home', 'back')}
    <div class="actions">
      <button class="only" type="button" data-do="night" aria-pressed="false" aria-label="Night race" title="Night race (N)">${icon('moon')}</button>
      ${button('sound', sound ? 'Mute' : 'Enable sound', sound ? 'sound' : 'mute', 'only')}
      ${button('options', 'Settings', 'settings', 'only')}
    </div></header>`
}
export function field(id: string, placeholder = 'GitHub username') {
  return `<label class="field"><span aria-hidden="true">@</span><input id="${id}" name="${id}" placeholder="${placeholder}" aria-label="${placeholder}" maxlength="2048" required autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></label>`
}
export const actions = (inner: string) => '<div class="actions">' + inner + '</div>'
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
export function cupPage() {
  return `<h2>Home & Away</h2>
    <p>Enter two GitHub usernames. You each race both tracks. Lowest total time wins.</p>
    <form id="duel">
      ${field('a', 'Home username')}${field('b', 'Away username')}
      <div class="mode"><label><input type="radio" name="mode" value="async" checked> Challenge link</label><label><input type="radio" name="mode" value="live"> Live room</label></div>
      <p class="fine" id="rule">Drive both legs, then send your replays to a friend.</p>
      <button class="btn" type="submit">Build both circuits ${icon('arrow')}</button>
    </form>
    ${actions(button('demoCup', 'Race two demo tracks', 'play') + button('pairImport', 'Use two JSON files', 'up'))}
    <p class="tiny">Usernames label circuits. They don’t verify player identity.</p>`
}
export function guide(touch: boolean) {
  const caps = (...keys: string[]) => '<b>' + keys.map((k) => '<kbd>' + k + '</kbd>').join('') + '</b>'
  const keyboard = `<div class="keys">
      <span>Throttle / brake</span>${caps('W', 'S', '↑', '↓')}
      <span>Steer</span>${caps('A', 'D', '←', '→')}
      <span>Drift</span>${caps('Shift')}
      <span>Restart</span>${caps('R')}
      <span>Pause / map / photo</span>${caps('Esc', 'M', 'F')}
      <span>Camera / mirror / night</span>${caps('V', 'B', 'N')}
    </div>`
  const phone = `<p>On touchscreens the car accelerates for you. Slide one thumb between the arrows to steer. Use the other for Brake and Drift. Hold the turn sign to look back.</p>`
  return `<h2>How to drive</h2>
    ${touch ? phone : keyboard}
    <p>Brake to the speed shown when a turn sign goes red. Hold ${touch ? 'Drift' : 'Shift'} as you steer into the bend. Once the meter turns lime, release as you straighten up for a boost.</p>
    <p>${touch ? 'Keep braking' : 'Release the throttle and keep braking'} through a stop to reverse. The mirror opens automatically.</p>
    <div class="instructions">
      <details><summary>${touch ? 'Keyboard' : 'Touch'} and gamepad</summary>
        ${touch ? keyboard : phone}
        <p>On a gamepad, steer with the left stick. Use RT for gas, LT to brake and A to drift. Hold the left bumper to look back.</p>
      </details>
      <details><summary>Tracks and fastest laps</summary>
        <p>Active days become towers. Quiet days become water. Each arch marks one day of your longest streak.</p>
        <p>Each GitHub track gets a new route at midnight UTC. You race alone until someone claims today's record. Sign in with GitHub to publish a winning lap and set the ghost for the rest of the day.</p>
        <p>Pick a day on the finish calendar to replay it. In Race data, choose Practice to try a corner again.</p>
      </details>
    </div>
    ${actions(btn('close', 'Done') + button('challenge', 'Race the demo ghost', undefined, 'outline'))}`
}
export const pause = (watch: boolean, practice: boolean, grid: boolean, ghost?: boolean) =>
  `<div class="pause-title"><h2>Paused</h2>${button('options', 'Settings', 'settings', 'only')}</div>
    <div class="pause-main">${button('resume', 'Resume', undefined, 'primary')}${grid ? '' : button('rematch', 'Restart', undefined, 'secondary')}</div>
    ${ghost === undefined ? '' : `<button type="button" class="ghost-switch" data-do="ghost" role="switch" aria-checked="${ghost}">Show ghost car<span aria-hidden="true"></span></button>`}
    <div class="pause-links">${button('raceMenu', 'Race tools')}${practice ? button('endPractice', 'Race data') : button(watch ? 'endwatch' : 'home', watch ? 'Exit replay' : 'Leave race')}</div>`

export const raceMenu = (watch: boolean, practice: boolean, onboard: boolean) =>
  `<h2>Race tools</h2>
    <div class="race-menu">
      ${button('map', 'Year map')}
      ${watch ? '' : button('view', onboard ? 'Chase camera' : 'Cockpit camera') + (practice ? '' : button('recover', 'Recover car'))}
    </div>`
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
) => `<h2>Settings</h2>
  <div class="opts">
  ${[
    ['sound', 'Sound'],
    ['music', 'Music'],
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
  ${
    files
      ? actions(button('import', 'Import JSON', 'up') + button('open', 'Open replay', 'play')) +
        '<a class="tiny" href="/credits.txt" target="_blank" rel="noopener">Libraries and typefaces</a>'
      : ''
  }`
export const modal = (body: string, noClose = false) =>
  `<section class="veil"><article role="dialog" aria-modal="true" aria-label="git.gp" tabindex="-1">${noClose ? '' : close}${body}</article></section>`
export const raceTools = (
  touch: boolean,
  watching: boolean,
  mode: 'solo' | 'room' | 'friend' = 'solo',
) => `<div class="race-tools">
  <div class="race-buttons">${watching ? button('endwatch', 'Exit replay', 'close', 'only') : ''}${mode === 'room' ? button('leave', 'Leave room', 'close', 'only') : mode === 'friend' ? button('pause', 'Race menu', 'settings', 'only') : button('pause', 'Pause', 'pause', 'only')}</div>
  ${
    touch && !watching
      ? `<div class="pads">
    <div><button aria-label="Left" data-key="ArrowLeft">${icon('back')}</button><button aria-label="Right" data-key="ArrowRight">${icon('arrow')}</button></div>
    <div><button aria-label="Drift" data-key="ShiftLeft">Drift</button><button aria-label="Brake" data-key="ArrowDown">Brake</button></div>
    </div>`
      : ''
  }</div>`
