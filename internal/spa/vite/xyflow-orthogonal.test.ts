import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clampOnSegment,
  defaultChannels,
  editableSegments,
  offsetForPointer,
  offsetsFromBend,
  orthogonalPoints,
} from '../src/lib/xyflow/orthogonal.ts'

test('bottom-to-top route has a handle on each interior part', () => {
  const source = { x: 100, y: 0 }
  const target = { x: 300, y: 200 }
  const pts = orthogonalPoints(source, target, 'bottom', 'top', 16)
  const ch = defaultChannels(source, target, 'bottom', 'top', 16)
  const segs = editableSegments(pts, ch)
  assert.ok(segs.length >= 3)
  assert.equal(new Set(segs.map((s) => s.channel)).size, 3)
})

test('segment handles stay on their line when clamping', () => {
  const a = { x: 10, y: 0 }
  const b = { x: 10, y: 100 }
  const on = clampOnSegment({ x: 80, y: 40 }, a, b)
  assert.equal(on.x, 10)
  assert.equal(on.y, 40)
  const past = clampOnSegment({ x: 80, y: 400 }, a, b)
  assert.equal(past.y, 100)
})

test('dragging a vertical trunk only changes along1', () => {
  const source = { x: 100, y: 0 }
  const target = { x: 300, y: 200 }
  const base = defaultChannels(source, target, 'bottom', 'top', 16)
  const d0 = offsetForPointer(0, true, base, { x: 140, y: 80 })
  assert.equal(d0, 40)
  const pts = orthogonalPoints(source, target, 'bottom', 'top', 16, [d0, 0, 0])
  const xs = new Set(pts.filter((p, i) => i > 0 && i < pts.length - 1).map((p) => p.x))
  assert.ok(xs.has(140))
  assert.equal(pts[0].x, 100)
  assert.equal(pts[pts.length - 1].x, 300)
})

test('legacy bend maps onto the nearest channel and stays finite', () => {
  const source = { x: 100, y: 0 }
  const target = { x: 100, y: 220 }
  const offsets = offsetsFromBend(source, target, 'bottom', 'top', 16, { x: 180, y: 110 })
  assert.ok(offsets.some((n) => n !== 0))
  const pts = orthogonalPoints(source, target, 'bottom', 'top', 16, offsets)
  assert.equal(pts[0].x, 100)
  assert.equal(pts[pts.length - 1].x, 100)
})

