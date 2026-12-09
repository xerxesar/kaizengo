/**
 * tsc sees the published @xyflow/react types plus our EdgeSegmentHandle.
 * Vite compiles `vendor/xyflow/react/src` instead (see vite.config.ts).
 */
import type { HTMLAttributes, MouseEvent } from 'react'
import type { XYPosition } from '@xyflow/system'

export * from '../../node_modules/@xyflow/react/dist/index'

export type EdgeSegmentAxis = 'x' | 'y' | 'free'

export type EdgeSegmentHandleProps = {
  x: number
  y: number
  axis?: EdgeSegmentAxis
  clamp?: (position: XYPosition) => XYPosition
  onDrag: (position: XYPosition, end: boolean) => void
  onDoubleClick?: (event: MouseEvent<HTMLDivElement>) => void
  color?: string
  className?: string
} & Omit<HTMLAttributes<HTMLDivElement>, 'onDrag' | 'onDoubleClick'>

export declare function EdgeSegmentHandle(props: EdgeSegmentHandleProps): import('react').ReactNode
