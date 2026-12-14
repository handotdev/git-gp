import './results.css'
import type { Year } from './calendar.ts'
import { time } from './drive.ts'
import { svgMark } from './identity.ts'
import { circuitName } from './labels.ts'
import { byline, navigation } from './navigation.ts'
import { battle, totals, type Cup } from './replay.ts'
import { button, icon } from './shell.ts'

function outcome(diff: number) {
  if (!diff) return 'Dead heat'
  const amount = Math.abs(diff)
  const gap = amount < 1000 ? amount + ' ms' : (amount / 1000).toFixed(3) + ' s'
  return diff < 0 ? 'You won by ' + gap : gap + ' behind'
}

function lap(ms: number, label: string, note = '', track = '') {
  return `<div class="lap" role="status" aria-atomic="true">
    <p class="lap-label">${icon('trophy')}<span class="lap-status" data-label="${label}">${label}</span></p>
    <h1>${time(ms)}</h1>
    <p class="lap-note">${note}</p>
    ${track ? `<p class="track-name${track.length > 22 ? ' extended' : ''}" title="${track}">${track}</p>` : ''}
  </div>`
}

const retry = (action = 'rematch') => button(action, 'Race again', 'repeat', 'primary')
const share = (first = false) => button('share', 'Share', 'link', first ? 'primary' : 'secondary')
const controls = (buttons: string, below = '') =>
  `<div class="finish-controls"><div>${buttons}</div>${below}</div>`

export function results(
  cup: Cup,
  leg: number,
  slot: 'a' | 'b',
  isBest: boolean,
  latest = false,
  ranked = false,
) {
  const own = cup[slot][leg]
  const other = cup[slot === 'a' ? 'b' : 'a'][leg]
  const pair = cup.tracks.length === 2
  const combined = pair && leg === 1 && !!other
  const track = (combined ? cup.tracks : [cup.tracks[leg]])
    .filter((t) => t.origin === 'github')
    .map(circuitName)
    .join(' &amp; ')
  let heading: string
  let buttons: string
  if (combined) {
    const { a, b } = totals(cup)
    const mine = slot === 'a' ? a : b
    const rival = slot === 'a' ? b : a
    heading = lap(mine, outcome(mine - rival), 'Combined time', track)
    buttons = controls(retry('again') + share(), button('scores', 'Split times', undefined, 'splits'))
  } else {
    const label = pair ? (leg ? 'Away time' : 'Home time') : isBest ? 'Personal best' : 'Your time'
    heading = lap(own.ms, other ? outcome(own.ms - other.ms) : label, '', track)
    buttons = controls(
      pair
        ? (leg ? share(true) : button('next', 'Race away', 'arrow', 'primary', true)) +
            button('rematch', 'Retry', 'repeat', 'secondary')
        : retry() + share(),
    )
  }
  const item = (action: string, label: string) => button(action, label, undefined, 'item')
  const options =
    (ranked ? '<button type="button" data-do="claim" hidden>Publish record</button>' : '') +
    item('timing', 'Race data') +
    item('watch', 'Watch replay') +
    (combined ? item('rematch', 'Retry away track') : '') +
    '<hr>' +
    item('reel', 'Make clip') +
    item('file', 'Save replay') +
    '<hr>' +
    (latest ? item('latest', 'Latest year') : '') +
    item('options', 'Settings')
  return `<div class="page finish">
    <main>
      <button class="go-home" data-do="home" aria-label="Home" title="Home">${svgMark()}</button>
      ${heading}
      ${buttons}
      ${
        ranked
          ? `<div class="finish-controls claim" hidden>
        <p>Sign in with GitHub to claim your lap record.</p>
        <div>${button('signIn', 'Claim record', undefined, 'primary')}${button('decline', 'Not now', undefined, 'secondary')}</div>
      </div>`
          : ''
      }
      ${byline}
    </main>
    ${navigation(options)}
  </div>`
}

// Use the same time and grid while the live room owns the controls.
export function liveResults(track: Year, ms: number, rival?: number) {
  const leave = button('offline', rival ? 'Leave room' : 'Finish offline', undefined, 'secondary')
  return `<div class="live-result">
    ${lap(ms, rival ? outcome(ms - rival) : 'Waiting for your rival…', rival ? 'Home time' : '', track.origin === 'github' ? circuitName(track) : '')}
    ${controls((rival ? button('liveNext', 'Race away', 'arrow', 'primary', true) : '') + leave)}
    ${byline}
  </div>`
}

export function scores(cup: Cup, slot: 'a' | 'b') {
  const { a, b } = totals(cup)
  const change = battle(cup)
  const row = (x: string, y: number, z: number) =>
    `<tr><th scope="row">${x}</th><td>${time(y)}</td><td>${time(z)}</td></tr>`
  return `<h2>Split times</h2>
    <table class="scores">
      <thead><tr><th scope="col">Track</th><th scope="col">${slot === 'a' ? 'You' : 'Rival'}</th><th scope="col">${slot === 'b' ? 'You' : 'Rival'}</th></tr></thead>
      <tbody>${cup.tracks.map((t, i) => row(circuitName(t), cup.a[i].ms, cup.b[i].ms)).join('')}</tbody>
      <tfoot>${row('Total', a, b)}</tfoot>
    </table>
    ${change ? button('decisive', 'Watch lead change', 'play', 'primary') : ''}`
}
