import type { ProfileSummary } from '../../app/Desktop/profiles'

export type DesktopProfile = ProfileSummary & { localPath?: string }

export interface DesktopConnectFlow {
  code: string
  host: string
  confirmCode?: string
  approveUrl: string
}

export interface DesktopUsageMeter {
  meter: string
  used: number
  limit: number | null
  period?: string
  state?: string
  upgradeUrl?: string
}

export interface DesktopSettingsResponse extends Partial<DesktopConnectFlow> {
  connected?: boolean
  error?: string
  status?: string
  url?: string
  project?: string
  projectName?: string
  siteId?: string
  siteName?: string
  appName?: string
  keyHint?: string
  profiles?: DesktopProfile[]
  activeProfileId?: string
}
