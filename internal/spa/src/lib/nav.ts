/** Catalog entry from GET /api/apps */
export type NavEntry = {
  id: string
  title: string
  titleKey?: string
  summary?: string
  route: string
  icon?: string
  color?: string
  categories?: string[]
  order?: number
}
