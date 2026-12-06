/**
 * Moving the agent's floating panel between the canvas's bottom corners by
 * dragging its header. The panel follows the pointer by a transform, then snaps
 * to the nearer corner on release, and the camera moves once for the cards it
 * newly covers. A press that travels less than `MOVE_THRESHOLD_PX` stays a press.
 */

import { useAtom } from "jotai";
import { type PointerEvent, useRef, useState } from "react";
import type { ScreenBox } from "#src/components/workflow/usable-canvas";
import { useAfterCommit } from "#src/hooks/effects";
import {
  type AgentPanelCorner,
  agentPanelCornerAtom,
} from "#src/lib/agent-panel-store";
import type { CoveredCards, PanelCovers } from "./agent-panel-covers";

/** The `data-slot` of the panel's header, the part a drag moves it by. */
export const AGENT_PANEL_HEADER_SLOT = "agent-panel-header";

/** How far the pointer travels before a press on the header becomes a move. */
const MOVE_THRESHOLD_PX = 4;

/** The controls inside the header that keep the pointer for themselves. */
const HEADER_CONTROLS = "button, a, input, textarea, [role='separator']";

/** Where a press on the header started, and what the panel covered then. */
type MoveStart = {
  pointerId: number;
  pointerX: number;
  pointerY: number;
  /** The panel's centre across the viewport when the press started. */
  centerX: number;
  covered: CoveredCards;
};

/**
 * The bottom corner nearer a panel centred at `centerX` across `canvasBox`,
 * both in viewport pixels.
 */
function nearerCorner(
  centerX: number,
  canvasBox: { left: number; width: number }
): AgentPanelCorner {
  return centerX < canvasBox.left + canvasBox.width / 2 ? "left" : "right";
}

/**
 * The panel's corner, the pointer handlers its frame takes, and the offset it
 * is drawn at while a move goes on. `panelBox` answers where the panel sits on
 * screen and `canvasBox` the box it floats in.
 */
export function usePanelMove(input: {
  panelBox: () => ScreenBox | null;
  canvasBox: () => Element | null;
  covers: PanelCovers;
}): {
  corner: AgentPanelCorner;
  offset: { x: number; y: number } | null;
  handlers: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void;
  };
} {
  const [corner, setCorner] = useAtom(agentPanelCornerAtom);
  const [offset, setOffsetState] = useState<{ x: number; y: number } | null>(
    null
  );
  // The offset as of the last event, which the release reads: the render that
  // would carry it into this closure may not have happened yet.
  const offsetRef = useRef<{ x: number; y: number } | null>(null);
  const setOffset = (next: { x: number; y: number } | null) => {
    offsetRef.current = next;
    setOffsetState(next);
  };
  const start = useRef<MoveStart | null>(null);
  // What the panel covered before a move that changed its corner, until the
  // panel is laid out in the new corner.
  const coveredBeforeMove = useRef<CoveredCards | null>(null);

  useAfterCommit(corner, () => {
    const before = coveredBeforeMove.current;
    coveredBeforeMove.current = null;
    if (before !== null) {
      input.covers.bringOutNewlyCovered(before);
    }
  });

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const box = input.panelBox();
    if (
      start.current !== null ||
      event.button !== 0 ||
      box === null ||
      target === null ||
      target.closest(`[data-slot="${AGENT_PANEL_HEADER_SLOT}"]`) === null ||
      target.closest(HEADER_CONTROLS) !== null
    ) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = {
      pointerId: event.pointerId,
      pointerX: event.clientX,
      pointerY: event.clientY,
      centerX: (box.left + box.right) / 2,
      covered: input.covers.measure(),
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const begun = start.current;
    if (begun === null || event.pointerId !== begun.pointerId) {
      return;
    }
    const x = event.clientX - begun.pointerX;
    const y = event.clientY - begun.pointerY;
    if (offsetRef.current === null && Math.hypot(x, y) < MOVE_THRESHOLD_PX) {
      return;
    }
    setOffset({ x, y });
  };

  const onLostPointerCapture = (event: PointerEvent<HTMLElement>) => {
    const begun = start.current;
    if (begun === null || event.pointerId !== begun.pointerId) {
      return;
    }
    const moved = offsetRef.current;
    start.current = null;
    if (moved === null) {
      return;
    }
    setOffset(null);
    const canvasBox = input.canvasBox()?.getBoundingClientRect();
    if (canvasBox === undefined) {
      return;
    }
    const next = nearerCorner(begun.centerX + moved.x, canvasBox);
    if (next !== corner) {
      coveredBeforeMove.current = begun.covered;
      setCorner(next);
    }
  };

  return {
    corner,
    offset,
    handlers: { onPointerDown, onPointerMove, onLostPointerCapture },
  };
}
