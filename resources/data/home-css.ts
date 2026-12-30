/**
 * The marketing homepage's cinema-bento stylesheet.
 *
 * It follows the Rex-style playbook (stacks docs/guide/rex-style-marketing-
 * page.md) in BugHQ's palette: a red-horizon wallpaper split across the desktop
 * and phone panes, Space Grotesk for type, and light and dark tokens that
 * switch on exactly the rules the MARKETING sheet uses (dark by default,
 * light for a light system preference unless `data-theme="dark"`, and for an
 * explicit `data-theme="light"`).
 *
 * Every rule is scoped to a marketing page that holds `.home-bento`, which
 * only resources/views/index.stx renders, so the other marketing pages
 * are untouched. It is registered after MARKETING, so where the two meet (the
 * nav, the body) these rules win.
 *
 * Nothing here needs JavaScript: the tabs and the workflow accordion are
 * radio state, Play/Pause is a checkbox, the FAQ is <details>, and the
 * floating nav is a scroll timeline. Typed lines are highlighted on the server
 * (resources/data/highlight.ts) and revealed with clip-path plus steps().
 */
import { SYNTAX_DARK, syntaxVariables } from '@stacksjs/components'

/** The marketing group, narrowed to the page that renders the bento. */
export const HOME = 'html:has(meta[name="stx-layout-group"][content="marketing"]):has(.home-bento)'

/**
 * The tab and workflow ids. Each radio needs its own `:checked` selector, so
 * these must match resources/data/home.ts `integrationTabs` and
 * `workflowSteps`; tests/unit/marketing-rex-layout.test.ts holds them in step.
 */
export const HOME_TAB_IDS = ['stacks', 'browser', 'laravel', 'bun', 'native'] as const
export const HOME_STEP_IDS = ['install', 'release', 'sourcemaps', 'capture', 'alert', 'resolve'] as const

const DARK_TOKENS = `--bento-canvas: #070606;
  --bento-pane: #121011;
  --bento-pane-2: #1a1618;
  --bento-line: rgba(244, 238, 239, 0.07);
  --bento-ink: #f4eeef;
  --bento-muted: rgba(244, 238, 239, 0.66);
  --bento-soft: rgba(244, 238, 239, 0.06);
  --bento-soft-hover: rgba(244, 238, 239, 0.11);
  --bento-dot: rgba(244, 238, 239, 0.12);
  --pill-bg: #f4eeef;
  --pill-bg-hover: #ffffff;
  --pill-fg: #2a0d0c;
  --pill-disc: rgba(42, 13, 12, 0.1);
  --home-accent: #ee8a8f;`

const LIGHT_TOKENS = `--bento-canvas: #ebe5e6;
  --bento-pane: #fbf9f9;
  --bento-pane-2: #f3eeef;
  --bento-line: rgba(12, 11, 12, 0.08);
  --bento-ink: #0c0b0c;
  --bento-muted: rgba(12, 11, 12, 0.68);
  --bento-soft: rgba(12, 11, 12, 0.05);
  --bento-soft-hover: rgba(12, 11, 12, 0.09);
  --bento-dot: rgba(12, 11, 12, 0.14);
  --pill-bg: #a12d33;
  --pill-bg-hover: #8a262b;
  --pill-fg: #ffffff;
  --pill-disc: rgba(255, 255, 255, 0.18);
  --home-accent: #a12d33;
  --text-3: #675c5f;`

/** One `:checked` rule per tab: show its panel and invert its pill. */
function tabSelectors(): string {
  return HOME_TAB_IDS.map(id => `  #it-${id}:checked ~ .tabs-ui .tab-panel[data-tab="${id}"] { display: grid; }
  #it-${id}:checked ~ .tabs-ui label[for="it-${id}"] { background: var(--bento-ink); color: var(--bento-pane); border-color: transparent; }
  #it-${id}:focus-visible ~ .tabs-ui label[for="it-${id}"] { outline: 2px solid var(--home-accent); outline-offset: 2px; }`).join('\n')
}

/** One `:checked` rule per workflow step: open its detail and show its output on the stage. */
function workflowSelectors(): string {
  return HOME_STEP_IDS.map(id => `  #wf-${id}:checked ~ .wf-grid .wf-item[data-step="${id}"] { background: var(--bento-soft); }
  #wf-${id}:checked ~ .wf-grid .wf-item[data-step="${id}"] .wf-label { color: var(--bento-ink); }
  #wf-${id}:checked ~ .wf-grid .wf-item[data-step="${id}"] .wf-detail { display: block; }
  #wf-${id}:checked ~ .wf-grid .wf-out[data-step="${id}"] { display: block; }
  #wf-${id}:focus-visible ~ .wf-grid .wf-item[data-step="${id}"] .wf-label { outline: 2px solid var(--home-accent); outline-offset: -2px; border-radius: 12px; }`).join('\n')
}

export const HOME_CSS = `
@keyframes home-term-type {
  from { clip-path: inset(0 100% 0 0); }
  to { clip-path: inset(0 0 0 0); }
}
/* Text never fades: a half-transparent line fails a contrast check that
   samples mid-animation (Lighthouse did, at 3.58:1). Lines type with
   clip-path, values wipe, the mail card slides; colours stay solid. */
@keyframes home-term-line {
  from { transform: translateY(3px); }
  to { transform: none; }
}
@keyframes home-state-in {
  from { clip-path: inset(100% 0 0 0); }
  to { clip-path: inset(0 0 0 0); }
}
@keyframes home-state-out {
  from { clip-path: inset(0 0 0 0); }
  to { clip-path: inset(0 0 100% 0); }
}
@keyframes home-card-in {
  from { visibility: hidden; transform: translateY(14px) scale(0.97); }
  to { visibility: visible; transform: none; }
}
@keyframes home-pulse {
  0% { box-shadow: 0 0 0 0 rgba(255, 138, 143, 0.55); }
  70%, 100% { box-shadow: 0 0 0 7px rgba(255, 138, 143, 0); }
}
@keyframes home-nav-reveal {
  from { transform: translateY(-105%); opacity: 0; pointer-events: none; }
  to { transform: none; opacity: 1; pointer-events: auto; }
}

${HOME} {
  --pane-gap: 6px;
  --pane-radius: 14px;
  --pane-inset: clamp(1.5rem, 4.2vw, 4rem);
  --row-h: clamp(660px, calc(100svh - 2 * var(--pane-gap)), 940px);
  --wide: var(--sans);
  --term-bg: #0b0909;
  --term-line: rgba(244, 232, 234, 0.1);
  --term-text: #f1e9ea;
  --term-muted: rgba(232, 220, 222, 0.72);
  ${DARK_TOKENS}
}
@media (prefers-color-scheme: light) {
  ${HOME}:not([data-theme="dark"]) {
  ${LIGHT_TOKENS}
  }
}
${HOME}[data-theme="light"] {
  ${LIGHT_TOKENS}
}

${HOME} {
  body { background: var(--bento-canvas); }
  body::before { display: none; }
  .home-bento {
    width: 100%;
    max-width: 120rem;
    margin-inline: auto;
    padding: var(--pane-gap);
    display: flex;
    flex-direction: column;
    gap: var(--pane-gap);
    overflow-x: clip;
  }
  .bento-pane {
    position: relative;
    border-radius: var(--pane-radius);
    background: var(--bento-pane);
    border: 1px solid var(--bento-line);
    color: var(--bento-ink);
    overflow: clip;
  }
  .bento-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--pane-gap);
  }
  .home-band { padding: clamp(2rem, 5vw, 4.5rem) var(--pane-inset); }
  .home-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  /* Floating frosted nav: hidden while the masthead owns the viewport, and
     slid in by the page's own scroll position once you are past it. Desktop
     only, so the phone keeps its menu at the top. Without scroll timelines
     the nav stays sticky as on every other page, and keyboard focus inside
     it always brings it back. */
  @media (min-width: 1024px) and (prefers-reduced-motion: no-preference) {
    @supports (animation-timeline: scroll()) {
      .nav {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        z-index: 90;
        backdrop-filter: blur(20px) saturate(1.4);
        -webkit-backdrop-filter: blur(20px) saturate(1.4);
        animation: home-nav-reveal linear both;
        animation-timeline: scroll(root block);
        animation-range: 55svh 80svh;
      }
      .nav:focus-within {
        animation: none;
        transform: none;
        opacity: 1;
        pointer-events: auto;
      }
    }
  }

  /* Inline lead-in: a bright heading that runs on into a muted sentence. */
  .lead-group {
    max-width: 50rem;
    margin: 0;
    font-size: clamp(1.45rem, 2.3vw, 2.1rem);
    line-height: 1.18;
    letter-spacing: -0.03em;
  }
  .lead-group h2,
  .lead-group p {
    display: inline;
    margin: 0;
    font: inherit;
    font-family: var(--wide);
  }
  .lead-group h2 { color: var(--bento-ink); font-weight: 600; }
  .lead-group p { color: var(--bento-muted); font-weight: 450; }

  /* Pill buttons */
  .cta-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    height: 2.65rem;
    padding: 0 1.15rem;
    border-radius: 999px;
    font-size: 0.92rem;
    font-weight: 600;
    white-space: nowrap;
    text-decoration: none;
    transition: color var(--t-interactive, 150ms ease-in-out), background-color var(--t-interactive, 150ms ease-in-out), border-color var(--t-interactive, 150ms ease-in-out), box-shadow var(--t-interactive, 150ms ease-in-out), translate var(--t-interactive, 150ms ease-in-out), scale var(--t-interactive, 150ms ease-in-out);
  }
  .cta-pill:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 3px; }
  /* On the wallpaper the accent ring sits on its own darker shade (1.5:1), so
     the pills there take the pause button's light ring instead. */
  .hero-backdrop .cta-pill:focus-visible { outline-color: #f4eeef; }
  .cta-pill--primary { background: var(--pill-bg); color: var(--pill-fg); padding-right: 0.42rem; }
  .cta-pill--primary:hover { background: var(--pill-bg-hover); }
  .cta-pill-disc {
    display: inline-grid;
    place-items: center;
    width: 1.85rem;
    height: 1.85rem;
    border-radius: 999px;
    background: var(--pill-disc);
    transition: translate var(--t-interactive, 150ms ease-in-out), background-color var(--t-interactive, 150ms ease-in-out);
  }
  .cta-pill--ghost { background: var(--bento-soft); color: var(--bento-ink); border: 1px solid var(--bento-line); }
  .cta-pill--ghost:hover { background: var(--bento-soft-hover); }
  .cta-pill--on-wallpaper { background: rgba(20, 6, 6, 0.34); color: #f4eeef; border: 1px solid rgba(244, 238, 239, 0.28); }
  .cta-pill--on-wallpaper:hover { background: rgba(20, 6, 6, 0.52); }

  /* Syntax tokens. Outside a terminal they follow the page theme through the
     marketing sheet's --stx-syntax-* variables; a terminal pins the dark set. */
  .tok-com { color: var(--stx-syntax-comment); font-style: italic; }
  .tok-str { color: var(--stx-syntax-string); }
  .tok-prop { color: var(--stx-syntax-attribute); }
  .tok-op { color: var(--stx-syntax-operator); }
  .tok-tag { color: var(--stx-syntax-tag); }
  .tok-cmd { color: var(--stx-syntax-keyword); font-weight: 600; }
  .tok-fn { color: var(--stx-syntax-function); }
  .tok-flag { color: var(--stx-syntax-type); }
  .tok-num { color: var(--stx-syntax-numeric); }
  .tok-bool { color: var(--stx-syntax-constant); }

  /* ── Band 1: the masthead ─────────────────────────────────────────── */
  .home-hero {
    position: relative;
    display: grid;
    grid-template-columns: minmax(310px, 380px) minmax(0, 2.35fr) minmax(260px, 0.92fr);
    gap: var(--pane-gap);
    min-height: var(--row-h);
  }
  .hero-pause-input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .hero-pitch {
    display: flex;
    flex-direction: column;
    padding: clamp(1.5rem, 3vw, 2.25rem) clamp(1.5rem, 2.5vw, 2.25rem) clamp(2rem, 4vw, 3.5rem) clamp(1.5rem, 3.2vw, 3rem);
  }
  .hero-announcement {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.34rem 0.8rem;
    border-radius: 999px;
    background: var(--bento-soft);
    border: 1px solid var(--bento-line);
    color: var(--bento-muted);
    font-size: 0.8rem;
    font-weight: 550;
    text-decoration: none;
    transition: background-color var(--t-interactive), color var(--t-interactive);
  }
  .hero-announcement:hover { background: var(--bento-soft-hover); color: var(--bento-ink); }
  .hero-announcement:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 3px; }
  .hero-pitch-main {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin-top: auto;
    padding-top: 2.5rem;
  }
  .hero-mark {
    display: block;
    width: 64px;
    height: 64px;
    border-radius: 16px;
    box-shadow: 0 12px 28px -10px rgba(161, 45, 51, 0.6);
  }
  /* One run of text, broken into three lines by its width alone: the
     Lighthouse script and the release check match this exact sentence in
     the raw HTML (scripts/validate-release.ts, smoke-deployment.ts). */
  .home-title {
    max-width: 11ch;
    margin: 1.4rem 0 0;
    text-wrap: balance;
    color: var(--bento-ink);
    font-family: var(--wide);
    font-size: clamp(1.9rem, 2.4vw, 2.5rem);
    font-weight: 600;
    line-height: 1.08;
    letter-spacing: -0.035em;
  }
  .hero-lead { margin: 0.9rem 0 0; max-width: 21rem; color: var(--bento-muted); font-size: 0.95rem; line-height: 1.55; }
  .hero-ctas { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-top: 1.6rem; }
  .hero-snippet {
    margin: 1rem 0 0;
    display: block;
    max-width: 100%;
    padding: 0.5rem 0.7rem;
    border-radius: 10px;
    border: 1px solid var(--bento-line);
    background: var(--bento-pane-2);
    color: var(--bento-ink);
    font: 500 0.72rem/1.4 var(--mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hero-snippet code { font: inherit; }
  .hero-platforms-wrap { margin-top: 1.6rem; }
  .hero-platforms-label { margin: 0 0 0.55rem; color: var(--bento-muted); font-size: 0.78rem; font-weight: 550; }
  .hero-platforms {
    display: flex;
    align-items: center;
    gap: 1.05rem;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--bento-muted);
  }
  .hero-platforms li { display: inline-flex; font-size: 1.2rem; }

  /* One wallpaper, split across the desktop and phone panes so it reads as
     continuous across the 6px seam: BugHQ's red horizon into deep ink. */
  .hero-backdrop {
    border: 0;
    color: #f4eeef;
    background:
      radial-gradient(90% 80% at 82% 8%, rgba(238, 120, 126, 0.46), transparent 62%),
      radial-gradient(75% 70% at 12% 90%, rgba(251, 146, 60, 0.2), transparent 64%),
      linear-gradient(140deg, #a8323a 0%, #6e221f 46%, #1e0c0e 100%);
    /* A solid base under the gradient: contrast checks (validate-visual,
       axe) read background-color and ignore images, so without it text on
       the wallpaper is measured against whatever sits behind the card. */
    background-color: #6e221f;
  }
  .hero-desktop-card {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: clamp(0.9rem, 1.5vw, 1.45rem);
    padding-top: clamp(3.4rem, 5vw, 4rem);
  }
  .hero-phone-card {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: clamp(1.25rem, 2vw, 2rem);
    background:
      radial-gradient(95% 75% at 15% 18%, rgba(238, 120, 126, 0.4), transparent 62%),
      radial-gradient(85% 75% at 88% 84%, rgba(251, 146, 60, 0.18), transparent 64%),
      linear-gradient(150deg, #9a2d34 0%, #66201d 52%, #1e0c0e 100%);
    background-color: #66201d;
  }

  /* Play/Pause, top-right of the desktop pane, drives both panes. */
  .hero-pause-btn {
    position: absolute;
    top: clamp(0.9rem, 1.5vw, 1.45rem);
    right: clamp(0.9rem, 1.5vw, 1.45rem);
    z-index: 2;
    display: inline-flex;
    align-items: center;
    height: 2rem;
    padding: 0 0.8rem;
    border-radius: 999px;
    background: rgba(20, 6, 6, 0.44);
    color: #f4eeef;
    border: 1px solid rgba(244, 238, 239, 0.26);
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  .hero-pause-btn:hover { background: rgba(20, 6, 6, 0.62); }
  .hero-pause-btn span { display: inline-flex; align-items: center; gap: 0.4rem; }
  .hero-pause-btn .when-paused { display: none; }
  .hero-pause-input:checked ~ .hero-desktop-card .hero-pause-btn .when-playing { display: none; }
  .hero-pause-input:checked ~ .hero-desktop-card .hero-pause-btn .when-paused { display: inline-flex; }
  .hero-pause-input:focus-visible ~ .hero-desktop-card .hero-pause-btn { outline: 2px solid #f4eeef; outline-offset: 2px; }
  .hero-pause-input:checked ~ .hero-backdrop * { animation-play-state: paused; }

  /* The desktop window */
  .term-surface {
    ${syntaxVariables(SYNTAX_DARK, '').replace(/\n/g, ' ')}
    color: var(--term-text);
    background: var(--term-bg);
    border: 1px solid var(--term-line);
  }
  .hero-window {
    width: 100%;
    border-radius: 14px;
    box-shadow: 0 32px 70px -18px rgba(12, 3, 3, 0.7), 0 0 0 1px rgba(0, 0, 0, 0.3);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .hero-window-bar {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.62rem 0.9rem;
    border-bottom: 1px solid var(--term-line);
    color: var(--term-muted);
    font-size: 0.76rem;
  }
  .hero-window-bar img { width: 16px; height: 16px; border-radius: 4px; }
  .hero-window-title { color: var(--term-text); font-weight: 600; }
  .hero-window-live { margin-left: auto; display: inline-flex; align-items: center; gap: 0.4rem; }
  .live-pulse {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: #ff8a8f;
    box-shadow: 0 0 0 0 rgba(255, 138, 143, 0.55);
    animation: home-pulse 2s ease-out infinite;
  }
  .hero-window-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
    min-height: clamp(380px, 54svh, 580px);
  }
  .hero-pane { min-width: 0; padding: 0.95rem 1.05rem; }
  .hero-pane--stream { display: flex; flex-direction: column; }
  .stream-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.6rem;
    margin-top: auto;
    padding-top: 0.9rem;
    border-top: 1px solid var(--term-line);
  }
  .stream-stat { display: flex; flex-direction: column; gap: 0.15rem; min-width: 0; }
  .stream-stat-label { color: var(--term-muted); font: 600 0.66rem var(--sans); }
  .stream-stat-value { margin: 0; color: var(--term-text); font: 600 1.05rem/1.2 var(--mono); }
  .hero-pane-stack { display: grid; grid-template-rows: minmax(0, 1fr) auto; border-left: 1px solid var(--term-line); min-width: 0; }
  .hero-pane-stack .hero-pane + .hero-pane { border-top: 1px solid var(--term-line); }
  .hero-pane-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
    color: var(--term-muted);
    font-size: 0.72rem;
    font-weight: 600;
  }
  .term-body { display: flex; flex-direction: column; gap: 0.18rem; font: 0.78rem/1.7 var(--mono); }

  /* Event rows: verb, target, result badge, tail. */
  .evt {
    display: grid;
    grid-template-columns: 7.4ch minmax(0, 1fr) auto 6ch;
    gap: 0.6rem;
    align-items: center;
    white-space: nowrap;
  }
  .evt-verb { color: var(--term-muted); font-weight: 600; }
  .evt-target { overflow: hidden; text-overflow: ellipsis; }
  .evt-time { color: var(--term-muted); text-align: right; }
  .evt-badge {
    padding: 0 0.45rem;
    border-radius: 6px;
    font-size: 0.68rem;
    font-weight: 650;
    line-height: 1.6;
  }
  .evt-badge--ok { background: rgba(74, 222, 128, 0.15); color: #9cf0b8; }
  .evt-badge--info { background: rgba(147, 197, 253, 0.16); color: #bcd8fd; }
  .evt-badge--warn { background: rgba(251, 191, 36, 0.15); color: #fcd34d; }
  .evt-badge--error { background: rgba(255, 120, 126, 0.18); color: #ffb3b6; }

  /* The issue pane: title, count, the frame and its status. */
  .issue-title { margin: 0; color: var(--term-text); font: 600 1.02rem/1.25 var(--wide); letter-spacing: -0.02em; }
  .issue-msg { margin: 0.25rem 0 0; color: var(--term-muted); font: 0.76rem/1.5 var(--mono); }
  .issue-meta { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.7rem; color: var(--term-muted); font-size: 0.74rem; font-weight: 600; }
  .issue-frame {
    margin-top: 0.85rem;
    padding: 0.55rem 0.7rem;
    border-radius: 10px;
    border: 1px solid var(--term-line);
    background: rgba(255, 255, 255, 0.03);
    font: 0.78rem/1.6 var(--mono);
  }
  .issue-frame .frame-label { display: block; color: var(--term-muted); font: 600 0.66rem var(--sans); margin-bottom: 0.15rem; }
  .issue-frame .frame-fn { color: var(--stx-syntax-function); }
  .issue-frame .frame-loc { color: #ffb3b6; }
  .issue-frame .frame-loc .state--final { color: #9cf0b8; }
  .status-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.05rem 0.5rem;
    border-radius: 999px;
    font: 650 0.68rem/1.6 var(--sans);
    white-space: nowrap;
    justify-self: start;
  }
  .status-badge--error { background: rgba(255, 120, 126, 0.18); color: #ffb3b6; }
  .status-badge--ok { background: rgba(74, 222, 128, 0.15); color: #9cf0b8; }
  .status-badge--muted { background: rgba(244, 238, 239, 0.1); color: var(--term-muted); }

  .hero-crumb-head { display: block; margin-top: 0.95rem; color: var(--term-muted); font: 600 0.66rem var(--sans); }
  .hero-crumbs { margin-top: 0.3rem; }
  .hero-crumb { display: grid; grid-template-columns: 5.5ch minmax(0, 1fr); gap: 0.5rem; white-space: nowrap; }
  .hero-crumb-kind { color: var(--term-muted); }
  .hero-crumb-text { overflow: hidden; text-overflow: ellipsis; }

  /* The code frame and its fix, one diff line at a time. */
  .diff-line { display: block; white-space: pre; border-radius: 4px; padding-right: 0.4rem; }
  .diff-line--del { background: rgba(255, 120, 126, 0.12); }
  .diff-line--add { background: rgba(74, 222, 128, 0.12); }
  .diff-sign { display: inline-block; width: 1.4ch; margin-right: 0.4ch; text-align: center; color: var(--term-muted); }
  .diff-sign--del { color: #ffb3b6; }
  .diff-sign--add { color: #9cf0b8; }

  /* Typing: the full line is in the DOM from the first frame, so nothing
     shifts. clip-path slides over nested token spans without splitting them.
     The resting style is the finished line and the fill is backwards only:
     Chrome can end a steps() run one step short, and a forwards fill would
     freeze that last character clipped. */
  .typed {
    animation:
      home-term-line 240ms cubic-bezier(0.16, 1, 0.3, 1) var(--delay, 0ms) backwards,
      home-term-type var(--dur, 720ms) steps(var(--chars, 24), end) var(--delay, 0ms) backwards;
  }

  /* A value that changes over time: every state sits in one grid cell and
     fades in at --in, and every state but the last fades out at --out. */
  .state-stack { display: inline-grid; }
  .state-stack > .state {
    grid-area: 1 / 1;
    clip-path: inset(0 0 100% 0);
    animation: home-state-in 180ms ease var(--in, 0ms) both, home-state-out 180ms ease var(--out, 0ms) forwards;
  }
  .state-stack > .state--final { animation: home-state-in 180ms ease var(--in, 0ms) both; }

  /* The phone: the dashboard in a mobile browser, on the same clock. */
  .hero-phone {
    position: relative;
    width: min(100%, 288px);
    aspect-ratio: 9 / 19.2;
    max-height: calc(var(--row-h) - 4rem);
    padding: 10px;
    border-radius: 46px;
    background: #0b0909;
    box-shadow: 0 30px 70px -20px rgba(12, 3, 3, 0.72), inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .hero-phone-screen {
    position: relative;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
    padding: 2.5rem 0.95rem 1rem;
    border-radius: 36px;
    background: #f7f3f4;
    color: #0c0b0c;
    overflow: hidden;
  }
  .hero-phone-island {
    position: absolute;
    top: 0.62rem;
    left: 50%;
    width: 86px;
    height: 25px;
    border-radius: 999px;
    background: #0b0909;
    transform: translateX(-50%);
  }
  .phone-url { margin: 0; color: rgba(12, 11, 12, 0.7); font-size: 0.66rem; text-align: center; }
  .phone-site { display: flex; align-items: center; justify-content: space-between; margin: 0; font: 600 0.95rem/1.2 var(--wide); letter-spacing: -0.02em; }
  .phone-live { display: inline-flex; align-items: center; gap: 0.35rem; color: #a12d33; font: 650 0.66rem var(--sans); letter-spacing: 0; }
  .phone-issues { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.4rem; }
  .phone-issue {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.15rem 0.5rem;
    padding: 0.55rem 0.65rem;
    border-radius: 12px;
    background: #ffffff;
    border: 1px solid rgba(12, 11, 12, 0.08);
  }
  .phone-issue-title { font: 650 0.7rem/1.3 var(--sans); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .phone-issue-where { grid-column: 1; color: rgba(12, 11, 12, 0.68); font: 0.62rem var(--mono); }
  .phone-issue-count { grid-column: 2; grid-row: 1; justify-self: end; color: rgba(12, 11, 12, 0.74); font: 650 0.68rem var(--mono); }
  .phone-issue .status-badge { grid-column: 2; grid-row: 2; justify-self: end; font-size: 0.6rem; }
  .phone-issue .status-badge--error { background: rgba(161, 45, 51, 0.1); color: #8a262b; }
  .phone-issue .status-badge--ok { background: rgba(22, 128, 61, 0.1); color: #166534; }
  .phone-issue .status-badge--muted { background: rgba(12, 11, 12, 0.06); color: rgba(12, 11, 12, 0.66); }
  .phone-mail {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.6rem 0.7rem;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.96);
    border: 1px solid rgba(12, 11, 12, 0.1);
    box-shadow: 0 10px 24px -12px rgba(12, 3, 3, 0.4);
    animation: home-card-in 320ms cubic-bezier(0.16, 1, 0.3, 1) var(--in, 0ms) both;
  }
  .phone-mail-from { display: flex; align-items: center; gap: 0.35rem; color: rgba(12, 11, 12, 0.7); font-size: 0.6rem; font-weight: 650; }
  .phone-mail-title { font-size: 0.72rem; font-weight: 650; white-space: nowrap; }
  .phone-mail-body { color: rgba(12, 11, 12, 0.76); font-size: 0.7rem; white-space: nowrap; }

  /* ── Bands below the masthead ─────────────────────────────────────── */
  .band-head { margin-bottom: clamp(1.5rem, 3vw, 2.5rem); }
  .term-card { border-radius: 14px; overflow: hidden; }
  /* Code keeps its lines: a narrow card scrolls sideways instead of wrapping.
     Each line is as wide as its text, so the typing clip-path reveals all of it. */
  .term-card .term-scroll { overflow-x: auto; }
  .term-card .term-scroll > .typed { white-space: pre; width: max-content; min-width: 100%; }
  .term-card .term-scroll:focus-visible { outline: 2px solid var(--home-accent); outline-offset: -2px; }
  .term-card-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.62rem 0.95rem;
    border-bottom: 1px solid var(--term-line);
    color: var(--term-muted);
    font-size: 0.74rem;
    font-weight: 600;
  }
  .term-card .term-body { padding: 1rem 1.05rem 1.2rem; min-height: 12.5rem; }
  .term-card .term-body > span { white-space: pre; min-height: 1.7em; }

  /* Integration tabs: five radios before the UI they drive. */
  .tab-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .tab-list {
    display: flex;
    gap: 0.45rem;
    overflow-x: auto;
    scrollbar-width: none;
    padding: 0.2rem;
    margin: -0.2rem;
  }
  .tab-list::-webkit-scrollbar { display: none; }
  .tab-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    flex: none;
    height: 2.35rem;
    padding: 0 0.95rem;
    border-radius: 999px;
    border: 1px solid var(--bento-line);
    background: var(--bento-soft);
    color: var(--bento-muted);
    font-size: 0.86rem;
    font-weight: 600;
    cursor: pointer;
  }
  .tab-pill:hover { color: var(--bento-ink); background: var(--bento-soft-hover); }
  .tab-panel {
    display: none;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: clamp(1.5rem, 3vw, 3rem);
    align-items: center;
    margin-top: 1.75rem;
  }
  .tab-copy h3 {
    margin: 0;
    font: 600 clamp(1.2rem, 1.6vw, 1.45rem)/1.2 var(--wide);
    letter-spacing: -0.02em;
    color: var(--bento-ink);
  }
  .tab-copy > p { margin: 0.75rem 0 0; color: var(--bento-muted); line-height: 1.6; max-width: 34rem; }
  .tab-points { margin: 1.2rem 0 0; padding: 0; list-style: none; display: grid; gap: 0.55rem; }
  .tab-points li { display: flex; align-items: center; gap: 0.55rem; color: var(--bento-ink); font-size: 0.93rem; }
  .tab-points i { color: var(--home-accent); flex: none; }
  .text-link {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin-top: 1.4rem;
    color: var(--home-accent);
    font-weight: 600;
    font-size: 0.92rem;
    text-decoration: none;
  }
  .text-link:hover { text-decoration: underline; text-underline-offset: 4px; }
  .text-link:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 3px; border-radius: 4px; }
${tabSelectors()}

  /* The six-step workflow: radios drive the list and the stage together. */
  .wf-grid {
    display: grid;
    grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
    border-top: 1px solid var(--bento-line);
  }
  .wf-list { display: flex; flex-direction: column; gap: 0.25rem; padding: clamp(1.25rem, 3vw, 2.5rem) var(--pane-inset); }
  .wf-item { border-radius: 12px; }
  .wf-label {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    padding: 0.85rem 0.95rem;
    cursor: pointer;
    color: var(--bento-muted);
    font-weight: 600;
  }
  .wf-num { font: 600 0.76rem var(--mono); color: var(--bento-muted); }
  .wf-title { font-size: 1rem; }
  .wf-detail { display: none; padding: 0 0.95rem 1rem 3.05rem; }
  .wf-detail p { margin: 0; color: var(--bento-muted); line-height: 1.55; font-size: 0.93rem; }
  .wf-command {
    display: block;
    margin-top: 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: 10px;
    background: var(--bento-pane-2);
    border: 1px solid var(--bento-line);
    font: 0.76rem/1.5 var(--mono);
    color: var(--bento-ink);
    overflow-x: auto;
    white-space: nowrap;
  }
  .wf-stage {
    display: grid;
    place-items: center;
    padding: clamp(1.25rem, 3vw, 2.5rem);
    background-color: var(--bento-pane-2);
    background-image: radial-gradient(circle, var(--bento-dot) 1px, transparent 1.2px);
    background-size: 18px 18px;
    border-left: 1px solid var(--bento-line);
  }
  .wf-out { display: none; width: min(100%, 34rem); }
  .wf-out .term-card .term-body { min-height: 9.5rem; }
${workflowSelectors()}

  /* Pillars: eight quiet cells, four across. */
  .pillar-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: clamp(1.75rem, 3vw, 2.75rem) clamp(1.25rem, 2.5vw, 2.5rem);
  }
  .pillar {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    color: inherit;
    text-decoration: none;
    border-radius: 10px;
  }
  .pillar:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 6px; }
  .pillar i { font-size: 1.5rem; color: var(--home-accent); }
  .pillar h3 { margin: 0.35rem 0 0; font: 600 1.02rem/1.25 var(--wide); color: var(--bento-ink); }
  .pillar p { margin: 0; color: var(--bento-muted); font-size: 0.92rem; line-height: 1.5; }
  .pillar:hover h3 { color: var(--home-accent); }

  /* FAQ and the closing call to action */
  .faq-stack { display: flex; flex-direction: column; margin-top: 1.5rem; }
  .faq-stack details { border-top: 1px solid var(--bento-line); }
  .faq-stack details:last-child { border-bottom: 1px solid var(--bento-line); }
  .faq-stack summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 0;
    cursor: pointer;
    list-style: none;
    font-weight: 600;
    color: var(--bento-ink);
  }
  .faq-stack summary::-webkit-details-marker { display: none; }
  .faq-stack summary i { flex: none; color: var(--bento-muted); transition: transform var(--t-interactive); }
  .faq-stack details[open] summary i { transform: rotate(45deg); }
  .faq-stack summary:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 2px; border-radius: 6px; }
  .faq-stack details p { margin: 0 0 1.1rem; color: var(--bento-muted); line-height: 1.6; max-width: 40rem; }
  .cta-card {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 1.25rem;
    min-height: 22rem;
    padding: clamp(1.75rem, 4vw, 3.25rem);
  }
  .cta-card h2 { margin: 0; font: 600 clamp(1.7rem, 2.8vw, 2.5rem)/1.1 var(--wide); letter-spacing: -0.035em; color: #f8f2f3; }
  .cta-card p { margin: 0; color: rgba(248, 242, 243, 0.88); max-width: 28rem; line-height: 1.55; }
  .cta-card .hero-ctas { margin-top: 0.25rem; }
  .cta-card .cta-pill--primary { background: #f4eeef; color: #2a0d0c; }
  .cta-card .cta-pill--primary .cta-pill-disc { background: rgba(42, 13, 12, 0.1); }

  /* ── Responsive collapse ──────────────────────────────────────────── */
  /* The two bands full of typed lines skip rendering until they near the
     viewport, so they cost nothing on first paint. Only these two: a skipped
     subtree also freezes CSS transitions, which statushq found leaves a
     pill's colour mid-way after a theme switch. */
  #features, #how {
    content-visibility: auto;
    contain-intrinsic-size: auto 720px;
  }

  @media (max-width: 1180px) {
    .home-hero { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    /* Stacked, the desktop and phone panes start below the first screen. */
    .hero-desktop-card, .hero-phone-card {
      content-visibility: auto;
      contain-intrinsic-size: auto 640px;
    }
    .hero-pitch { grid-column: 1 / -1; min-height: 0; }
    .hero-pitch-main { padding-top: 1.5rem; }
    .hero-desktop-card { grid-column: 1 / -1; }
    .hero-phone-card { grid-column: 1 / -1; }
    .pillar-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 896px) {
    .bento-pair, .wf-grid, .tab-panel { grid-template-columns: minmax(0, 1fr); }
    .hero-window-grid { grid-template-columns: minmax(0, 1fr); min-height: 0; }
    .hero-pane-stack { border-left: 0; border-top: 1px solid var(--term-line); }
    .wf-stage { border-left: 0; border-top: 1px solid var(--bento-line); }
    .tab-panel { align-items: start; }
  }
  @media (max-width: 640px) {
    .home-bento { --pane-inset: 1.25rem; }
    .home-title { font-size: 2rem; }
    .term-body { font-size: 0.72rem; }
    .evt { grid-template-columns: 7.4ch minmax(0, 1fr) auto; gap: 0.45rem; }
    .evt-time { display: none; }
    .pillar-grid { grid-template-columns: minmax(0, 1fr); }
    .term-card .term-body > span { white-space: pre-wrap; word-break: break-all; }
  }

  /* Reduced motion: the finished story, all at once, nothing moving. */
  @media (prefers-reduced-motion: reduce) {
    .typed {
      animation: none;
      opacity: 1;
      transform: none;
      clip-path: none;
    }
    .state-stack > .state { animation: none; clip-path: inset(0 0 100% 0); }
    .state-stack > .state--final { clip-path: none; }
    .phone-mail { animation: none; }
    .diff-line { animation: none; }
    .live-pulse { animation: none; }
    .hero-pause-btn { display: none; }
    .faq-stack summary i { transition: color var(--t-interactive, 150ms ease-in-out); }
  }

  /* Rex interaction: how the homepage's controls answer a pointer. Last in the
     scope so it wins over the rules above at equal specificity. Colours stay
     where they are; this adds depth, press and motion. Movement only runs
     when reduced motion is not asked for. */
  .cta-pill--primary:hover { box-shadow: 0 10px 24px -12px rgba(0, 0, 0, 0.55); }
  .cta-pill--ghost:hover { border-color: color-mix(in srgb, currentColor 30%, transparent); box-shadow: 0 8px 20px -14px rgba(0, 0, 0, 0.55); }
  .cta-pill--on-wallpaper:hover { border-color: rgba(255, 255, 255, 0.5); }
  .cta-pill:active { box-shadow: 0 2px 6px -4px rgba(0, 0, 0, 0.5); }
  .hero-pause-btn { transition: background-color var(--t-interactive, 150ms ease-in-out), border-color var(--t-interactive, 150ms ease-in-out), translate var(--t-interactive, 150ms ease-in-out), scale var(--t-interactive, 150ms ease-in-out); }
  .hero-pause-btn:hover { border-color: rgba(255, 255, 255, 0.46); }
  .tab-pill { transition: color var(--t-interactive, 150ms ease-in-out), background-color var(--t-interactive, 150ms ease-in-out), border-color var(--t-interactive, 150ms ease-in-out), scale var(--t-interactive, 150ms ease-in-out); }
  .tab-pill:hover { border-color: color-mix(in srgb, currentColor 24%, transparent); }
  .text-link {
    text-decoration-line: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 4px;
    text-decoration-color: transparent;
    transition: color var(--t-interactive, 150ms ease-in-out), text-decoration-color var(--t-interactive, 150ms ease-in-out), opacity var(--t-interactive, 150ms ease-in-out);
  }
  .text-link:hover { text-decoration-color: currentColor; }
  @media (prefers-reduced-motion: no-preference) {
    .cta-pill:hover { translate: 0 -1px; }
    .cta-pill:active { translate: 0 0; scale: 0.985; }
    .cta-pill:hover .cta-pill-disc { translate: 2px 0; }
    .hero-pause-btn:hover { translate: 0 -1px; }
    .hero-pause-btn:active, .tab-pill:active { translate: 0 0; scale: 0.97; }
  }
  .wf-label, .wf-num { transition: color var(--t-interactive, 150ms ease-in-out); }
  .wf-label:hover { color: var(--bento-ink); }
  .wf-label:hover .wf-num { color: var(--home-accent); }
  .faq-stack summary { transition: color var(--t-interactive, 150ms ease-in-out); }
  .faq-stack summary:hover, .faq-stack summary:hover i { color: var(--home-accent); }
  .faq-stack summary i { transition: transform var(--t-interactive, 150ms ease-in-out), color var(--t-interactive, 150ms ease-in-out); }
  .faq-more a { text-decoration-line: underline; text-decoration-thickness: 1px; text-decoration-color: transparent; transition: text-decoration-color var(--t-interactive, 150ms ease-in-out); }
  .faq-more a:hover { text-decoration-color: currentColor; }
}
`
