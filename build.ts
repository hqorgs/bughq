import { generateStaticSite } from '@stacksjs/stx/ssg'

// Buddy discovers this entrypoint. Use the API so config/ui.ts controls HTML
// minification; the installed CLI supplies a default that overrides config.
const result = await generateStaticSite({
  pagesDir: 'resources/views',
  outputDir: 'dist',
})
if (result.failedCount > 0)
  throw new Error(`Static build failed for ${result.failedCount} page(s).`)
