import { useEffect, useRef, type RefObject } from "react";
import { toast } from "sonner";

/** Where a click is still fine while a cell is locked: the cell itself, and dialogs / toasts it opened. */
const ALLOWED = '[role="dialog"], [role="alertdialog"], [data-slot="dialog-overlay"], [data-sonner-toaster]';

/**
 * While `active` (an in-place edit with unsaved changes), ANY press outside `root` — another row, the timeline,
 * the toolbar, anywhere — is swallowed before it reaches the app: the input gets focus back, the cell shakes and
 * a toast says to save or cancel first. Tabbing away brings focus back too.
 */
export function useEditLock(active: boolean, root: RefObject<HTMLElement | null>, input: RefObject<HTMLInputElement | null>, message: string) {
  const msg = useRef(message);
  msg.current = message;

  useEffect(() => {
    if (!active) return;
    let warnedAt = 0;
    const inside = (t: EventTarget | null) => {
      const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
      return !!el && (!!root.current?.contains(el) || !!el.closest(ALLOWED));
    };
    const nudge = () => {
      input.current?.focus();
      root.current?.animate?.(
        [{ transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }],
        { duration: 240 },
      );
      if (Date.now() - warnedAt > 1500) {
        warnedAt = Date.now();
        toast.warning(msg.current);
      }
    };
    // window + capture: runs before React's root listener and Radix's document listeners → nothing else reacts
    const block = (e: Event) => {
      if (inside(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "pointerdown") nudge();
    };
    const types = ["pointerdown", "mousedown", "click", "contextmenu"] as const;
    types.forEach((type) => window.addEventListener(type, block, true));
    // keyboard: focus leaving the cell (Tab) comes back
    const onFocusOut = (e: FocusEvent) => {
      if (!root.current?.contains(e.target as Node)) return;
      if (e.relatedTarget && inside(e.relatedTarget)) return;
      setTimeout(() => {
        // (switching to another window isn't "leaving the cell")
        if (document.hasFocus() && !inside(document.activeElement)) nudge();
      }, 0);
    };
    document.addEventListener("focusout", onFocusOut);
    return () => {
      types.forEach((type) => window.removeEventListener(type, block, true));
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [active, root, input]);
}
