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
 *   1. `icon`   (0 → 1150ms):    Only the centered AppIcon floats dead-center on the brand canvas.
 *                                (~640ms of window creation/first-paint happens first, so
 *                                 the user sees ~500ms of clean centered AppIcon onscreen.)
 *   2. `reveal` (1150 → 1770ms): AppIcon smoothly glides left via Core Animation while the
 *                                wordmark wipes/fades out from behind it.
 *   3. `hold`   (1770ms → min/ready): Full balanced lockup holds while data prefetches.
 *   4. `fade`   (→ +420ms):      Smooth crossfade into the already-hydrated dashboard (`done`).
 */
export function playLaunch(
  show: (phase: LaunchPhase) => void,
  options: PlayLaunchOptions = {},
) {
  const reduced = Boolean(usePreferredReducedMotion()?.matches)
  const minMs = options.minDurationMs ?? 2450
  const maxMs = Math.max(minMs, options.maxDurationMs ?? 3300)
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

  const animate = (phase: LaunchPhase, durationSec: number, curve: 'easeInOut' | 'easeOut' | 'spring' = 'easeOut') => {
    if (cancelled)
      return
    if (!reduced) {
      try {
        const host = (globalThis as { craft?: { animation?: { next?: (options: { duration: number, curve: string }) => void } } }).craft
        host?.animation?.next?.({ duration: durationSec, curve })
      }
      catch {}
    }
    show(phase)
  }

  const beginFade = () => {
    if (cancelled || fading)
      return
    fading = true
    animate('fade', reduced ? 0.14 : 0.38, 'easeOut')
    schedule(() => show('done'), reduced ? 160 : 420)
  }

  if (reduced) {
    // Respect Reduced Motion: jump straight to the clean static lockup while prefetching.
    show('hold')
  }
  else {
    // Shot 1: centered AppIcon alone (dead center via flexbox layout!).
    show('icon')
    // Shot 2: icon glides left as wordmark emerges smoothly beside it.
    schedule(() => {
      if (!fading)
        animate('reveal', 0.56, 'easeOut')
    }, 1150)
    // Shot 3: crisp full lockup hold while data finishes prefetching.
    schedule(() => {
      if (!fading)
        show('hold')
    }, 1770)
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
