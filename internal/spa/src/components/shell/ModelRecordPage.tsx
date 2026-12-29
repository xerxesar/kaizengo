import { startTransition, useEffect, useRef, useState } from 'react'
import { KAppStatus, KCollection, KForm, KHistoryPanel, KOverview, KTable, KTasksPanel } from '@/k'
import { SpecLayout, SpecScreen, buildItemClickFromSpec } from '@/lib/page-view'
import type { KCollectionView } from '@/components/k/KCollection'
import { Progress } from '@/components/ui/progress'
import { getMenuContext } from '@/lib/layout-context'
import { fetchModelViews, type ModelView } from '@/lib/model-client'
import { contentAppForMenu } from '@/lib/spa-mount'
import { useSpecRevision } from '@/lib/spec-refresh'
import { useScreenRecordOptional } from '@/components/k/k-screen-record'

const collectionViews = new Set<KCollectionView>(['table', 'kanban', 'chart', 'pivot'])

/** List/form for a menu that names a model, or a dynamic `views:` entry. */
export function ModelRecordPage() {
  const menu = getMenuContext()
  const screenRecord = useScreenRecordOptional()
  const app = menu.selected ? contentAppForMenu(menu.selected, menu.app) : ''
  const viewName = menu.selected?.view?.trim()
  const model = menu.selected?.model?.trim()
  if (!app || (!model && !viewName)) return null
  if (viewName) {
    return (
      <>
        <SpecView app={app} name={viewName} />
        <KAppStatus app={app} />
      </>
    )
  }
  const modelRef = `${app}.${model}`
  const selected = screenRecord?.selectedId(modelRef) ?? ''
  if (selected) {
    return (
      <>
        <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
          <div className="kg-sticky-form min-w-0 flex-1">
            <KForm model={modelRef} />
          </div>
          <div className="flex w-full flex-col gap-4 lg:w-[21rem] lg:shrink-0">
            <KTasksPanel app={app} model={model} recordId={selected} />
            <KHistoryPanel app={app} model={model} recordId={selected} />
          </div>
        </div>
        <KAppStatus app={app} />
      </>
    )
  }
  return (
    <>
      <KTable model={modelRef} paginated searchable />
      <KAppStatus app={app} />
    </>
  )
}

function SpecView(props: { app: string; name: string }) {
  const [view, setView] = useState<ModelView | null>(null)
  const [error, setError] = useState('')
  const specRevision = useSpecRevision()
  const viewKeyRef = useRef('')

  useEffect(() => {
    let cancelled = false
    const key = `${props.app}\0${props.name}`
    const pageChanged = viewKeyRef.current !== key
    viewKeyRef.current = key
    setError('')
    if (pageChanged) setView(null)
    fetchModelViews(props.app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((item) => item.name === props.name) ?? null
        if (!found) setError(`No view ${props.app}.${props.name}`)
        startTransition(() => setView(found))
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [props.app, props.name, specRevision])

  if (error) return <p className="text-sm text-[var(--kg-danger)]">{error}</p>
  if (!view) {
    return (
      <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
        <Progress indeterminate className="w-48 max-w-full" />
      </div>
    )
  }
  if (view.kind === 'screen' && view.layout) {
    const componentIds = view.components ?? []
    if (componentIds.length === 1) {
      return <SpecScreen id={componentIds[0]} />
    }
    return <SpecLayout />
  }
  const modelRef = `${props.app}.${view.model}`
  if (view.kind === 'overview') {
    return <KOverview app={props.app} spec={view} />
  }
  if (view.kind === 'form') {
    return (
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
        <div className="kg-sticky-form min-w-0 flex-1">
          <KForm model={modelRef} view={view.name} />
        </div>
        <div className="flex w-full flex-col gap-4 lg:w-[21rem] lg:shrink-0">
          <KTasksPanel app={props.app} model={view.model} parentModelRef={modelRef} />
          <KHistoryPanel app={props.app} model={view.model} parentModelRef={modelRef} />
        </div>
      </div>
    )
  }
  const views = (view.views ?? []).filter((item): item is KCollectionView =>
    collectionViews.has(item as KCollectionView),
  )
  const preferred = collectionViews.has(view.defaultView as KCollectionView)
    ? (view.defaultView as KCollectionView)
    : undefined
  const itemClick = buildItemClickFromSpec(view)
  const groupBy = view.groupBy?.[0]
  return (
    <KCollection
      model={modelRef}
      screen={view.name}
      paginated
      searchable
      views={views.length ? views : undefined}
      defaultView={preferred}
      groupByField={groupBy}
      itemClick={itemClick.click}
      itemOpen={itemClick.open}
    />
  )
}
