import type { PointerEvent as RPointerEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A column's / panel's border: drag (or arrow keys) to resize, double-click resets. Default look = a thin header strip. */
export function ResizeHandle({
  width,
  min,
  max,
  def,
  onChange,
  label,
  reverse,
  className,
  children,
}: {
  width: number;
  min: number;
  max: number;
  def: number;
  onChange(w: number): void;
  label: string;
  /** Handle on the LEFT edge (a right-side panel): dragging left grows it. */
  reverse?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const dir = reverse ? -1 : 1;
  const clamp = (w: number) => Math.min(max, Math.max(min, Math.round(w)));
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) =>
      onChange(clamp(startW + dir * (ev.clientX - startX)));
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    document.body.style.cursor = "col-resize";
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={label}
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()} // not a row click (no jump to the bar)
      onDoubleClick={() => onChange(def)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onChange(clamp(width - dir * 16));
        if (e.key === "ArrowRight") onChange(clamp(width + dir * 16));
      }}
      className={cn(
        "absolute top-0 -right-1 z-50 h-full w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-primary after:opacity-0 hover:after:opacity-60 focus-visible:after:opacity-100",
        className,
      )}
    >
      {children}
    </div>
  );
}
