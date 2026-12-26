import type { Year } from './calendar.ts'
import { isInvitePath } from './cards.ts'

type Track = { track_type: Year['origin'] }
export type RaceDetails = Track & {
  race_mode: 'solo' | 'daily' | 'challenge' | 'home_away' | 'live'
}
type Multiplayer = { race_mode: 'multiplayer'; player_role: 'host' | 'guest' }
export type FriendRound = Multiplayer & Track & { round_type: 'first' | 'rematch' }
type Events = {
  track_requested: Track
  track_load_failed: Track
  multiplayer_room_created: Multiplayer & Track
  multiplayer_invite_copied: Multiplayer
  multiplayer_invite_opened: Multiplayer
  multiplayer_joined: Multiplayer & Track
  multiplayer_room_failed: Multiplayer & {
    failure_reason: 'full' | 'expired' | 'version' | 'calendar' | 'busy' | 'connection'
  }
  multiplayer_round_ended: FriendRound & { end_reason: 'finish' | 'timeout' | 'left' }
  race_started: (RaceDetails | FriendRound) & { restart: boolean; ghost_visible: boolean }
  race_finished: (RaceDetails | FriendRound) & {
    lap_time_ms: number
    personal_best: boolean
    wall_hits: number
    boosts: number
  }
  share_opened: RaceDetails
  share_action: {
    method: 'x_composer' | 'link_copied' | 'poster_shared' | 'poster_copied' | 'poster_download'
  }
  record_claim_started: { lap_time_ms: number }
  record_claimed: { lap_time_ms: number }
}

// Classify the landing URL before the game replaces it with a track or replay.
// A path segment can be a GitHub login and a fragment can contain a whole race.
export function entryPath({ pathname, hash, searchParams }: URL) {
  if (hash.startsWith('#room=') || hash.startsWith('#race=') || isInvitePath(pathname)) return '/room'
  if (hash.startsWith('#world=') || pathname !== '/') return '/:username'
  if (hash.startsWith('#gp=')) return '/challenge'
  if (/^#(record|finish)=/.test(hash)) return '/results'
  if (hash || searchParams.has('film') || searchParams.has('reel')) return '/replay'
  if (searchParams.has('example')) return '/demo'
  return '/'
}

type Client = ReturnType<(typeof import('./posthog.ts'))['connect']>
let client: Promise<Client | undefined> | undefined

export function startAnalytics(oauth: boolean) {
  const token = import.meta.env.VITE_POSTHOG_TOKEN
  const host = import.meta.env.VITE_POSTHOG_HOST
  if (client || !token || !host) return
  if (
    navigator.doNotTrack === '1' ||
    ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)
  )
    return
  const path = oauth ? '/results' : entryPath(new URL(location.href))
  client = import('./posthog.ts').then(({ connect }) => connect(token, host, path)).catch(() => undefined)
}

// Keep the game independent of the SDK, including on a slow or blocked network.
export function capture<K extends keyof Events>(name: K, properties: Events[K]) {
  void client?.then((send) => send?.(name, properties)).catch(() => {})
}
