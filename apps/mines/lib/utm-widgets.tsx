import { useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getI18n, registerFieldWidget, translateOr, type FieldWidgetProps } from '@/lib'
import {
  DEFAULT_UTM_SYSTEM,
  latLonToUtm,
  normalizeUtmAxes,
  utmToLatLon,
} from './utm'

type CoordFormat = 'latlon' | 'utm'

const UTM_OPTIONS = ['32637', '32638', '32639', '32640', '32641']

function raw(record: Record<string, unknown> | undefined, key: string): string {
  const value = record?.[key]
  if (value == null) return ''
  return String(value)
}

function num(record: Record<string, unknown> | undefined, key: string): number {
  const n = Number(raw(record, key))
  return Number.isFinite(n) ? n : 0
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function zoneLabel(code: string): string {
  const zone = Number(code.slice(-2))
  return Number.isFinite(zone) && zone > 0
    ? `WGS 84 — UTM zone ${zone}N`
    : code
}

function formatOf(record: Record<string, unknown> | undefined): CoordFormat {
  return raw(record, 'coordFormat') === 'utm' ? 'utm' : 'latlon'
}

function systemOf(record: Record<string, unknown> | undefined): string {
  return raw(record, 'coordSystem').trim() || DEFAULT_UTM_SYSTEM
}

function hasValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    (Math.abs(lat) > 1e-6 || Math.abs(lon) > 1e-6)
  )
}

function CoordinateInputWidget(props: FieldWidgetProps) {
  const i18n = getI18n()
  const [error, setError] = useState('')
  const record = props.record
  const format = formatOf(record)
  const system = systemOf(record)
  const formatOptions = props.field.values?.length
    ? props.field.values
    : ['latlon', 'utm']
  const systemOptions = UTM_OPTIONS

  const label = (key: string, fallback: string) =>
    translateOr(i18n.t, [`mines.field.${key}`], fallback)
  const formatLabel = (value: string) => {
    const key = `mines.enum.borehole.coordFormat.${value}`
    return translateOr(
      i18n.t,
      [key],
      value === 'utm' ? 'UTM (X / Y)' : 'Latitude / Longitude',
    )
  }

  function syncFromLatLon(lat: number, lon: number, nextSystem = system) {
    if (!hasValidLatLon(lat, lon)) return
    try {
      const [easting, northing] = latLonToUtm(lat, lon, nextSystem)
      props.setField?.('xCollar', round(easting, 3))
      props.setField?.('yCollar', round(northing, 3))
      props.setField?.('mapLatitude', round(lat, 7))
      props.setField?.('mapLongitude', round(lon, 7))
      setError('')
    } catch {
      setError(translateOr(i18n.t, ['mines.utm.error_conversion'], 'Coordinate conversion failed.'))
    }
  }

  function syncFromUtm(x: number, y: number, nextSystem = system) {
    const collar = normalizeUtmAxes(x, y)
    if (!collar) return
    try {
      const [lat, lon] = utmToLatLon(collar[0], collar[1], nextSystem)
      if (!hasValidLatLon(lat, lon)) return
      props.setField?.('latitude', round(lat, 7))
      props.setField?.('longitude', round(lon, 7))
      props.setField?.('mapLatitude', round(lat, 7))
      props.setField?.('mapLongitude', round(lon, 7))
      setError('')
    } catch {
      setError(translateOr(i18n.t, ['mines.utm.error_conversion'], 'Coordinate conversion failed.'))
    }
  }

  function changeFormat(next: CoordFormat) {
    props.onChange?.(next)
    setError('')
    const lat = num(record, 'latitude')
    const lon = num(record, 'longitude')
    const x = num(record, 'xCollar')
    const y = num(record, 'yCollar')
    if (next === 'utm' && !x && !y) {
      syncFromLatLon(lat, lon, system)
    } else if (next === 'latlon' && !lat && !lon) {
      syncFromUtm(x, y, system)
    }
  }

  function changeSystem(next: string) {
    props.setField?.('coordSystem', next)
    setError('')
    if (format === 'utm') {
      syncFromUtm(num(record, 'xCollar'), num(record, 'yCollar'), next)
    } else {
      syncFromLatLon(num(record, 'latitude'), num(record, 'longitude'), next)
    }
  }

  function changeLat(rawValue: string) {
    props.setField?.('latitude', rawValue)
    setError('')
    const lat = Number(rawValue)
    if (rawValue !== '' && Number.isFinite(lat)) {
      syncFromLatLon(lat, num(record, 'longitude'))
    }
  }

  function changeLon(rawValue: string) {
    props.setField?.('longitude', rawValue)
    setError('')
    const lon = Number(rawValue)
    if (rawValue !== '' && Number.isFinite(lon)) {
      syncFromLatLon(num(record, 'latitude'), lon)
    }
  }

  function changeX(rawValue: string) {
    props.setField?.('xCollar', rawValue)
    setError('')
    const x = Number(rawValue)
    if (rawValue !== '' && Number.isFinite(x)) {
      syncFromUtm(x, num(record, 'yCollar'))
    }
  }

  function changeY(rawValue: string) {
    props.setField?.('yCollar', rawValue)
    setError('')
    const y = Number(rawValue)
    if (rawValue !== '' && Number.isFinite(y)) {
      syncFromUtm(num(record, 'xCollar'), y)
    }
  }

  const fieldClass = 'flex min-w-0 flex-col gap-1'
  const labelClass = 'text-xs font-medium text-[var(--kg-text-secondary)]'
  const disabled = Boolean(props.readOnly)

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className={fieldClass}>
          <span className={labelClass}>{label('coordFormat', 'Coordinate format')}</span>
          <Select
            value={format}
            disabled={disabled}
            onValueChange={(next) => changeFormat(next === 'utm' ? 'utm' : 'latlon')}
          >
            <SelectTrigger aria-label={label('coordFormat', 'Coordinate format')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {formatOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {formatLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className={fieldClass}>
          <span className={labelClass}>{label('coordSystem', 'UTM coordinate system')}</span>
          <Select
            value={system}
            disabled={disabled}
            onValueChange={changeSystem}
          >
            <SelectTrigger aria-label={label('coordSystem', 'UTM coordinate system')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {systemOptions.map((code) => (
                <SelectItem key={code} value={code}>
                  {zoneLabel(code)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {format === 'utm' ? (
          <>
            <label className={fieldClass}>
              <span className={labelClass}>{label('xCollar', 'X collar')}</span>
              <Input
                value={raw(record, 'xCollar')}
                disabled={disabled}
                aria-label={label('xCollar', 'X collar')}
                onChange={(event) => changeX(event.target.value)}
              />
            </label>
            <label className={fieldClass}>
              <span className={labelClass}>{label('yCollar', 'Y collar')}</span>
              <Input
                value={raw(record, 'yCollar')}
                disabled={disabled}
                aria-label={label('yCollar', 'Y collar')}
                onChange={(event) => changeY(event.target.value)}
              />
            </label>
          </>
        ) : (
          <>
            <label className={fieldClass}>
              <span className={labelClass}>{label('latitude', 'Latitude')}</span>
              <Input
                value={raw(record, 'latitude')}
                disabled={disabled}
                aria-label={label('latitude', 'Latitude')}
                onChange={(event) => changeLat(event.target.value)}
              />
            </label>
            <label className={fieldClass}>
              <span className={labelClass}>{label('longitude', 'Longitude')}</span>
              <Input
                value={raw(record, 'longitude')}
                disabled={disabled}
                aria-label={label('longitude', 'Longitude')}
                onChange={(event) => changeLon(event.target.value)}
              />
            </label>
          </>
        )}
        <label className={fieldClass}>
          <span className={labelClass}>{label('zCollar', 'Z collar')}</span>
          <Input
            value={raw(record, 'zCollar')}
            disabled={disabled}
            aria-label={label('zCollar', 'Z collar')}
            onChange={(event) => props.setField?.('zCollar', event.target.value)}
          />
        </label>
      </div>

      {error ? <p className="text-xs text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}

registerFieldWidget('coordinateInput', CoordinateInputWidget)
