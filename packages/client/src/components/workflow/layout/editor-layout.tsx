import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { cn } from "@wfgraph/shared/utils";
import {
  DESKTOP_CONTROLS_CLEARANCE_HEIGHT_PX,
  DESKTOP_CONTROLS_REACH_PX,
} from "#src/components/flow-elements/controls";
import {
  canvasRevealAtom,
  INSPECTOR_CLEARANCE_PX,
  INSPECTOR_INSET_PX,
  INSPECTOR_WIDTH_PX,
  inspectorOpenAtom,
  inspectorSubjectAtom,
} from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { MobileRevealCovered } from "#src/components/workflow/canvas-reveal/mobile-reveal";
import {
  coveredNodeIds,
  placementNodeIds,
} from "#src/components/workflow/canvas-reveal/reveal-geometry";
import {
  CANVAS_SLOTS,
  measureAgentColumnCovers,
  MIN_USABLE_SIZE,
} from "#src/components/workflow/usable-canvas";
import { requestRevealPlacementAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import { REVIEW_SHEET_DESKTOP_FOOTPRINT } from "#src/components/workflow/review/review-sheet";
import { useAfterCommit, useRegistrationBeforePaint } from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import { isReviewSheetShownAtom } from "#src/lib/workflow-review-store";
import { agentConversationOpenAtom } from "#src/lib/workflow-ui-store";
import {
  AGENT_COLUMN_WIDTH_PX,
  agentColumnWidthAtom,
  clampAgentColumnWidth,
  phoneShowsMapAtom,
} from "./editor-layout-store";
import {
  useFindStepShortcut,
  useOutlineControls,
  useOutlineShortcut,
} from "./use-outline-controls";

/**
 * The outline floating at the top left of the canvas where the editor has no
 * agent: plain rows over the canvas, with no box, capped at the canvas height less the zoom controls'
 * room and scrolling inside itself. A soft shadow in the canvas colour behind
 * its text keeps it legible over cards and connections. It takes the pointer
 * only where its rows are, so the canvas around them stays usable. Hidden, it
 * stays mounted, out of sight and inert, so its folds, filter text and the
 * J and K keys of an open run carry on.
 */
function FloatingOutline({
  hidden,
  children,
}: {
  hidden: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="Outline"
      className="pointer-events-none absolute top-3 left-3 z-10 flex w-72 flex-col [text-shadow:0_0_2px_var(--background),0_0_6px_var(--background)]"
      data-slot={CANVAS_SLOTS.floatingOutline}
      hidden={hidden}
      inert={hidden}
      style={{
        maxHeight: `calc(100% - 12px - ${DESKTOP_CONTROLS_CLEARANCE_HEIGHT_PX}px)`,
      }}
    >
      <div className="pointer-events-auto flex min-h-0 flex-col">
        {children}
      </div>
    </section>
  );
}

/**
 * The Inspector: one card floating at the right edge of the canvas, holding
 * `InspectorContents`. It slides in on `open` and out again without changing
 * the canvas box, so nothing reflows. Closed it stays mounted, out of sight and
 * inert, so the panel keeps its state.
 */
function InspectorCard({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label="Inspector"
      className="absolute z-20 flex flex-col overflow-clip rounded-xl border bg-card shadow-lg transition-transform duration-200 ease-out motion-reduce:transition-none"
      data-open={open}
      data-slot="inspector-card"
      inert={!open}
      style={{
        top: INSPECTOR_INSET_PX,
        right: INSPECTOR_INSET_PX,
        bottom: INSPECTOR_INSET_PX,
        width: INSPECTOR_WIDTH_PX,
        transform: open
          ? "translateX(0)"
          : `translateX(calc(100% + ${INSPECTOR_INSET_PX}px))`,
      }}
    >
      {children}
    </section>
  );
}

/**
 * The width the agent's column draws at on a canvas too narrow for the
 * column's own minimum beside the open Inspector card, in pixels.
 */
const AGENT_COLUMN_NARROW_CANVAS_PX = 240;

/**
 * The canvas width the agent's column leaves free at the least while the
 * review sheet is closed: the Inspector card's clearance and the smallest
 * rectangle a placement can use.
 */
const CANVAS_KEPT_FREE_PX = INSPECTOR_CLEARANCE_PX + MIN_USABLE_SIZE.width;

/**
 * The canvas width the agent's column leaves free at the least while the
 * review sheet is open: the sheet's footprint at its widest, the smallest
 * rectangle a placement can use, and the zoom controls' reach past the
 * column. The column narrows to keep that rectangle for the graph between the
 * controls and the sheet before the sheet narrows.
 */
const CANVAS_KEPT_FREE_BESIDE_REVIEW_SHEET = `calc(${REVIEW_SHEET_DESKTOP_FOOTPRINT} + ${MIN_USABLE_SIZE.width + DESKTOP_CONTROLS_REACH_PX}px)`;

/** The pixels one arrow key press moves the column's edge, and with Shift. */
const RESIZE_STEP_PX = { plain: 16, shift: 64 } as const;

/**
 * The CSS width of the agent's column for a chosen `width`: that width,
 * narrowed where the canvas box could not otherwise keep
 * `--agent-column-kept-free` free, and never below
 * `AGENT_COLUMN_NARROW_CANVAS_PX`. Percentages resolve where the value is
 * read: against the canvas box for the column, the canvas for the zoom
 * controls, and the editor layout for the review sheet, which all have the
 * same width.
 */
function agentColumnCssWidth(width: number): string {
  return `min(${width}px, max(${AGENT_COLUMN_NARROW_CANVAS_PX}px, calc(100% - var(--agent-column-kept-free))))`;
}

/**
 * The editor layout's style while the agent's column shows. It publishes the
 * canvas width the column leaves free as `--agent-column-kept-free`, which
 * grows while the review sheet is open; the column's CSS width as
 * `--agent-column-width`, which the column and the zoom controls read; and the
 * width the column and the zoom controls past it cover from the canvas's left
 * edge as `--agent-column-covered-width`, which the review sheet reads to keep
 * the graph's room beside them. The chosen `width` stays as it is, so the
 * column returns to it when the sheet closes.
 */
function agentColumnWidthStyle(input: {
  width: number;
  reviewSheetShown: boolean;
}): CSSProperties &
  Record<
    | "--agent-column-kept-free"
    | "--agent-column-width"
    | "--agent-column-covered-width",
    string
  > {
  return {
    "--agent-column-kept-free": input.reviewSheetShown
      ? CANVAS_KEPT_FREE_BESIDE_REVIEW_SHEET
      : `${CANVAS_KEPT_FREE_PX}px`,
    "--agent-column-width": agentColumnCssWidth(input.width),
    "--agent-column-covered-width": `calc(var(--agent-column-width) + ${DESKTOP_CONTROLS_REACH_PX}px)`,
  };
}

/**
 * The agent's column over the left edge of the canvas box, full height: the
 * outline at its top, and the agent below it with the prompt line at the
 * column's foot. The open conversation fills the space between the outline
 * and the prompt line, and the outline then takes at most 40% of the column's
 * height and scrolls inside itself; while the conversation is closed the
 * outline takes the room it needs. The column takes its width from
 * `--agent-column-width` on the editor layout. `[` hides the outline and the
 * agent keeps the column. `resizeHandle` sits on the column's right edge.
 */
function AgentColumn({
  outline,
  outlineShown,
  agent,
  resizeHandle,
  columnRef,
}: {
  outline: ReactNode;
  outlineShown: boolean;
  agent: ReactNode;
  resizeHandle: ReactNode;
  columnRef: (element: HTMLDivElement | null) => void;
}) {
  const conversationOpen = useAtomValue(agentConversationOpenAtom);
  return (
    <div
      className="absolute inset-y-0 left-0 z-10 flex flex-col border-r bg-sidebar"
      data-slot={CANVAS_SLOTS.agentColumn}
      id={AGENT_COLUMN_ID}
      ref={columnRef}
      style={{ width: "var(--agent-column-width)" }}
    >
      <section
        aria-label="Outline"
        className={cn(
          "flex min-h-0 flex-col pt-3 pl-1",
          conversationOpen && "max-h-[40%] shrink-0"
        )}
        data-slot="column-outline"
        hidden={!outlineShown}
        inert={!outlineShown}
      >
        {outline}
      </section>
      <div
        className={cn(
          "flex flex-col",
          conversationOpen ? "min-h-0 flex-1" : "mt-auto shrink-0"
        )}
        data-slot="column-agent"
      >
        {agent}
      </div>
      {resizeHandle}
    </div>
  );
}

/** The `id` of the agent's column, which its resize handle names. */
const AGENT_COLUMN_ID = "agent-column";

/**
 * The cards the agent's column and the zoom controls past its edge cover, at
 * the workspace address `addressId` that was showing when they were measured.
 */
type AgentColumnCoveredCards = {
  addressId: string;
  nodeIds: ReadonlySet<string>;
};

type AgentColumnCovers = {
  measure: () => AgentColumnCoveredCards;
  bringOutNewlyCovered: (before: AgentColumnCoveredCards) => void;
};

/**
 * Measures the cards the agent's column and the zoom controls past its edge
 * cover in the canvas box, and brings out the ones a wider column newly
 * covers. `bringOutNewlyCovered` asks the camera to move once, the least it
 * must, to show the cards covered now that were not covered in `before`. It
 * asks nothing when no card is newly covered, which is the case when the
 * column narrowed or kept its width, or when the workspace address changed
 * since `before` was measured.
 */
function useAgentColumnCovers(
  canvasBox: () => HTMLDivElement | null
): AgentColumnCovers {
  const store = useStore();
  const requestPlacement = useSetAtom(requestRevealPlacementAtom);

  const coveredNow = (): string[] => {
    const box = canvasBox();
    return box === null
      ? []
      : coveredNodeIds({
          canvasArea: box,
          covers: measureAgentColumnCovers(box),
        });
  };

  const measure = () => ({
    addressId: store.get(canvasRevealAtom).addressId,
    nodeIds: new Set(coveredNow()),
  });

  const bringOutNewlyCovered = (before: AgentColumnCoveredCards) => {
    const { addressId } = store.get(canvasRevealAtom);
    if (addressId !== before.addressId) {
      return;
    }
    const nodeIds = coveredNow().filter((id) => !before.nodeIds.has(id));
    if (nodeIds.length > 0) {
      requestPlacement({ addressId, nodeIds });
    }
  };

  return { measure, bringOutNewlyCovered };
}

/**
 * The agent column's width as the person resizes it, and what ends a resize.
 * `width` is the chosen width: the stored one, or the one a drag or a key is
 * setting before it is stored. A resize is stored when the pointer lets go or
 * the key comes up, which is also when the camera moves, once, the least it
 * must to bring out any card the column, or the zoom controls past its edge,
 * newly cover.
 */
function useAgentColumnResize(input: {
  column: () => HTMLDivElement | null;
  canvasBox: () => HTMLDivElement | null;
  covers: AgentColumnCovers;
}): {
  width: number;
  dragging: boolean;
  handle: ReactNode;
} {
  const [storedWidth, setStoredWidth] = useAtom(agentColumnWidthAtom);
  const [draftWidth, setDraftWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  // Where a resize started: the pointer's x for a drag, the column's drawn
  // width, and the cards the column and the zoom controls covered then.
  const start = useRef<{
    pointerX: number;
    width: number;
    covered: AgentColumnCoveredCards;
  }>(null);
  const width = draftWidth ?? storedWidth;

  // The widest the column can draw on this canvas, and the width it draws at.
  const limits = () => {
    const box = input.canvasBox()?.getBoundingClientRect().width ?? 0;
    return {
      max: Math.max(
        AGENT_COLUMN_WIDTH_PX.min,
        Math.min(AGENT_COLUMN_WIDTH_PX.max, box - CANVAS_KEPT_FREE_PX)
      ),
      width: input.column()?.getBoundingClientRect().width ?? width,
    };
  };

  const begin = (pointerX: number) => {
    start.current = {
      pointerX,
      width: limits().width,
      covered: input.covers.measure(),
    };
  };

  const commit = () => {
    const begun = start.current;
    start.current = null;
    setDragging(false);
    if (draftWidth !== null) {
      setStoredWidth(draftWidth);
      setDraftWidth(null);
    }
    if (begun !== null) {
      input.covers.bringOutNewlyCovered(begun.covered);
    }
  };

  const resizeTo = (next: number) => {
    setDraftWidth(Math.min(limits().max, clampAgentColumnWidth(next)));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    begin(event.clientX);
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const begun = start.current;
    if (begun === null || !dragging) {
      return;
    }
    resizeTo(begun.width + event.clientX - begun.pointerX);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? RESIZE_STEP_PX.shift : RESIZE_STEP_PX.plain;
    const current = draftWidth ?? limits().width;
    const next =
      event.key === "ArrowLeft"
        ? current - step
        : event.key === "ArrowRight"
          ? current + step
          : event.key === "Home"
            ? AGENT_COLUMN_WIDTH_PX.min
            : event.key === "End"
              ? AGENT_COLUMN_WIDTH_PX.max
              : null;
    if (next === null) {
      return;
    }
    event.preventDefault();
    if (start.current === null) {
      begin(0);
    }
    resizeTo(next);
  };

  // A key resize is stored when the key comes up, or when focus leaves the
  // edge first.
  const endKeyResize = () => {
    if (start.current !== null && !dragging) {
      commit();
    }
  };

  const handle = (
    // A focusable separator: dragging it or its arrow keys resize the column,
    // Home and End take it to its narrowest and widest. Its 8px target
    // straddles the column's border, and a line marks it on hover and focus.
    <div
      aria-controls={AGENT_COLUMN_ID}
      aria-label="Resize the agent column"
      aria-orientation="vertical"
      aria-valuemax={AGENT_COLUMN_WIDTH_PX.max}
      aria-valuemin={AGENT_COLUMN_WIDTH_PX.min}
      aria-valuenow={width}
      className={cn(
        "group/resize absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none",
        "after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-ring after:opacity-0 after:transition-opacity after:duration-150 hover:after:opacity-100 focus-visible:after:opacity-100 motion-reduce:after:transition-none",
        dragging && "after:opacity-100"
      )}
      data-slot="agent-column-resize"
      onBlur={endKeyResize}
      onKeyDown={onKeyDown}
      onKeyUp={endKeyResize}
      onLostPointerCapture={() => {
        if (dragging) {
          commit();
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      role="separator"
      tabIndex={0}
    />
  );

  return { width, dragging, handle };
}

/**
 * While the review sheet is open the agent's column draws narrower, and when
 * the sheet closes the column widens back to its chosen width. Once the wider
 * column is laid out, the camera moves once, the least it must, to bring out
 * any card the column or the zoom controls past its edge newly cover, as it
 * does after a resize. The cards covered before are measured inside the store
 * write that closes the sheet: a subscription held while the sheet shows runs
 * there, before React renders the wider column, so the DOM still holds the
 * narrow one. A phone has no column.
 */
function useReviewSheetClosePlacement(input: {
  enabled: boolean;
  covers: AgentColumnCovers;
}): void {
  const store = useStore();
  const shown = useAtomValue(isReviewSheetShownAtom);
  const watching = input.enabled && shown;
  const coveredBeforeClose = useRef<AgentColumnCoveredCards | null>(null);

  useRegistrationBeforePaint(watching, () =>
    watching
      ? store.sub(isReviewSheetShownAtom, () => {
          if (!store.get(isReviewSheetShownAtom)) {
            coveredBeforeClose.current = input.covers.measure();
          }
        })
      : () => {}
  );

  useAfterCommit(shown, () => {
    const before = coveredBeforeClose.current;
    coveredBeforeClose.current = null;
    if (!shown && before !== null) {
      input.covers.bringOutNewlyCovered(before);
    }
  });
}

/**
 * Each time the Inspector card opens on a subject, including again after its
 * X closed it and when a phone widens to show the card, asks the canvas camera
 * to show the subject's nodes beside the card. The camera moves only when the
 * card would cover them. A phone has no card.
 */
function useInspectorPlacement(input: { enabled: boolean }): void {
  const store = useStore();
  const requestPlacement = useSetAtom(requestRevealPlacementAtom);
  const open = useAtomValue(inspectorOpenAtom);
  const { addressId } = useAtomValue(canvasRevealAtom);
  const subject = useAtomValue(inspectorSubjectAtom);
  const openSubjectKey =
    input.enabled && open ? `${addressId}|${subject?.key ?? ""}` : null;
  useAfterCommit(openSubjectKey, () => {
    if (openSubjectKey === null) {
      return;
    }
    const nodeIds = placementNodeIds(
      store.get(inspectorSubjectAtom)?.placement
    );
    if (nodeIds.length > 0) {
      requestPlacement({
        addressId: store.get(canvasRevealAtom).addressId,
        nodeIds,
      });
    }
  });
}

/**
 * The editor below the toolbar on a phone: the outline fills the width, and
 * the toolbar's Map shows the canvas in its place. The canvas stays mounted
 * under the outline, so its camera and selection survive the switch; it leaves
 * keyboard and screen reader navigation while the outline covers it. Details
 * open as sheets over either one. The agent's prompt line sits below this box
 * rather than over it, so the outline and the map scroll clear of it.
 */
function PhoneMain({
  outline,
  phone,
  showsMap,
  children,
}: {
  outline: ReactNode;
  phone: ReactNode;
  showsMap: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="relative min-h-[min(20rem,40dvh)] min-w-0 flex-1"
      data-slot={CANVAS_SLOTS.canvasBox}
    >
      <div className="contents" inert={!showsMap}>
        {children}
      </div>
      {showsMap ? null : (
        <MobileRevealCovered>
          <section
            aria-label="Outline"
            className="absolute inset-0 z-10 flex flex-col bg-sidebar"
            data-slot="phone-outline"
          >
            {outline}
          </section>
        </MobileRevealCovered>
      )}
      {phone}
    </div>
  );
}

/**
 * The editor below the toolbar. At `md` and wider the canvas fills it, and
 * everything else sits over the canvas: the agent's column at the left edge,
 * holding the outline above the agent, and the Inspector card at the right
 * while the Inspector has a subject. Where the editor has no agent the outline
 * floats at the top left instead. The outline comes first in Tab order, then
 * the agent, the canvas and the Inspector. `[` hides and shows the outline.
 */
export function EditorLayout({
  outline,
  canvas,
  inspector,
  composer,
  phone,
  overlay,
}: {
  outline: ReactNode;
  canvas: ReactNode;
  /** What the Inspector card holds, `InspectorContents`. */
  inspector: ReactNode;
  /**
   * The build agent: its prompt line and conversation. At `md` and wider it
   * sits in the column at the left of the canvas, below the outline, and on a
   * phone below the main view. Absent where the editor offers no agent.
   */
  composer?: ReactNode;
  /** What a phone layers over the outline or the canvas: the sheets that show details. */
  phone?: ReactNode;
  /** What shows over the canvas, the review sheet. */
  overlay?: ReactNode;
}) {
  const controls = useOutlineControls();
  const isMobile = useIsMobile();
  const showsMap = useAtomValue(phoneShowsMapAtom);
  useOutlineShortcut(controls);
  useFindStepShortcut(controls);
  const inspectorOpen = useAtomValue(inspectorOpenAtom);
  const reviewSheetShown = useAtomValue(isReviewSheetShownAtom);
  useInspectorPlacement({ enabled: !isMobile });
  const hasColumn = composer !== undefined && composer !== null;
  const column = useRef<HTMLDivElement | null>(null);
  const canvasBox = useRef<HTMLDivElement | null>(null);
  const covers = useAgentColumnCovers(() => canvasBox.current);
  const resize = useAgentColumnResize({
    column: () => column.current,
    canvasBox: () => canvasBox.current,
    covers,
  });
  useReviewSheetClosePlacement({ enabled: !isMobile && hasColumn, covers });
  if (isMobile) {
    return (
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        data-slot="editor-layout"
      >
        <PhoneMain outline={outline} phone={phone} showsMap={showsMap}>
          {canvas}
        </PhoneMain>
        {composer ? (
          <div className="shrink-0" data-slot="phone-composer">
            {composer}
          </div>
        ) : null}
        {overlay}
      </div>
    );
  }
  // `overflow-clip` keeps the closed Inspector out of sight past the canvas
  // box's right edge, and leaves the box no scroll container for a focused
  // control to scroll.
  return (
    <div
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1",
        resize.dragging && "cursor-col-resize select-none"
      )}
      data-slot="editor-layout"
      style={
        hasColumn
          ? agentColumnWidthStyle({ width: resize.width, reviewSheetShown })
          : undefined
      }
    >
      <div
        className="relative min-h-[min(20rem,40dvh)] min-w-0 flex-1 overflow-clip"
        data-slot={CANVAS_SLOTS.canvasBox}
        ref={canvasBox}
      >
        {hasColumn ? (
          <AgentColumn
            agent={composer}
            columnRef={(element) => {
              column.current = element;
            }}
            outline={outline}
            outlineShown={controls.shown}
            resizeHandle={resize.handle}
          />
        ) : (
          <FloatingOutline hidden={!controls.shown}>{outline}</FloatingOutline>
        )}
        {canvas}
        <InspectorCard open={inspectorOpen}>{inspector}</InspectorCard>
      </div>
      {overlay}
    </div>
  );
}
