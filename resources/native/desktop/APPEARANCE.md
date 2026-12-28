# Appearance: how BugHQ uses the shared Rex themes

BugHQ keeps no palette of its own. The 41 Rex themes (14 light, 27 dark) and every colour drawn from them come from `@stacksjs/stx/native/desktop`. This folder holds only what is BugHQ's: the default pair, the crimson brand, the sidebar page glyphs and where choices are stored.

## Where things live

| What | Where | Owned by |
|---|---|---|
| The 41 palettes, `paletteFor`, `themeOptions`, `themeSwatches` | `@stacksjs/stx/native/desktop` (generated from Rex's own `themes.json`) | stx |
| Surfaces, selection pill, text and status colours (`createDesktopTheme`, `createDesktopSurfaceTheme`) | `@stacksjs/stx/native/desktop` | stx |
| Saved choices, window sync, the Interface options (`createDesktopAppearance`, `createDesktopInterface`) | `@stacksjs/stx/native/desktop` | stx |
| Default pair, crimson badge and accent, page glyphs, storage prefix | `appearance.ts` | BugHQ |
| Craft storage and cross-window messages | `../desktop-sync.ts` | BugHQ |
| The same catalog on the web dashboard, with the same default pair | `app/Support/web-theme.ts` | BugHQ |

`appearance.ts` passes BugHQ's few choices to `createDesktopAppearance` and re-exports what the screens use. `Main.stx` and `Settings.stx` import from `./appearance` and never from a palette file.

## Taking an update

A new or corrected theme arrives with an stx bump. Nothing in BugHQ has to change: `themeOptions` lists it, the Themes pane shows it, and saved choices keep working. The checks that catch a bad update:

- `tests/unit/desktop-appearance.test.ts` checks that BugHQ offers exactly the stx catalog, that every theme renders, and that body text, the selection, the primary button and status colours reach WCAG AA in all 41 themes.
- It also checks the saved-choice rules below.
- `tests/unit/web-theme.test.ts` keeps the web dashboard on the same catalog and default pair.

## Choices and defaults

- Each scheme's choice is saved separately (`bughq.desktop.theme.light` and `.dark`), so switching macOS between light and dark restores what was picked for each.
- An id that is unknown or retired, or that belongs to the other scheme, falls back to that scheme's default. Nothing is reset and nothing flashes.
- A change is posted to the other open windows (`bughq:theme`), and each window applies it through `lookFromMessage`.
- The defaults are Ivory Gallery (with BugHQ's crimson in place of its blue accent) and Oxblood Library.

## Another HQ app adopting this

Copy the shape of `appearance.ts`, not its values: your own `storagePrefix`, your default pair, your brand badge. Never copy palette values into the app. If a colour is wrong in every app, fix it in stx. Known open item: the faded caption and sidebar label colours stx derives fall short of 4.5:1 in many palettes (stacksjs/stx#2368).
