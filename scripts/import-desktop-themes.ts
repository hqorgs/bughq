// Refresh the compact, standalone palette catalog from the installed Rex design tokens.
// Only the semantic Display P3 channels used by BugHQ ship in the native bundle.
import { readFileSync, writeFileSync } from 'node:fs'

const source = '/Applications/Rex.app/Contents/Resources/SuperUI_SuperDesignTokens.bundle/Contents/Resources/themes.json'
const roles = [
  'terminalBackground', 'surfaceSubtle', 'surfaceRaised', 'strokeSubtle', 'stroke', 'controlHover', 'controlPressed',
  'content', 'contentSecondary', 'accent', 'accentSolid', 'accentOnSolid', 'accentContainer',
  'danger', 'dangerContainer', 'success', 'successContainer', 'warning', 'warningContainer',
] as const

interface SourceTheme {
  id: string
  name: string
  appearance: 'light' | 'dark'
  semantic: Record<string, { colorSpace: string, red: number, green: number, blue: number, alpha: number }>
}

const themes: SourceTheme[] = JSON.parse(readFileSync(source, 'utf8'))
const palettes = themes.map(({ id, name, appearance, semantic }) => {
  const entries = roles.map((role) => {
    const color = semantic[role]
    if (color?.colorSpace !== 'display-p3' || ![color.red, color.green, color.blue, color.alpha].every(Number.isFinite))
      throw new Error(`Invalid Display P3 color for ${id}.${role}`)
    const { red, green, blue, alpha } = color
    return [role, `color(display-p3 ${red} ${green} ${blue}${alpha === 1 ? '' : ` / ${alpha}`})`]
  })
  return { id, name, appearance, ...Object.fromEntries(entries) }
})
writeFileSync(new URL('../resources/native/desktop/palettes.json', import.meta.url), `${JSON.stringify(palettes, null, 2)}\n`)
