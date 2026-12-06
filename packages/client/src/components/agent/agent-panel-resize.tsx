/**
 * Resizing the agent's floating panel from its inner edge (the one facing the
 * canvas), its top edge, and the corner between them. Each edge is a focusable
 * separator. The size is stored when the pointer lets go, the key comes up or
 * focus leaves the edge, and only then may the camera move, once.
 */

import { useAtom, useStore } from "jotai";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { cn } from "@wfgraph/shared/utils";
import { omitUndefined } from "@wfgraph/shared/utils/omit-undefined";
import {
  AGENT_PANEL_SIZE_PX,
  type AgentPanelSize,
  agentPanelSizeAtom,
} from "#src/lib/agent-panel-store";
import type { CoveredCards, PanelCovers } from "./agent-panel-covers";
import { clampLength } from "./agent-panel-geometry";

/** The side of the panel that faces the canvas, which its width edge sits on. */
export type InnerSide = "left" | "right";

/** Which of the panel's lengths a handle changes. */
type ResizeAxis = "width" | "height" | "both";

/** The pixels one arrow key press moves an edge, and with Shift. */
const RESIZE_STEP_PX = { plain: 16, shift: 64 } as const;

/** The panel's laid-out size, and the most each length may be on this canvas. */
export type PanelLimits = { drawn: AgentPanelSize; max: AgentPanelSize };

/**
 * Where a resize started, and what it measured then. `axis` is the length a
 * pointer drag changes, and null for a resize by the arrow keys.
 */
type ResizeStart = {
  axis: ResizeAxis | null;
  pointerId: number | null;
  pointerX: number;
  pointerY: number;
  limits: PanelLimits;
  covered: CoveredCards;
};

/**
 * The Ring mark in the middle of a resize handle, shown under the pointer, on
 * keyboard focus and while `active`, which is while its drag goes on.
 */
function ResizeGrip({
  className,
  active,
}: {
  className: string;
  active: boolean;
}) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute rounded-full bg-ring opacity-0 transition-opacity duration-150 group-hover/resize:opacity-100 group-focus-visible/resize:opacity-100 motion-reduce:transition-none",
        active && "opacity-100",
        className
      )}
    />
  );
}

/** The ARIA name of each focusable edge. */
const EDGE_LABELS = {
  width: "Resize the agent panel's width",
  height: "Resize the agent panel's height",
} as const;

/**
 * The panel's chosen size as the person resizes it, and the handles that do
 * it. `size` is the stored size with whatever a drag or a key is setting
 * before it is stored. `limits` measures the panel and the room the canvas
 * gives it; it is read when a resize starts and when an edge takes focus.
 * `panelId` is the panel's `id`, which each edge names as what it controls.
 */
export function usePanelResize(input: {
  panelId: string;
  inner: InnerSide;
  limits: () => PanelLimits;
  covers: PanelCovers;
}): {
  size: AgentPanelSize;
  /** The size as of the last event, which a release reads before it draws. */
  currentSize: () => AgentPanelSize;
  resizing: boolean;
  /** Commits any in-progress keyboard resize (e.g. before the panel tucks). */
  finishKeyResize: () => void;
  /** Renders the resize edges and corner against the panel's live layout. */
  renderHandles: (limits: PanelLimits) => ReactNode;
} {
  const store = useStore();
  const [stored, setStored] = useAtom(agentPanelSizeAtom);
  const [draft, setDraftState] = useState<Partial<AgentPanelSize> | null>(null);
  // The draft as of the last event, which a release reads: the render that
  // would carry it into this closure may not have happened yet.
  const draftRef = useRef<Partial<AgentPanelSize> | null>(null);
  const setDraft = (next: Partial<AgentPanelSize> | null) => {
    draftRef.current = next;
    setDraftState(next);
  };
  const [dragging, setDragging] = useState<ResizeAxis | null>(null);
  const start = useRef<ResizeStart | null>(null);
  const size = {
    width: draft?.width ?? stored.width,
    height: draft?.height ?? stored.height,
  };
  const { min } = AGENT_PANEL_SIZE_PX;

  const begin = (
    axis: ResizeAxis | null,
    pointerId: number | null,
    pointerX: number,
    pointerY: number
  ): ResizeStart => {
    const limits = input.limits();
    const begun = {
      axis,
      pointerId,
      pointerX,
      pointerY,
      limits,
      covered: input.covers.measure(),
    };
    start.current = begun;
    return begun;
  };

  const resizeTo = (
    next: { width?: number | undefined; height?: number | undefined },
    limits: PanelLimits
  ) => {
    const clamped = omitUndefined({
      width:
        next.width === undefined
          ? undefined
          : clampLength(next.width, min.width, limits.max.width),
      height:
        next.height === undefined
          ? undefined
          : clampLength(next.height, min.height, limits.max.height),
    });
    setDraft({ ...draftRef.current, ...clamped });
  };

  const commit = () => {
    const begun = start.current;
    start.current = null;
    setDragging(null);
    const final = draftRef.current;
    if (final !== null) {
      const saved = store.get(agentPanelSizeAtom);
      const keepOrCommit = (axis: "width" | "height"): number => {
        const next = final[axis];
        if (next === undefined) {
          return saved[axis];
        }
        // When the panel was temporarily narrowed below the stored length,
        // keep the stored preference unless the user shrank below the cap.
        if (
          begun !== null &&
          saved[axis] > begun.limits.max[axis] &&
          next >= begun.limits.max[axis]
        ) {
          return saved[axis];
        }
        return next;
      };
      setStored({
        width: keepOrCommit("width"),
        height: keepOrCommit("height"),
      });
      setDraft(null);
    }
    if (begun !== null) {
      input.covers.bringOutNewlyCovered(begun.covered);
    }
  };

  // Dragging the inner edge toward the canvas widens the panel, and dragging
  // the top edge up makes it taller.
  const widthGrowth = (begun: ResizeStart, pointerX: number) =>
    input.inner === "left"
      ? begun.pointerX - pointerX
      : pointerX - begun.pointerX;

  const startDrag = (event: PointerEvent<HTMLDivElement>, axis: ResizeAxis) => {
    if (start.current !== null || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    begin(axis, event.pointerId, event.clientX, event.clientY);
    setDragging(axis);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const begun = start.current;
    if (
      begun === null ||
      begun.axis === null ||
      event.pointerId !== begun.pointerId
    ) {
      return;
    }
    const { drawn } = begun.limits;
    resizeTo(
      {
        width:
          begun.axis === "height"
            ? undefined
            : drawn.width + widthGrowth(begun, event.clientX),
        height:
          begun.axis === "width"
            ? undefined
            : drawn.height + begun.pointerY - event.clientY,
      },
      begun.limits
    );
  };

  const onLostPointerCapture = (event: PointerEvent<HTMLDivElement>) => {
    const begun = start.current;
    if (
      begun !== null &&
      begun.axis !== null &&
      event.pointerId === begun.pointerId
    ) {
      commit();
    }
  };

  const resizeByKey = (
    event: KeyboardEvent<HTMLDivElement>,
    axis: "width" | "height"
  ) => {
    const step = event.shiftKey ? RESIZE_STEP_PX.shift : RESIZE_STEP_PX.plain;
    const grow =
      axis === "height"
        ? "ArrowUp"
        : input.inner === "left"
          ? "ArrowLeft"
          : "ArrowRight";
    const shrink =
      axis === "height"
        ? "ArrowDown"
        : input.inner === "left"
          ? "ArrowRight"
          : "ArrowLeft";
    if (![grow, shrink, "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    // A key resize starts from the size the panel is drawn at.
    const begun = start.current ?? begin(null, null, 0, 0);
    const current = draftRef.current?.[axis] ?? begun.limits.drawn[axis];
    const next =
      event.key === grow
        ? current + step
        : event.key === shrink
          ? current - step
          : event.key === "Home"
            ? min[axis]
            : begun.limits.max[axis];
    resizeTo({ [axis]: next }, begun.limits);
  };

  // A key resize is stored when the key comes up, or when focus leaves the
  // edge first.
  const endKeyResize = () => {
    if (start.current !== null && start.current.axis === null) {
      commit();
    }
  };

  const renderHandles = (limits: PanelLimits): ReactNode => {
    const edge = (axis: "width" | "height", className: string) => (
      // A focusable separator: dragging it or its arrow keys resize the panel,
      // and Home and End take that length to its least and most.
      <div
        aria-controls={input.panelId}
        aria-label={EDGE_LABELS[axis]}
        aria-orientation={axis === "width" ? "vertical" : "horizontal"}
        aria-valuemax={limits.max[axis]}
        aria-valuemin={min[axis]}
        aria-valuenow={limits.drawn[axis]}
        className={cn(
          "group/resize absolute z-10 touch-none outline-none",
          className
        )}
        data-slot={`agent-panel-resize-${axis}`}
        onBlur={endKeyResize}
        onKeyDown={(event) => resizeByKey(event, axis)}
        onKeyUp={endKeyResize}
        onLostPointerCapture={onLostPointerCapture}
        onPointerDown={(event) => startDrag(event, axis)}
        onPointerMove={onPointerMove}
        role="separator"
        tabIndex={0}
      >
        <ResizeGrip
          active={dragging === axis || dragging === "both"}
          className={
            axis === "width"
              ? "top-1/2 left-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2"
              : "top-1/2 left-1/2 h-1 w-8 -translate-x-1/2 -translate-y-1/2"
          }
        />
      </div>
    );

    return (
      <>
        {edge(
          "width",
          cn(
            "inset-y-4 w-3 cursor-ew-resize",
            input.inner === "left" ? "-left-1.5" : "-right-1.5"
          )
        )}
        {edge("height", "inset-x-4 -top-1.5 h-3 cursor-ns-resize")}
        {/* The inner top corner changes both lengths at once. It repeats what
            the two edges offer, so it takes no focus of its own. */}
        <div
          aria-hidden
          className={cn(
            "group/resize absolute -top-1.5 z-10 size-4 touch-none",
            input.inner === "left"
              ? "-left-1.5 cursor-nwse-resize"
              : "-right-1.5 cursor-nesw-resize"
          )}
          data-slot="agent-panel-resize-corner"
          onLostPointerCapture={onLostPointerCapture}
          onPointerDown={(event) => startDrag(event, "both")}
          onPointerMove={onPointerMove}
        >
          <ResizeGrip
            active={dragging === "both"}
            className="top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2"
          />
        </div>
      </>
    );
  };

  const currentSize = () => {
    const saved = store.get(agentPanelSizeAtom);
    return {
      width: draftRef.current?.width ?? saved.width,
      height: draftRef.current?.height ?? saved.height,
    };
  };

  return {
    size,
    currentSize,
    resizing: dragging !== null,
    finishKeyResize: endKeyResize,
    renderHandles,
  };
}
