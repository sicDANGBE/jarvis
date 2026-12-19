import { useLayoutEffect, type RefObject } from "react";

import type { BrowserBounds } from "../../../contracts/browser";
import { PANE_RESIZING_EVENT } from "../../ui/pane-resize-handle";

/**
 * Keeps a native view (built-in browser #28, draw.io #29) over `element`: reports its rectangle on
 * every resize, and null when the panel goes away so the main process hides the view.
 *
 * A native view sits above the page and takes the pointer: it starts after the side panel's
 * resize handle, so the whole edge can be dragged, and it hides while a pane is being resized.
 */
export function useNativeViewBounds(
  element: RefObject<HTMLElement | null>,
  setBounds: ((bounds: BrowserBounds | null) => Promise<void>) | undefined,
): void {
  useLayoutEffect(() => {
    const target = element.current;
    if (!setBounds || !target) return undefined;
    let frame = 0;
    let resizing = false;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (resizing) return;
        const rect = target.getBoundingClientRect();
        const handle = document.querySelector(".workbench__resize-handle")?.getBoundingClientRect();
        const left =
          handle && handle.right > rect.left && handle.left <= rect.left ? handle.right : rect.left;
        setBounds({
          x: left,
          y: rect.top,
          width: Math.max(0, rect.right - left),
          height: rect.height,
        }).catch(() => undefined);
      });
    };
    const onResizing = (event: Event) => {
      resizing = (event as CustomEvent<boolean>).detail;
      if (resizing) {
        cancelAnimationFrame(frame);
        setBounds(null).catch(() => undefined);
      } else report();
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(target);
    window.addEventListener("resize", report);
    window.addEventListener(PANE_RESIZING_EVENT, onResizing);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", report);
      window.removeEventListener(PANE_RESIZING_EVENT, onResizing);
      setBounds(null).catch(() => undefined);
    };
  }, [element, setBounds]);
}
