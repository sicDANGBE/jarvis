import { useLayoutEffect, type RefObject } from "react";

import type { BrowserBounds } from "../../../contracts/browser";

/**
 * Keeps a native view (built-in browser #28, draw.io #29) over `element`: reports its rectangle on
 * every resize, and null when the panel goes away so the main process hides the view.
 */
export function useNativeViewBounds(
  element: RefObject<HTMLElement | null>,
  setBounds: ((bounds: BrowserBounds | null) => Promise<void>) | undefined,
): void {
  useLayoutEffect(() => {
    const target = element.current;
    if (!setBounds || !target) return undefined;
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = target.getBoundingClientRect();
        setBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }).catch(
          () => undefined,
        );
      });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(target);
    window.addEventListener("resize", report);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", report);
      setBounds(null).catch(() => undefined);
    };
  }, [element, setBounds]);
}
