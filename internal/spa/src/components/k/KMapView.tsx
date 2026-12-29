import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePageView } from '@/lib/page-view'
import {
  fetchModelViews,
  listModelRecordsPage,
  listViewForModel,
  type ModelField,
  type ModelMap,
  type ModelMapLayer,
  type ModelRecord,
  type ModelView,
} from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { kRecordShellBodyClass, kRecordShellClass, kRecordShellHeaderClass } from '@/lib/styles/classes'
import { cn } from '@/lib/utils'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KMap, type KMapLayer, type KMapPoint } from './KMap'
import { buildMapPoints, resolveMapCenter } from './map-points'
import { resolveItemClick } from './k-collection-click'
import { useScreenRecordOptional } from './k-screen-record'

const MAP_LAYER_PAGE_SIZE = 100_000
const DEFAULT_MAP_HEIGHT = 'min(70vh, 48rem)'

type MapLayerState = {
  items: ModelRecord[]
  fields: ModelField[]
  loading: boolean
  error: string
}

const EMPTY_LAYER_STATE: MapLayerState = {
  items: [],
  fields: [],
  loading: true,
  error: '',
}

export type KMapViewProps = {
  app: string
  spec: ModelView
  className?: string
  /** `embedded` renders only the map (used inside KOverview). */
  chrome?: 'panel' | 'embedded'
  refreshToken?: number
  /** Toggle the layer legend panel (default true in panel chrome). */
  showLayerPanel?: boolean
}

function layerFieldKeys(layer: ModelMapLayer): string[] {
  const keys = [
    layer.latField,
    layer.lonField,
    layer.labelField ?? '',
    layer.titleField ?? '',
    ...(layer.popupFields ?? []),
  ]
  return [...new Set(keys.map((key) => key.trim()).filter(Boolean))]
}

async function fetchMapLayer(app: string, layer: ModelMapLayer): Promise<MapLayerState> {
  try {
    const views = await fetchModelViews(app)
    const view = listViewForModel(views, layer.model)
    const domain = layer.domain?.trim()
    const opts = domain
      ? { page: 1, pageSize: MAP_LAYER_PAGE_SIZE, domain, includeCount: false }
      : undefined
    const page = await listModelRecordsPage(
      app,
      layer.model,
      layerFieldKeys(layer),
      opts,
      layer.query?.trim() || view?.listQuery?.trim() || undefined,
    )
    return { items: page.items, fields: view?.fields ?? [], loading: false, error: '' }
  } catch (error) {
    return {
      items: [],
      fields: [],
      loading: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function useMapLayerData(
  app: string,
  layers: ModelMapLayer[],
  revisionKey: string,
): Record<string, MapLayerState> {
  const [states, setStates] = useState<Record<string, MapLayerState>>({})

  useEffect(() => {
    let cancelled = false

    setStates((prev) => {
      const next: Record<string, MapLayerState> = {}

      for (const layer of layers) {
        const previous = prev[layer.id]
        next[layer.id] = {
          items: previous?.items ?? [],
          fields: previous?.fields ?? [],
          loading: true,
          error: '',
        }
      }

      return next
    })

    void Promise.all(
      layers.map(async (layer) => [layer.id, await fetchMapLayer(app, layer)] as const),
    ).then((entries) => {
      if (cancelled) return

      setStates((prev) => {
        const next = { ...prev }

        for (const [id, state] of entries) {
          next[id] = state
        }

        return next
      })
    })

    return () => {
      cancelled = true
    }
  }, [app, layers, revisionKey])

  return states
}

/** Spec-driven map view: fetches each layer's records and renders KMap. */
export function KMapView({
  app,
  spec,
  className,
  chrome = 'panel',
  refreshToken,
  showLayerPanel,
}: KMapViewProps) {
  const i18n = getI18n()
  const { view: screenView } = usePageView()
  const screenRecord = useScreenRecordOptional()
  const mapSpec: ModelMap | null = spec.map ?? null
  const layerSpecs = useMemo(() => mapSpec?.layers ?? [], [mapSpec])
  const [refreshTick, setRefreshTick] = useState(0)
  const [catalogViews, setCatalogViews] = useState<ModelView[]>([])

  useEffect(() => {
    let cancelled = false

    void fetchModelViews(app)
      .then((views) => {
        if (!cancelled) setCatalogViews(views)
      })
      .catch(() => {
        /* layer loading reports spec/GraphQL errors */
      })

    return () => {
      cancelled = true
    }
  }, [app])

  const revisionKey = `${screenRecord?.dataRevision ?? 0}:${refreshTick}:${refreshToken ?? 0}`
  const states = useMapLayerData(app, layerSpecs, revisionKey)
  const modelByLayerId = useMemo(
    () => new Map(layerSpecs.map((layer) => [layer.id, layer.model])),
    [layerSpecs],
  )

  const layers = useMemo<KMapLayer[]>(
    () =>
      layerSpecs.map((layer) => {
        const state = states[layer.id] ?? EMPTY_LAYER_STATE

        return {
          id: layer.id,
          label: layer.label ?? layer.id,
          labelKey: layer.labelKey ?? undefined,
          color: layer.color ?? undefined,
          shape: layer.shape ?? undefined,
          visible: layer.visible !== false,
          loading: state.loading,
          error: state.error,
          points: buildMapPoints(layer, state.items as Record<string, unknown>[], state.fields),
        }
      }),
    [layerSpecs, states],
  )

  const heading = translateOr(
    i18n.t,
    [spec.labelKey ?? ''],
    spec.label?.trim() || humanizeLabel(spec.name),
  )
  const totalPoints = layers.reduce((sum, layer) => sum + layer.points.length, 0)
  const anyLoading = layers.some((layer) => layer.loading)

  const openPoint = useCallback(
    (point: KMapPoint, layer: KMapLayer) => {
      const recordId = String(point.data?.id ?? '').trim()
      const model = modelByLayerId.get(layer.id)

      if (!recordId || !model || !screenRecord) return

      const click = resolveItemClick({
        specItemForm: spec.itemForm,
        specItemOpen: spec.itemOpen,
        screenView: screenView || undefined,
        catalogViews,
      })

      if (click.action !== 'openForm') return

      screenRecord.openRecord(`${app}.${model}`, recordId, {
        view: click.formView,
        open: click.open,
        app,
      })
    },
    [app, catalogViews, modelByLayerId, screenRecord, screenView, spec.itemForm, spec.itemOpen],
  )

  if (!mapSpec || layerSpecs.length === 0) {
    const empty = (
      <p className="p-4 text-sm text-[var(--kg-danger)]">
        {translateOr(i18n.t, ['k.map.no_layers'], 'Map has no layers configured.')}
      </p>
    )
    return chrome === 'embedded' ? (
      <div className={cn('min-w-0', className)}>{empty}</div>
    ) : (
      <section className={cn(kRecordShellClass, className)}>{empty}</section>
    )
  }

  const map = (
    <KMap
      layers={layers}
      center={resolveMapCenter(mapSpec.center)}
      zoom={mapSpec.zoom ?? undefined}
      height={mapSpec.height?.trim() || DEFAULT_MAP_HEIGHT}
      tileUrl={mapSpec.tileUrl ?? undefined}
      attribution={mapSpec.attribution ?? undefined}
      showLayerPanel={showLayerPanel}
      persistenceKey={`map:${app}:${spec.name}`}
      onPointClick={openPoint}
    />
  )

  if (chrome === 'embedded') {
    return <div className={cn('min-w-0', className)}>{map}</div>
  }

  return (
    <section className={cn(kRecordShellClass, className)}>
      <header className={cn(kRecordShellHeaderClass, 'kg-collection-header')}>
        <KDataRefreshButton
          onClick={() => setRefreshTick((tick) => tick + 1)}
          loading={anyLoading}
        />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
          {heading}
        </h2>
        <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-muted)]">
          {totalPoints}
        </span>
      </header>
      <div className={kRecordShellBodyClass}>{map}</div>
    </section>
  )
}
