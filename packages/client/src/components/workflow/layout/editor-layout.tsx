import { useAtomValue, useSetAtom, useStore } from "jotai";
import type { ReactNode } from "react";
import { DESKTOP_CONTROLS_CLEARANCE_HEIGHT_PX } from "#src/components/flow-elements/controls";
import {
  canvasRevealAtom,
  INSPECTOR_INSET_PX,
  INSPECTOR_WIDTH_PX,
  inspectorOpenAtom,
  inspectorSubjectAtom,
} from "#src/components/workflow/canvas-reveal/canvas-reveal-state";
import { MobileRevealCovered } from "#src/components/workflow/canvas-reveal/mobile-reveal";
import { placementNodeIds } from "#src/components/workflow/canvas-reveal/reveal-geometry";
import { CANVAS_SLOTS } from "#src/components/workflow/usable-canvas";
import { requestRevealPlacementAtom } from "#src/components/workflow/canvas-reveal/reveal-requests";
import { useAfterCommit } from "#src/hooks/effects";
import { useIsMobile } from "#src/hooks/use-mobile";
import { phoneShowsMapAtom } from "./editor-layout-store";
import {
  useFindStepShortcut,
  useOutlineControls,
  useOutlineShortcut,
} from "./use-outline-controls";

/** The floating outline's inset from the canvas's top and left edges, in pixels. */
const FLOATING_OUTLINE_INSET_PX = 12;

/** The floating outline's width, in pixels. */
const FLOATING_OUTLINE_WIDTH_PX = 288;

/**
 * How far the floating outline reaches from the canvas's left edge while it
 * shows, in pixels. The agent's panel keeps room for the graph past it.
 */
export const FLOATING_OUTLINE_REACH_PX =
  FLOATING_OUTLINE_INSET_PX + FLOATING_OUTLINE_WIDTH_PX;

/**
 * The outline floating at the top left of the canvas: plain rows over the
 * canvas, with no box, capped at the canvas height less the zoom controls'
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
      className="pointer-events-none absolute z-10 flex flex-col [text-shadow:0_0_2px_var(--background),0_0_6px_var(--background)]"
      data-slot={CANVAS_SLOTS.floatingOutline}
      hidden={hidden}
      inert={hidden}
      style={{
        top: FLOATING_OUTLINE_INSET_PX,
        left: FLOATING_OUTLINE_INSET_PX,
        width: FLOATING_OUTLINE_WIDTH_PX,
        maxHeight: `calc(100% - ${FLOATING_OUTLINE_INSET_PX}px - ${DESKTOP_CONTROLS_CLEARANCE_HEIGHT_PX}px)`,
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
 * everything else floats over the canvas: the outline at the top left, the
 * build agent's panel in a bottom corner while it is open, and the Inspector
 * card at the right while the Inspector has a subject. The outline comes first
 * in Tab order, then the canvas, the agent and the Inspector. `[` hides and
 * shows the outline.
 */
export function EditorLayout({
  outline,
  canvas,
  inspector,
  agent,
  phone,
  overlay,
}: {
  outline: ReactNode;
  canvas: ReactNode;
  /** What the Inspector card holds, `InspectorContents`. */
  inspector: ReactNode;
  /**
   * The build agent. At `md` and wider it places its own floating panel over
   * the canvas box, and on a phone its prompt line sits below the main view.
   * Absent where the editor offers no agent.
   */
  agent?: ReactNode;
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
  useInspectorPlacement({ enabled: !isMobile });
  if (isMobile) {
    return (
      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        data-slot="editor-layout"
      >
        <PhoneMain outline={outline} phone={phone} showsMap={showsMap}>
          {canvas}
        </PhoneMain>
        {agent ? (
          <div className="shrink-0" data-slot="phone-composer">
            {agent}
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
      className="relative flex min-h-0 min-w-0 flex-1"
      data-slot="editor-layout"
    >
      <div
        className="relative min-h-[min(20rem,40dvh)] min-w-0 flex-1 overflow-clip"
        data-slot={CANVAS_SLOTS.canvasBox}
      >
        <FloatingOutline hidden={!controls.shown}>{outline}</FloatingOutline>
        {canvas}
        {agent}
        <InspectorCard open={inspectorOpen}>{inspector}</InspectorCard>
      </div>
      {overlay}
    </div>
  );
}
