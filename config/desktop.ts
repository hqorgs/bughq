import type { DesktopConfig } from '@stacksjs/types'
import process from 'node:process'

const envVars = typeof Bun !== 'undefined' ? Bun.env : process.env

/**
 * BugHQ native desktop application (Craft + STX).
 *
 * - `macos`: Pure native Craft AppKit host (`resources/native/desktop/Main.stx`)
 *   for Mac App Store & TestFlight (`org.bughq.app`).
 * - `webview`: Cross-platform Craft webview agent for Pantry & direct distribution.
 */
const config: DesktopConfig = {
  macos: {
    appName: 'BugHQ',
    bundleId: 'org.bughq.app',
    teamId: envVars.APPLE_TEAM_ID || '3JJRNQW6B7',
    version: envVars.MACOS_APP_VERSION || '1.0.0',
    buildNumber: envVars.APPLE_BUILD_NUMBER || '6',
    minimumSystemVersion: '13.0',
    category: 'public.app-category.developer-tools',
    url: envVars.BUGHQ_URL || 'https://bughq.org',
    nativeScreens: ['Main', 'Settings'],
    nativeScreensDir: 'resources/native/desktop',
    initialScreen: 'Main',
    ...(envVars.DESKTOP_DISTRIBUTION === 'app-store' || envVars.MACOS_NATIVE_AGENT === '0'
      ? {}
      : {
          agent: {
            entry: 'app/Desktop/NativeAgent.ts',
            appRoutes: false,
            port: 47901,
          },
        }),
    urlSchemes: ['bughq'],
    updates: {
      feedUrl: 'https://bughq.org/api/updates',
      publicKeys: {
        main: 'ed25519-public:MCowBQYDK2VwAyEAfChxXHa_8XKS6tCGOYfywF6NHsYDsTnW-npqeu6QJvc',
      },
      channel: 'stable',
      disk: 'local',
      checkEveryHours: 12,
    },
    window: { width: 1180, height: 760, minWidth: 920, minHeight: 580, titlebarStyle: 'transparent', trafficLights: [18, 18] },
    icon: 'resources/desktop/icon.png',
    assets: { sidebar: 'resources/desktop/sidebar' },
    sandbox: true,
    privacy: {
      tracking: false,
      collectedDataTypes: [],
      accessedApiTypes: [
        {
          type: 'NSPrivacyAccessedAPICategoryUserDefaults',
          reasons: ['CA92.1'],
        },
      ],
    },
  },
  webview: {
    appName: 'BugHQ',
    appId: 'org.bughq.desktop',
    version: '1.0.0',
    description: 'Native error tracking, stack trace inspection, and issue triage dashboard for BugHQ.',
    homepage: 'https://bughq.org',
    icon: 'resources/desktop/icon.png',
    window: {
      title: 'BugHQ',
      width: 1280,
      height: 820,
      titlebarHidden: true,
      arguments: [
        '--frame-autosave', 'bughq-main',
        '--persistent-storage',
        '--no-web-chrome-controls',
        '--web-sidebar-material',
        '--web-sidebar-width', '224',
      ],
    },
    agent: {
      entry: 'app/Desktop/Agent.ts',
      views: 'resources/desktop',
    },
    urlSchemes: ['bughq'],
    updates: {
      feedUrl: 'https://bughq.org/api/updates',
      publicKeys: {
        main: 'ed25519-public:MCowBQYDK2VwAyEAfChxXHa_8XKS6tCGOYfywF6NHsYDsTnW-npqeu6QJvc',
      },
      channel: 'stable',
      disk: 'local',
      checkEveryHours: 12,
    },
    macos: {
      bundleId: 'org.bughq.desktop',
      minimumSystemVersion: '15.0',
      category: 'public.app-category.developer-tools',
    },
    linux: {
      categories: ['Development'],
    },
  },
}

export default config
