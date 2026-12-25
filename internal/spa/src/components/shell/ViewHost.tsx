import { useEffect, useMemo, useState } from 'react'
import { Progress } from '@/components/ui/progress'
import { I18nProvider } from '@/lib/I18nProvider'
import { contentAppForMenu } from '@/lib/spa-mount'
import { getMenuContext } from '@/lib/layout-context'
import type { MenuItem } from '@/lib/types'
import { ScreenRecordProvider, useScreenRecordOptional } from '@/components/k/k-screen-record'
import { PageChromeProvider } from '@/lib/page-chrome'
import { PageViewProvider } from '@/lib/page-view'
import { usePlacement } from '@/lib/placement'
import { SpecRevisionProvider } from '@/lib/spec-refresh'
import { resolveView } from '@/lib/views/registry'

type Props = {
  hostApp: string
  refreshRevision?: number
  onerror?: (message: string) => void
}

export function ViewHost({ hostApp, refreshRevision = 0, onerror }: Props) {
  const menu = getMenuContext()
  const { selection } = usePlacement()
  const [reportedError, setReportedError] = useState('')
  const placementKey = `${selection.companyId}|${selection.siteId}|${selection.projectId}`

  const item = menu.selected
  const contentApp = useMemo(() => {
    if (item) return contentAppForMenu(item, hostApp)
    return hostApp
  }, [item, hostApp])

  const ViewComponent = useMemo(() => {
    if (!contentApp) return null
    return resolveView({
      app: contentApp,
      view: item?.view || undefined,
      component: item?.component || undefined,
      model: item?.model || undefined,
    })
  }, [contentApp, item])

  const viewMountKey = useMemo(() => {
    if (!ViewComponent) return ''
    return `${contentApp}::${item?.view ?? ''}::${item?.component ?? ''}::${item?.model ?? ''}`
  }, [ViewComponent, contentApp, item])

  useEffect(() => {
    let message: string | null = null
    if (menu.error) message = menu.error
    else if (!menu.ready) message = null
    else if (menu.hasMenus && !menu.selected) message = null
    else if (!ViewComponent) message = missingViewMessage(contentApp, menu.selected)
    else message = ''

    if (message == null) return
    if (message === reportedError) return
    setReportedError(message)
    onerror?.(message)
  }, [menu.error, menu.ready, menu.hasMenus, menu.selected, ViewComponent, contentApp, reportedError, onerror])

  if (!menu.ready && !menu.error) {
    return (
      <div className="kg-view-host flex min-h-0 w-full min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      </div>
    )
  }

  return (
    <div className="kg-view-host flex min-h-0 w-full min-w-0 flex-1 flex-col">
      {viewMountKey && ViewComponent ? (
        <SpecRevisionProvider revision={refreshRevision}>
          <I18nProvider app={contentApp} key={viewMountKey}>
            <PageViewProvider app={contentApp} view={menu.selected?.view?.trim() || ''}>
              <ScreenRecordProvider key={placementKey}>
                <PageChromeProvider pageKey={`${contentApp}.${item?.view?.trim() || ''}`}>
                  <ViewComponent />
                </PageChromeProvider>
              </ScreenRecordProvider>
            </PageViewProvider>
          </I18nProvider>
        </SpecRevisionProvider>
      ) : null}
    </div>
  )
}

function missingViewMessage(app: string, item: MenuItem | null): string {
  if (item?.component) return `No component registered for ${item.component}`
  if (item?.view) return `No view ${app}.${item.view}`
  if (item?.model) return `No model page for ${app}.${item.model}`
  return `No default view for app ${app}`
}
