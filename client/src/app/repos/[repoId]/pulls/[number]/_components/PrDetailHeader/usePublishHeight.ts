import React from "react";
import { PR_HEADER_HEIGHT_VAR } from "./constants";

/**
 * Publishes the element's height as a CSS variable on <html>, so sticky elements further down
 * the page (Smart Diff group headers) stick right under the sticky PR header instead of over it.
 */
export function usePublishHeight<T extends HTMLElement>(ref: React.RefObject<T | null>) {
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const update = () => root.style.setProperty(PR_HEADER_HEIGHT_VAR, `${el.offsetHeight}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty(PR_HEADER_HEIGHT_VAR);
    };
  }, [ref]);
}
