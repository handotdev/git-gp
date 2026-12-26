import 'posthog-js/dist/web-vitals'
import posthog from 'posthog-js/dist/module.slim.no-external'
import { AnalyticsExtensions } from 'posthog-js/dist/extension-bundles'

// Restrict the SDK's automatic context as well as the event-specific properties.
// URLs can also be nested in initial person properties and web vital attribution.
const allowed = new Set([
  'token',
  'distinct_id',
  '$device_id',
  '$session_id',
  '$window_id',
  '$pageview_id',
  '$is_identified',
  '$process_person_profile',
  '$lib',
  '$lib_version',
  '$browser',
  '$browser_version',
  '$browser_language',
  '$os',
  '$os_version',
  '$device_type',
  '$screen_width',
  '$screen_height',
  '$viewport_width',
  '$viewport_height',
  '$timezone',
  '$timezone_offset',
  '$prev_pageview_duration',
  '$pageview_duration',
  '$active_seconds',
  'track_type',
  'race_mode',
  'player_role',
  'round_type',
  'end_reason',
  'failure_reason',
  'restart',
  'ghost_visible',
  'lap_time_ms',
  'personal_best',
  'wall_hits',
  'boosts',
  'method',
])

export function connect(token: string, host: string, path: string) {
  const referrer = /^https?:\/\//.test(document.referrer) ? new URL(document.referrer) : undefined
  posthog.init(token, {
    ...(import.meta.env.VERCEL
      ? { api_host: '/_gp-pitwall', ui_host: 'https://us.posthog.com' }
      : { api_host: host }),
    defaults: '2026-08-30',
    opt_out_useragent_filter: import.meta.env.MODE === 'test',
    __extensionClasses: { webVitalsAutocapture: AnalyticsExtensions.webVitalsAutocapture },
    persistence: 'localStorage',
    respect_dnt: true,
    person_profiles: 'never',
    capture_pageview: true,
    capture_pageleave: true,
    capture_performance: { web_vitals: true, web_vitals_attribution: false },
    autocapture: false,
    rageclick: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    enable_heatmaps: false,
    advanced_disable_flags: true,
    disable_capture_url_hashes: true,
    save_referrer: false,
    store_google: false,
    before_send({ event, properties, timestamp, uuid }) {
      const safe: Record<string, unknown> = {
        app: 'git.gp',
        $host: location.host,
        $pathname: path,
        $current_url: location.origin + path,
        $referrer: referrer?.origin ?? '$direct',
        $referring_domain: referrer?.hostname ?? '$direct',
      }
      for (const [key, value] of Object.entries(properties)) {
        if (typeof value === 'object') continue
        if (allowed.has(key) || /^\$web_vitals_(LCP|FCP|INP|CLS|TTFB)_value$/.test(key)) safe[key] = value
      }
      return { event, properties: safe, timestamp, uuid }
    },
  })
  return (event: string, properties: object) => {
    posthog.capture(event, properties, { send_instantly: event === 'record_claim_started' })
  }
}
