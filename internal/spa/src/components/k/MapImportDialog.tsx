import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { humanizeLabel } from '@/lib/labels'
import type {
  MapAttachmentBounds,
  MapAttachmentShape,
  ParsedMapFile,
} from './map-attachments'
import { MAP_SHAPES } from './map-shapes'

const DEFAULT_COLOR = '#2563eb'
const DEFAULT_BOUNDS: MapAttachmentBounds = { north: 85, south: -85, east: 180, west: -180 }

export type MapImportPayload = {
  name: string
  kind: 'points' | 'image'
  format: string
  sourceName: string
  data: string
  file?: File
  pointCount: number
  north?: number
  south?: number
  east?: number
  west?: number
  color?: string
  shape?: MapAttachmentShape
}

type Props = {
  parsed: ParsedMapFile
  initialBounds: MapAttachmentBounds | null
  onClose: () => void
  onSave: (payload: MapImportPayload) => Promise<void>
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

function parseBound(raw: string): number | null {
  let text = raw
    .trim()
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[٬\s]/g, '')

  if (text.includes(',') && !text.includes('.')) {
    const parts = text.split(',')
    text = parts.length === 2 ? `${parts[0]}.${parts[1]}` : text.replace(/,/g, '')
  }

  if (text === '') return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

export function MapImportDialog({ parsed, initialBounds, onClose, onSave }: Props) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const boundsSeed = initialBounds ?? DEFAULT_BOUNDS
  const [name, setName] = useState(parsed.defaultName)
  const [shape, setShape] = useState<MapAttachmentShape>('circle')
  const [color, setColor] = useState(DEFAULT_COLOR)
  const [north, setNorth] = useState(String(boundsSeed.north))
  const [south, setSouth] = useState(String(boundsSeed.south))
  const [east, setEast] = useState(String(boundsSeed.east))
  const [west, setWest] = useState(String(boundsSeed.west))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    const trimmed = name.trim()

    if (!trimmed) {
      setError(tr('k.map.import.name_required', 'Layer name is required.'))
      return
    }

    let payload: MapImportPayload

    if (parsed.kind === 'image') {
      const parsedNorth = parseBound(north)
      const parsedSouth = parseBound(south)
      const parsedEast = parseBound(east)
      const parsedWest = parseBound(west)

      if (
        parsedNorth == null ||
        parsedSouth == null ||
        parsedEast == null ||
        parsedWest == null ||
        parsedNorth <= parsedSouth ||
        parsedEast <= parsedWest ||
        parsedNorth > 90 ||
        parsedSouth < -90 ||
        parsedEast > 180 ||
        parsedWest < -180
      ) {
        setError(tr('k.map.import.bounds_invalid', 'Enter valid image bounds (north > south, east > west).'))
        return
      }

      payload = {
        name: trimmed,
        kind: 'image',
        format: parsed.format,
        sourceName: parsed.sourceName,
        data: parsed.dataUrl,
        file: parsed.file,
        pointCount: 0,
        north: parsedNorth,
        south: parsedSouth,
        east: parsedEast,
        west: parsedWest,
        shape,
      }
    } else {
      payload = {
        name: trimmed,
        kind: 'points',
        format: parsed.format,
        sourceName: parsed.sourceName,
        data: JSON.stringify(parsed.points),
        pointCount: parsed.points.length,
        color,
        shape,
      }
    }

    setSaving(true)
    setError('')

    try {
      await onSave(payload)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError))
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('k.map.import.title', 'Import map layer')}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="map-import-name">{tr('k.map.import.name', 'Layer name')}</Label>
            <Input
              id="map-import-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
            />
          </div>

          {parsed.kind === 'image' ? (
            <>
              <div className="overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)]">
                <img
                  src={parsed.dataUrl}
                  alt={name}
                  className="mx-auto max-h-48 w-auto object-contain"
                />
              </div>
              <div className="text-xs text-[var(--kg-text-muted)]">
                {tr('k.map.import.bounds', 'Image bounds (WGS84)')}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-north">{tr('k.map.import.north', 'North')}</Label>
                  <Input
                    id="map-import-north"
                    type="text"
                    inputMode="decimal"
                    value={north}
                    onChange={(event) => setNorth(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-south">{tr('k.map.import.south', 'South')}</Label>
                  <Input
                    id="map-import-south"
                    type="text"
                    inputMode="decimal"
                    value={south}
                    onChange={(event) => setSouth(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-east">{tr('k.map.import.east', 'East')}</Label>
                  <Input
                    id="map-import-east"
                    type="text"
                    inputMode="decimal"
                    value={east}
                    onChange={(event) => setEast(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-west">{tr('k.map.import.west', 'West')}</Label>
                  <Input
                    id="map-import-west"
                    type="text"
                    inputMode="decimal"
                    value={west}
                    onChange={(event) => setWest(event.target.value)}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--kg-text-muted)]">
                {tr('k.map.import.points_found', '%s points').replace(
                  '%s',
                  String(parsed.points.length),
                )}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-color">{tr('k.map.import.color', 'Color')}</Label>
                  <input
                    id="map-import-color"
                    type="color"
                    value={color}
                    onChange={(event) => setColor(event.target.value)}
                    className="h-[var(--kg-control-height)] w-full cursor-pointer rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-field)] px-1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="map-import-shape">{tr('k.map.import.shape', 'Shape')}</Label>
                  <Select
                    value={shape}
                    onValueChange={(value) => setShape(value as MapAttachmentShape)}
                  >
                    <SelectTrigger id="map-import-shape" aria-label={tr('k.map.import.shape', 'Shape')}>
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
            </>
          )}

          {error ? <p className="text-sm text-[var(--kg-danger)]">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            {tr('k.map.import.cancel', 'Cancel')}
          </Button>
          <Button type="button" disabled={saving} onClick={() => void save()}>
            {tr('k.map.import.save', 'Save layer')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
