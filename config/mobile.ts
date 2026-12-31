import type { MobileConfig } from '@stacksjs/types'
import process from 'node:process'

const envVars = typeof Bun !== 'undefined' ? Bun.env : process.env
const mobileUrl = (envVars.MOBILE_URL || '').trim() || 'https://bughq.org'

const nativeScreens = {
  '/': 'Issues',
  '/quotas': 'Quotas',
  '/settings': 'Settings',
} as const

const tabs = [
  { id: '/', title: 'Issues', symbol: 'ladybug.fill' },
  { id: '/quotas', title: 'Quotas', symbol: 'gauge.with.dots.needle.67percent' },
  { id: '/settings', title: 'Settings', symbol: 'gearshape.fill' },
]

// The system launches on the same backdrop as the native wordmark.
const launchSplash = {
  logo: 'resources/desktop/launch-logo.png',
  accent: '#be353e',
  size: 82,
  shape: 'none',
} as const

export default {
  ios: {
    appName: 'BugHQ',
    bundleId: envVars.IOS_BUNDLE_ID || 'org.bughq.app',
    version: envVars.IOS_APP_VERSION || '1.0.0',
    buildNumber: envVars.IOS_BUILD_NUMBER || '6',
    deploymentTarget: '16.0',
    teamId: envVars.APPLE_TEAM_ID || '3JJRNQW6B7',
    testFlightGroups: ['Team'],
    renderer: 'native',
    nativeScreensDir: 'resources/native/mobile',
    nativeScreens,
    tabs,
    url: mobileUrl,
    appearance: 'system',
    darkMode: true,
    backgroundColor: '#fff8f7',
    backgroundColorDark: '#1e0e13',
    tintColor: '#D7585E',
    appIcon: 'resources/desktop/icon-phone.png',
    splash: launchSplash,
    orientations: ['portrait', 'portrait-upside-down', 'landscape-left', 'landscape-right'],
    urlSchemes: ['bughq'],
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
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      deepLinks: true,
    },
  },
  android: {
    appName: 'BugHQ',
    packageName: envVars.ANDROID_PACKAGE_NAME || 'org.bughq.app',
    version: envVars.ANDROID_APP_VERSION || '1.0.0',
    versionCode: Number(envVars.ANDROID_VERSION_CODE || '6') || 6,
    minSdk: 26,
    targetSdk: 35,
    renderer: 'native',
    nativeScreensDir: 'resources/native/mobile',
    nativeScreens,
    tabs,
    url: mobileUrl,
    appearance: 'system',
    darkMode: true,
    backgroundColor: '#fff8f7',
    backgroundColorDark: '#1e0e13',
    appIcon: 'resources/desktop/icon-phone.png',
    splash: launchSplash,
    urlSchemes: ['bughq'],
    capabilities: {
      haptics: true,
      share: true,
      secureStorage: true,
      clipboard: true,
      deepLinks: true,
    },
  },
} satisfies MobileConfig
