import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { GripVertical, Layers, Pencil, RotateCcw, Trash2, Upload, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import type { KMapLayer } from './KMap'
import { normalizeHexColor } from './map-colors'
import { MAP_POINT_SCALE_MAX, MAP_POINT_SCALE_MIN } from './map-url'
import { humanizeLabel } from '@/lib/labels'
import { MAP_SHAPES, markerShapeSvg, normalizeShape, type KMapShape } from './map-shapes'

const LEGEND_DEFAULT_WIDTH = 224
const LEGEND_MIN_WIDTH = 180
const LEGEND_MAX_WIDTH = 560
const LEGEND_MIN_HEIGHT = 120
const LEGEND_MAX_HEIGHT = 720
const LEGEND_STORAGE_PREFIX = 'kaizengo:map-legend:'
const INDENT_PX = 12
const ACCEPTED_IMPORT =
  '.geojson,.json,.csv,application/geo+json,text/csv,image/png,image/jpeg,image/webp,image/gif'

export type MapLegendEntry = {
  layer: KMapLayer
  color: string
  shape: KMapShape
  label: string
  visible: boolean
}

type LegendSize = {
  width: number
  height: number | null
}

type ResizeMode = 'width' | 'height'

type ResizeDrag = {
  mode: ResizeMode
  startX: number
  startY: number
  startWidth: number
  startHeight: number
}

type Props = {
  entries: MapLegendEntry[]
  title: string
  storageKey: string
  attachmentsEnabled: boolean
  attachmentError?: string
  customLayerCount: number
  pointScale: number
  onPointScaleChange: (scale: number) => void
  onToggle: (layerId: string, visible: boolean) => void
  onColorChange: (layerId: string, color: string) => void
  onShapeChange: (layerId: string, shape: KMapShape) => void
  onResetLegend: () => void
  onDeleteAllCustomLayers: () => void
  onEdit: (layer: KMapLayer) => void
  onRemove: (layer: KMapLayer) => void
  onFileSelected: (file: File) => void
  onReorder: (sourceId: string, targetId: string, before: boolean) => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function legendStorageKey(storageKey: string): string {
  return `${LEGEND_STORAGE_PREFIX}${storageKey}`
}

function readLegendSize(storageKey: string): LegendSize | null {
  try {
    const raw = localStorage.getItem(legendStorageKey(storageKey))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown }
    const width = Number(parsed.width)

    if (!Number.isFinite(width)) return null

    const rawHeight = parsed.height == null ? null : Number(parsed.height)
    const height = rawHeight != null && Number.isFinite(rawHeight) ? rawHeight : null

    return {
      width: clamp(width, LEGEND_MIN_WIDTH, LEGEND_MAX_WIDTH),
      height: height == null ? null : clamp(height, LEGEND_MIN_HEIGHT, LEGEND_MAX_HEIGHT),
    }
  } catch {
    return null
  }
}

function writeLegendSize(storageKey: string, size: LegendSize) {
  try {
    localStorage.setItem(legendStorageKey(storageKey), JSON.stringify(size))
  } catch {
    /* ignore storage quota */
  }
}

function dropPosition(event: React.DragEvent<HTMLDivElement>): boolean {
  const rect = event.currentTarget.getBoundingClientRect()
  return event.clientY < rect.top + rect.height / 2
}

export function MapLegend(props: Props) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const panelRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragRef = useRef<ResizeDrag | null>(null)
  const [size, setSize] = useState<LegendSize>(
    () => readLegendSize(props.storageKey) ?? { width: LEGEND_DEFAULT_WIDTH, height: null },
  )
  const sizeRef = useRef(size)
  sizeRef.current = size
  const [draggingId, setDraggingId] = useState('')
  const [dropTarget, setDropTarget] = useState<{ id: string; before: boolean } | null>(null)
  const [styleEditor, setStyleEditor] = useState<{
    layerId: string
    x: number
    y: number
  } | null>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const entriesById = useMemo(
    () => new Map(props.entries.map((entry) => [entry.layer.id, entry])),
    [props.entries],
  )

  function startResize(mode: ResizeMode, event: ReactPointerEvent<HTMLButtonElement>) {
    const panel = panelRef.current

    if (!panel) return

    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = panel.getBoundingClientRect()
    dragRef.current = {
      mode,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect.width,
      startHeight: rect.height,
    }
  }

  function moveResize(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current

    if (!drag) return

    const next: LegendSize =
      drag.mode === 'width'
        ? {
            ...sizeRef.current,
            width: clamp(
              drag.startWidth - (event.clientX - drag.startX),
              LEGEND_MIN_WIDTH,
              LEGEND_MAX_WIDTH,
            ),
          }
        : {
            ...sizeRef.current,
            height: clamp(
              drag.startHeight + (event.clientY - drag.startY),
              LEGEND_MIN_HEIGHT,
              LEGEND_MAX_HEIGHT,
            ),
          }

    sizeRef.current = next
    setSize(next)
  }

  function endResize(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return

    dragRef.current = null

    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }

    writeLegendSize(props.storageKey, sizeRef.current)
  }

  function canDrop(sourceId: string, targetId: string): boolean {
    if (!sourceId || sourceId === targetId) return false
    const source = entriesById.get(sourceId)?.layer
    const target = entriesById.get(targetId)?.layer
    if (!source || !target) return false
    return (source.parentId ?? '') === (target.parentId ?? '')
  }

  function labelOf(entry: MapLegendEntry): string {
    return translateOr(i18n.t, [entry.layer.labelKey ?? ''], entry.label)
  }

  const styleEntry = styleEditor
    ? props.entries.find((entry) => entry.layer.id === styleEditor.layerId) ?? null
    : null

  useEffect(() => {
    if (!styleEditor) return

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (popoverRef.current?.contains(target)) return
      if (
        (target as Element | null)?.closest?.(
          '[data-map-style-trigger], [data-radix-select-content], [role="listbox"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return
      }
      setStyleEditor(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStyleEditor(null)
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [styleEditor])

  function openStyleEditor(layerId: string, element: HTMLElement) {
    const rect = element.getBoundingClientRect()
    setStyleEditor({
      layerId,
      x: Math.max(8, Math.min(rect.left, window.innerWidth - 236)),
      y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 210)),
    })
  }

  return (
    <>
    <div
      ref={panelRef}
      className="absolute top-3 right-3 z-[1000] flex flex-col overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]/95 text-sm shadow-[var(--kg-shadow-md)] backdrop-blur"
      style={{
        width: size.width,
        height: size.height ?? undefined,
        maxWidth: 'calc(100% - 1.5rem)',
        maxHeight: size.height == null ? 'calc(100% - 1.5rem)' : undefined,
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--kg-text-muted)] uppercase">
          <Layers className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{props.title}</span>
          <button
            type="button"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
            aria-label={tr('k.map.reset_legend', 'Reset legend colors, shapes, and order')}
            title={tr('k.map.reset_legend', 'Reset legend colors, shapes, and order')}
            onClick={props.onResetLegend}
          >
            <RotateCcw className="size-3.5" aria-hidden />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[var(--kg-border)] pb-2 text-xs">
          <span className="shrink-0 text-[var(--kg-text-muted)]">
            {tr('k.map.point_scale', 'Point scale')}
          </span>
          <input
            type="range"
            min={MAP_POINT_SCALE_MIN}
            max={MAP_POINT_SCALE_MAX}
            step={0.1}
            value={props.pointScale}
            onChange={(event) => props.onPointScaleChange(Number(event.target.value))}
            aria-label={tr('k.map.point_scale', 'Point scale')}
            title={tr('k.map.point_scale', 'Point scale')}
            className="min-w-0 flex-1 accent-[var(--kg-primary)]"
          />
          <span className="w-10 shrink-0 text-right tabular-nums text-[var(--kg-text-muted)]">
            {Math.round(props.pointScale * 100)}%
          </span>
        </div>

        {props.entries.map((entry) => {
          const { layer, color } = entry
          const label = labelOf(entry)
          const dropHere = dropTarget?.id === layer.id
          const count = layer.image
            ? tr('k.map.image', 'Image')
            : String(layer.count ?? layer.points.length)

          return (
            <div
              key={layer.id}
              className={cn(
                'flex items-center gap-1.5 rounded-[var(--kg-radius-sm)] border-t-2 border-b-2 border-transparent py-0.5',
                dropHere &&
                  (dropTarget.before
                    ? 'border-t-[var(--kg-primary)]'
                    : 'border-b-[var(--kg-primary)]'),
              )}
              style={{ paddingLeft: (layer.depth ?? 0) * INDENT_PX }}
              title={label}
              onDragOver={(event) => {
                if (!canDrop(draggingId, layer.id)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const before = dropPosition(event)
                setDropTarget((prev) =>
                  prev?.id === layer.id && prev.before === before ? prev : { id: layer.id, before },
                )
              }}
              onDrop={(event) => {
                if (!canDrop(draggingId, layer.id)) return
                event.preventDefault()
                props.onReorder(draggingId, layer.id, dropPosition(event))
                setDraggingId('')
                setDropTarget(null)
              }}
              onDragLeave={(event) => {
                if (dropTarget?.id !== layer.id) return
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                setDropTarget(null)
              }}
            >
              <span
                draggable
                className="inline-flex shrink-0 cursor-grab items-center text-[var(--kg-text-muted)] hover:text-[var(--kg-text)] active:cursor-grabbing"
                title={tr('k.map.reorder_layer', 'Drag to reorder')}
                onDragStart={(event) => {
                  event.dataTransfer.setData('text/plain', layer.id)
                  event.dataTransfer.effectAllowed = 'move'
                  setDraggingId(layer.id)
                }}
                onDragEnd={() => {
                  setDraggingId('')
                  setDropTarget(null)
                }}
              >
                <GripVertical className="size-3.5" aria-hidden />
              </span>
              <Checkbox
                checked={entry.visible}
                onCheckedChange={(checked) => props.onToggle(layer.id, checked === true)}
                aria-label={label}
              />
              <button
                type="button"
                data-map-style-trigger={layer.id}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--kg-radius-sm)] border-0 bg-transparent p-0 hover:bg-[var(--kg-surface-hover)]"
                aria-label={`${tr('k.map.change_color', 'Change color')} / ${tr('k.map.change_shape', 'Shape')}: ${label}`}
                title={tr('k.map.change_color_shape', 'Change color and shape')}
                onClick={(event) => {
                  event.stopPropagation()
                  openStyleEditor(layer.id, event.currentTarget)
                }}
              >
                <span
                  className="pointer-events-none inline-flex size-8 items-center justify-center"
                  aria-hidden
                  dangerouslySetInnerHTML={{
                    __html: `<svg width="32" height="32" viewBox="0 0 16 16">${markerShapeSvg(entry.shape, normalizeHexColor(color))}</svg>`,
                  }}
                />
              </button>
              <span className="min-w-0 flex-1 truncate" title={label}>
                {label}
              </span>
              {layer.loading ? (
                <span className="shrink-0 text-xs text-[var(--kg-text-muted)]">
                  {tr('k.map.loading', 'Loading…')}
                </span>
              ) : layer.error ? (
                <span
                  className="shrink-0 text-xs text-[var(--kg-danger)]"
                  title={layer.error}
                  aria-label={tr('k.map.error', 'Layer failed to load')}
                >
                  !
                </span>
              ) : (
                <span className="shrink-0 text-xs tabular-nums text-[var(--kg-text-muted)]">
                  {count}
                </span>
              )}
              {layer.editable ? (
                <button
                  type="button"
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
                  aria-label={tr('k.map.edit_layer', 'Edit imported layer')}
                  title={tr('k.map.edit_layer', 'Edit imported layer')}
                  onClick={() => props.onEdit(layer)}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
              ) : null}
              {layer.removable ? (
                <button
                  type="button"
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-danger)]"
                  aria-label={tr('k.map.remove_layer', 'Remove imported layer')}
                  title={tr('k.map.remove_layer', 'Remove imported layer')}
                  onClick={() => props.onRemove(layer)}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              ) : null}
            </div>
          )
        })}

        {props.attachmentsEnabled ? (
          <div className="flex flex-col gap-1 border-t border-[var(--kg-border)] pt-2">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_IMPORT}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) props.onFileSelected(file)
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="w-full justify-center gap-1.5"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-3.5" aria-hidden />
              {tr('k.map.import', 'Import layer')}
            </Button>
            {props.attachmentError ? (
              <p className="text-xs text-[var(--kg-danger)]">{props.attachmentError}</p>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="danger"
              className="w-full justify-center gap-1.5"
              disabled={props.customLayerCount === 0}
              onClick={props.onDeleteAllCustomLayers}
            >
              <Trash2 className="size-3.5" aria-hidden />
              {tr('k.map.delete_all', 'Delete all custom layers')}
            </Button>
          </div>
        ) : null}
      </div>

      <button
        type="button"
        className="absolute top-0 left-0 z-10 h-full w-1.5 cursor-ew-resize touch-none border-0 bg-transparent p-0"
        aria-label={tr('k.map.resize_legend', 'Resize legend')}
        title={tr('k.map.resize_legend', 'Resize legend')}
        onPointerDown={(event) => startResize('width', event)}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
      <button
        type="button"
        className="absolute bottom-0 left-0 z-10 h-1.5 w-full cursor-ns-resize touch-none border-0 bg-transparent p-0"
        aria-label={tr('k.map.resize_legend', 'Resize legend')}
        title={tr('k.map.resize_legend', 'Resize legend')}
        onPointerDown={(event) => startResize('height', event)}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
      />
    </div>
    {styleEditor && styleEntry && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className="fixed z-[10040] w-56 rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-elevated)] p-3 text-sm shadow-[var(--kg-shadow-lg)]"
            style={{ left: styleEditor.x, top: styleEditor.y }}
          >
            <div className="mb-2 truncate text-xs font-semibold" title={labelOf(styleEntry)}>
              {labelOf(styleEntry)}
            </div>
            <div className="flex flex-col gap-2.5">
              <div className="space-y-1">
                <div className="text-xs text-[var(--kg-text-muted)]">
                  {tr('k.map.change_color', 'Color')}
                </div>
                <input
                  type="color"
                  value={normalizeHexColor(styleEntry.color)}
                  onChange={(event) =>
                    props.onColorChange(styleEntry.layer.id, event.target.value)
                  }
                  aria-label={`${tr('k.map.change_color', 'Change color')}: ${labelOf(styleEntry)}`}
                  className="h-8 w-full cursor-pointer rounded-[var(--kg-radius-sm)] border border-[var(--kg-border-strong)] bg-transparent p-1"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs text-[var(--kg-text-muted)]">
                  {tr('k.map.change_shape', 'Shape')}
                </div>
                <Select
                  value={normalizeShape(styleEntry.shape)}
                  onValueChange={(value) =>
                    props.onShapeChange(styleEntry.layer.id, value as KMapShape)
                  }
                >
                  <SelectTrigger
                    aria-label={`${tr('k.map.change_shape', 'Shape')}: ${labelOf(styleEntry)}`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MAP_SHAPES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {humanizeLabel(item)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null}
    </>
  )
}
