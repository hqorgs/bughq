import { usePreferredReducedMotion } from '@stacksjs/stx/composables/use-media-query'

export type LaunchPhase = 'full' | 'collapse' | 'icon' | 'fade' | 'done'

export interface LaunchFrame {
  phase: LaunchPhase
  /** 0 = full `[AppIcon] BugHQ` lockup, 1 = dead-center `AppIcon` only. */
  collapse: number
  /** 1 = opaque splash canvas, 0 = fully dissolved into the dashboard. */
  opacity: number
  /** 0 = resting dead-center icon size, 1 = expanded exit zoom-dissolve. */
  exit: number
}

// Keep the claim in the running bundle. It expires with the process, never on a tab switch.
let opened = false

export function takeLaunch(): boolean {
  if (opened)
    return false
  opened = true
  return true
}

export interface PlayLaunchOptions {
  /** Prefetch promise to wait for (capped by maxDurationMs) before dissolving the splash. */
  ready?: Promise<unknown> | null
  /** Delay before starting the collapse transition (ms from mount, accounts for first window paint). */
  holdFullMs?: number
  /** Duration of the 60fps wordmark collapse into the centered AppIcon (ms). */
  collapseMs?: number
  /** Minimum total time the splash stays visible before fading out (ms). */
  minDurationMs?: number
  /** Hard cap so offline/slow networks never trap the user on the splash screen (ms). */
  maxDurationMs?: number
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return 1 - ((1 - x) ** 3)
}

/**
 * 3-shot Polymarket-style launch story (driven at ~60fps via interval ticks so
 * every Craft build renders a smooth, deterministic wordmark-wipe animation):
 *   1. `full`     (0 → holdFullMs):    Full balanced `[AppIcon] BugHQ` lockup centered.
 *   2. `collapse` (holdFullMs → +640): Wordmark clips/fades into the AppIcon while the
 *                                      AppIcon glides smoothly rightward to dead center.
 *   3. `icon`     (→ min/ready):       Standalone dead-center AppIcon holds while data prefetches.
 *   4. `fade`     (→ +360ms):          Smooth crossfade straight into the hydrated dashboard (`done`).
 */
export function playLaunch(
  update: (frame: LaunchFrame) => void,
  options: PlayLaunchOptions = {},
) {
  const reduced = Boolean(usePreferredReducedMotion()?.matches)
  const holdFullMs = options.holdFullMs ?? 1000
  const collapseMs = options.collapseMs ?? 920
  const minMs = Math.max(holdFullMs + collapseMs + 420, options.minDurationMs ?? 2700)
  const maxMs = Math.max(minMs, options.maxDurationMs ?? 3400)
  const fadeMs = reduced ? 160 : 420
  const startedAt = Date.now()
  let cancelled = false
  let fading = false
  const timers: Array<ReturnType<typeof setTimeout>> = []
  const intervals: Array<ReturnType<typeof setInterval>> = []

  const emit = (frame: LaunchFrame) => {
    if (!cancelled)
      update(frame)
  }

  const schedule = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      if (!cancelled)
        fn()
    }, Math.max(0, ms))
    timers.push(id)
    return id
  }

  const runTween = (durationMs: number, onTick: (t: number) => void, onDone: () => void) => {
    const t0 = Date.now()
    const id = setInterval(() => {
      if (cancelled) {
        clearInterval(id)
        return
      }
      const p = Math.min(1, (Date.now() - t0) / Math.max(1, durationMs))
      onTick(p)
      if (p >= 1) {
        clearInterval(id)
        onDone()
      }
    }, 16)
    intervals.push(id)
  }

  const beginFade = () => {
    if (cancelled || fading)
      return
    fading = true
    emit({ phase: 'fade', collapse: 1, opacity: 1, exit: 0 })
    runTween(
      fadeMs,
      (p) => {
        const eased = easeOutCubic(p)
        emit({ phase: 'fade', collapse: 1, opacity: 1 - eased, exit: eased })
      },
      () => emit({ phase: 'done', collapse: 1, opacity: 0, exit: 1 }),
    )
  }

  let collapseDone = false
  let minElapsed = false
  let dataReady = !options.ready

  const maybeFinish = () => {
    if (collapseDone && minElapsed && dataReady)
      beginFade()
  }

  if (reduced) {
    // Respect Reduced Motion: static centered AppIcon while prefetching.
    collapseDone = true
    emit({ phase: 'icon', collapse: 1, opacity: 1, exit: 0 })
  }
  else {
    // Shot 1: full `[AppIcon] BugHQ` lockup dead center.
    emit({ phase: 'full', collapse: 0, opacity: 1, exit: 0 })
    // Shot 2: smooth 60fps wipe of `BugHQ` behind the AppIcon as the icon glides right to center.
    schedule(() => {
      if (fading)
        return
      emit({ phase: 'collapse', collapse: 0, opacity: 1, exit: 0 })
      runTween(
        collapseMs,
        p => emit({ phase: 'collapse', collapse: easeInOutCubic(p), opacity: 1, exit: 0 }),
        () => {
          collapseDone = true
          if (!fading)
            emit({ phase: 'icon', collapse: 1, opacity: 1, exit: 0 })
          maybeFinish()
        },
      )
    }, holdFullMs)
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

  // Guaranteed safety exit so slow/offline networks never trap the user on the splash screen.
  schedule(() => {
    collapseDone = true
    dataReady = true
    minElapsed = true
    beginFade()
  }, Math.max(0, maxMs - (Date.now() - startedAt)))

  return () => {
    cancelled = true
    for (const id of timers)
      clearTimeout(id)
    for (const id of intervals)
      clearInterval(id)
  }
}
