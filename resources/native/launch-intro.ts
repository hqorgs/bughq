import { usePreferredReducedMotion } from '@stacksjs/stx/composables/use-media-query'

export type LaunchPhase = 'icon' | 'reveal' | 'hold' | 'fade' | 'done'

// Keep the claim in the running bundle. It expires with the process, never on a tab switch.
let opened = false

export function takeLaunch(): boolean {
  if (opened)
    return false
  opened = true
  return true
}

export interface PlayLaunchOptions {
  /** Prefetch promise to wait for (capped by maxDurationMs) while showing the full lockup. */
  ready?: Promise<unknown> | null
  /** Minimum total time the 3-shot brand story stays visible before fading out (ms). */
  minDurationMs?: number
  /** Hard cap so offline/slow networks never trap the user on the splash screen (ms). */
  maxDurationMs?: number
}

/**
 * 3-shot Polymarket-style launch story:
 *   1. `icon`   (0 → 560ms):    Only the centered AppIcon floats on the brand canvas.
 *   2. `reveal` (560 → 1080ms): AppIcon glides left while the wordmark wipes out from behind it.
 *   3. `hold`   (1080ms → min/ready): Full balanced lockup holds while data prefetches in the background.
 *   4. `fade`   (→ +380ms):     Smooth crossfade into the already-hydrated dashboard (`done`).
 *
 * View transitions are driven directly by native `transitionDuration` (Core Animation),
 * avoiding overlapping `craft.animation.next()` snapshot transactions.
 */
export function playLaunch(
  show: (phase: LaunchPhase) => void,
  options: PlayLaunchOptions = {},
) {
  const reduced = Boolean(usePreferredReducedMotion()?.matches)
  const minMs = options.minDurationMs ?? 1850
  const maxMs = Math.max(minMs, options.maxDurationMs ?? 2800)
  const startedAt = Date.now()
  let cancelled = false
  let fading = false
  const timers: Array<ReturnType<typeof setTimeout>> = []

  const schedule = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      if (!cancelled)
        fn()
    }, Math.max(0, ms))
    timers.push(id)
    return id
  }

  const beginFade = () => {
    if (cancelled || fading)
      return
    fading = true
    show('fade')
    schedule(() => show('done'), reduced ? 160 : 380)
  }

  if (reduced) {
    // Respect Reduced Motion: jump straight to the clean static lockup while prefetching.
    show('hold')
  }
  else {
    // Shot 1: centered AppIcon alone.
    show('icon')
    // Shot 2: icon glides left as wordmark wipes out from behind it.
    schedule(() => {
      if (!fading)
        show('reveal')
    }, 560)
    // Shot 3: crisp full lockup hold while data finishes prefetching.
    schedule(() => {
      if (!fading)
        show('hold')
    }, 1080)
  }

  // Wait for BOTH minimum brand-story duration AND prefetch promise (bounded by maxMs).
  let minElapsed = false
  let dataReady = !options.ready

  const maybeFinish = () => {
    if (minElapsed && dataReady)
      beginFade()
  }

  schedule(() => {
    minElapsed = true
    maybeFinish()
  }, minMs)

  if (options.ready) {
    Promise.resolve(options.ready).then(
      () => {
        dataReady = true
        maybeFinish()
      },
      () => {
        dataReady = true
        maybeFinish()
      },
    )
  }

  // Guaranteed safety exit so slow/offline networks never stall on the splash screen.
  schedule(() => {
    dataReady = true
    minElapsed = true
    beginFade()
  }, Math.max(0, maxMs - (Date.now() - startedAt)))

  return () => {
    cancelled = true
    for (const id of timers)
      clearTimeout(id)
  }
}
