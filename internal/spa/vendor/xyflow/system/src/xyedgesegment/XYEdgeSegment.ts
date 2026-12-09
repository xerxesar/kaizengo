import { drag } from 'd3-drag';
import { select } from 'd3-selection';

import { getPointerPosition } from '../utils';
import type { Transform, XYPosition } from '../types';

export type EdgeSegmentAxis = 'x' | 'y' | 'free';

export type XYEdgeSegmentParams = {
  domNode: Element;
  getStoreItems: () => {
    transform: Transform;
    domNode: Element | null;
  };
  onDrag: (position: XYPosition, end: boolean) => void;
  onDoubleClick?: (event: Event) => void;
};

export type XYEdgeSegmentUpdate = {
  axis: EdgeSegmentAxis;
  origin: XYPosition;
  clamp?: (position: XYPosition) => XYPosition;
};

export type XYEdgeSegmentInstance = {
  update: (params: XYEdgeSegmentUpdate) => void;
  destroy: () => void;
};

function applyAxis(axis: EdgeSegmentAxis, origin: XYPosition, pointer: XYPosition): XYPosition {
  if (axis === 'x') {
    return { x: pointer.x, y: origin.y };
  }
  if (axis === 'y') {
    return { x: origin.x, y: pointer.y };
  }
  return pointer;
}

/**
 * d3-drag in flow coordinates, same mechanism as XYResizer. Bind this to an SVG
 * handle that lives in the edge <g>, not the HTML label overlay.
 */
export function XYEdgeSegment({
  domNode,
  getStoreItems,
  onDrag,
  onDoubleClick,
}: XYEdgeSegmentParams): XYEdgeSegmentInstance {
  const selection = select(domNode);
  let axis: EdgeSegmentAxis = 'free';
  let origin: XYPosition = { x: 0, y: 0 };
  let clamp: ((position: XYPosition) => XYPosition) | undefined;
  let start: XYPosition = origin;
  let containerBounds: DOMRect | null = null;

  function pointerOf(sourceEvent: MouseEvent | TouchEvent): XYPosition {
    const { transform } = getStoreItems();
    const pointer = getPointerPosition(sourceEvent, {
      transform,
      snapToGrid: false,
      containerBounds,
    });
    let next = applyAxis(axis, start, { x: pointer.xSnapped, y: pointer.ySnapped });
    if (clamp) {
      next = clamp(next);
    }
    return next;
  }

  const dragHandler = drag<Element, unknown>()
    .filter((event) => {
      if (event.detail >= 2) {
        event.stopPropagation();
        onDoubleClick?.(event);
        return false;
      }
      return !event.button;
    })
    .on('start', (event) => {
      event.sourceEvent.stopPropagation();
      const { domNode: pane } = getStoreItems();
      containerBounds = pane instanceof Element ? pane.getBoundingClientRect() : null;
      start = { ...origin };
      onDrag(start, false);
    })
    .on('drag', (event) => {
      event.sourceEvent.stopPropagation();
      onDrag(pointerOf(event.sourceEvent), false);
    })
    .on('end', (event) => {
      event.sourceEvent.stopPropagation();
      onDrag(pointerOf(event.sourceEvent), true);
    });

  selection.call(dragHandler);

  return {
    update(params) {
      axis = params.axis;
      origin = params.origin;
      clamp = params.clamp;
    },
    destroy() {
      selection.on('.drag', null);
    },
  };
}
