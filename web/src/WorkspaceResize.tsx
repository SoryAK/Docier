import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/** A size known now, or one read from the page once it is laid out. */
type Measure = number | (() => number);
const sizeOf = (measure: Measure) => Math.round(typeof measure === "function" ? measure() : measure);

/**
 * A gap between panels that resizes them: drag it, or focus it and use the arrow keys
 * (Shift for bigger steps). Double-click or Enter puts the size back. It sits in the 8px
 * gap and takes no room of its own.
 */
export function ResizeGap({
  axis,
  label,
  value,
  min,
  max,
  className = "",
  onStart,
  onDrag,
  onDrop,
  onCancel,
  onStep,
  onReset,
}: {
  /** x moves left and right (between columns); y moves up and down. */
  axis: "x" | "y";
  label: string;
  value: Measure;
  min: number;
  max: Measure;
  className?: string;
  onStart: () => void;
  /** How far the gap has moved since the drag began, in px: right or down is positive. */
  onDrag: (delta: number) => void;
  onDrop: (delta: number) => void;
  onCancel: () => void;
  onStep: (delta: number) => void;
  onReset: () => void;
}) {
  const start = useRef<{ id: number; at: number } | null>(null);
  const self = useRef<HTMLDivElement>(null);
  // Sizes read from the page are read after it is drawn, and again on focus, so they say what is there.
  const report = () => {
    self.current?.setAttribute("aria-valuenow", String(sizeOf(value)));
    self.current?.setAttribute("aria-valuemax", String(Math.max(min, sizeOf(max))));
  };
  useLayoutEffect(report);
  const [dragging, setDragging] = useState(false);
  const along = (event: PointerEvent) => (axis === "x" ? event.clientX : event.clientY);

  function end(event: PointerEvent, keep: boolean) {
    const from = start.current;
    if (!from || from.id !== event.pointerId) return;
    start.current = null;
    setDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    const delta = along(event) - from.at;
    // A press without a move changes nothing.
    if (keep && delta !== 0) onDrop(delta);
    else onCancel();
  }

  function onKeyDown(event: KeyboardEvent) {
    const back = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const on = axis === "x" ? "ArrowRight" : "ArrowDown";
    if (event.key === back || event.key === on) {
      event.preventDefault();
      const step = event.shiftKey ? 64 : 16;
      onStep(event.key === on ? step : -step);
    } else if (event.key === "Enter") {
      event.preventDefault();
      onReset();
    }
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      ref={self}
      aria-valuemin={min}
      onFocus={report}
      title={`${label}: drag, or use the arrow keys. Double-click to put it back.`}
      className={`home-ws-gap is-${axis}${dragging ? " is-dragging" : ""}${className ? ` ${className}` : ""}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start.current = { id: event.pointerId, at: along(event) };
        setDragging(true);
        onStart();
      }}
      onPointerMove={(event) => {
        const from = start.current;
        if (from && from.id === event.pointerId) onDrag(along(event) - from.at);
      }}
      onPointerUp={(event) => end(event, true)}
      onPointerCancel={(event) => end(event, false)}
      onLostPointerCapture={(event) => end(event, false)}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
