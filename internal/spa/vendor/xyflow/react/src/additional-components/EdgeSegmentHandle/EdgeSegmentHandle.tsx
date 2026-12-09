import { memo, useEffect, useRef, type SVGAttributes, type MouseEvent as ReactMouseEvent } from 'react';
import cc from 'classcat';
import { XYEdgeSegment, type EdgeSegmentAxis, type XYEdgeSegmentInstance, type XYPosition } from '@xyflow/system';

import { useReactFlowStoreApi, useViewportStore } from '../../hooks/useReactFlowStore';

export type EdgeSegmentHandleProps = {
  x: number;
  y: number;
  /** Lock motion to one axis so the handle stays on an orthogonal segment. */
  axis?: EdgeSegmentAxis;
  /** Optional extra clamp after axis lock (e.g. segment endpoints). */
  clamp?: (position: XYPosition) => XYPosition;
  onDrag: (position: XYPosition, end: boolean) => void;
  onDoubleClick?: (event: ReactMouseEvent<SVGCircleElement>) => void;
  color?: string;
  className?: string;
} & Omit<SVGAttributes<SVGCircleElement>, 'onDrag' | 'onDoubleClick' | 'cx' | 'cy'>;

function EdgeSegmentHandleComponent({
  x,
  y,
  axis = 'free',
  clamp,
  onDrag,
  onDoubleClick,
  color,
  className,
  style,
  r = 6,
  ...rest
}: EdgeSegmentHandleProps) {
  const ref = useRef<SVGCircleElement>(null);
  const drag = useRef<XYEdgeSegmentInstance | null>(null);
  const onDragRef = useRef(onDrag);
  onDragRef.current = onDrag;
  const onDoubleClickRef = useRef(onDoubleClick);
  onDoubleClickRef.current = onDoubleClick;
  const { optionsStore, viewportStore } = useReactFlowStoreApi();
  const zoom = useViewportStore((s) => s.transform[2]) || 1;

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }

    drag.current = XYEdgeSegment({
      domNode: node,
      getStoreItems: () => {
        const { transform } = viewportStore.getState();
        const { domNode } = optionsStore.getState();
        return { transform, domNode };
      },
      onDrag: (position, end) => onDragRef.current(position, end),
      onDoubleClick: (event) => onDoubleClickRef.current?.(event as ReactMouseEvent<SVGCircleElement>),
    });

    return () => {
      drag.current?.destroy();
      drag.current = null;
    };
  }, [optionsStore, viewportStore]);

  useEffect(() => {
    drag.current?.update({ axis, origin: { x, y }, clamp });
  }, [axis, x, y, clamp]);

  return (
    <circle
      ref={ref}
      className={cc(['react-flow__edge-segment', 'nodrag', 'nopan', className])}
      cx={0}
      cy={0}
      r={r}
      transform={`translate(${x}, ${y}) scale(${1 / zoom})`}
      fill="var(--kg-surface, #fff)"
      stroke={color}
      strokeWidth={2}
      style={{ pointerEvents: 'all', cursor: 'grab', ...style }}
      onDoubleClick={onDoubleClick}
      onMouseDown={(event) => event.stopPropagation()}
      {...rest}
    />
  );
}

export const EdgeSegmentHandle = memo(EdgeSegmentHandleComponent);
