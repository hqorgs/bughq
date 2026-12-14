export interface BlogConfig {
  subdomain: string
  title: string
  description: string
  postsPerPage: number
  enableComments: boolean
  enableRss: boolean
  enableSitemap: boolean
  enableSearch: boolean
  social: {
    twitter?: string
    github?: string
  }
  theme: {
    primaryColor: string
    logo?: string
  }
}

const config: BlogConfig = {
  subdomain: 'blog',
  title: 'BugHQ Blog',
  description: 'Error tracking, release reliability, and production debugging notes from BugHQ.',
  postsPerPage: 10,
  enableComments: true,
  enableRss: true,
  enableSitemap: true,
  enableSearch: true,
  social: {
    twitter: 'bughq',
    github: 'hqorgs/bughq',
  },
  theme: {
    primaryColor: '#D7585E',
    logo: '/brand-mark.svg',
  },
}

export default config
