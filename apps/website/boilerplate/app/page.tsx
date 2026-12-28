import { SiteApp } from '@/components/SiteApp'

/**
 * Single runtime shell. Page/post/site definitions are fetched from the
 * KaizenGo GraphQL API in the browser, so the build needs no backend data.
 */
export default function HomePage() {
  return <SiteApp />
}
