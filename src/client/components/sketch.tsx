import { useEffect, useRef, useState, type PointerEvent } from "react";
import { PEN_COLORS, PEN_WIDTHS, type Stroke } from "../../shared/protocol";

const GRID = 1000;
/** Skip points closer than this (in grid units) to keep sketches small. */
const MIN_STEP = 4;

function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, scale: number, upTo = stroke.p.length) {
  const p = stroke.p;
  ctx.strokeStyle = ctx.fillStyle = PEN_COLORS[stroke.c];
  ctx.lineWidth = PEN_WIDTHS[stroke.w] * scale;
  if (upTo <= 2) {
    ctx.beginPath();
    ctx.arc(p[0] * scale, p[1] * scale, (PEN_WIDTHS[stroke.w] * scale) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0] * scale, p[1] * scale);
  for (let i = 2; i < upTo; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale);
  ctx.stroke();
}

/** Size a canvas's backing store to its CSS size and pixel ratio; returns the grid-to-pixel scale. */
function fitCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; scale: number } {
  const ratio = window.devicePixelRatio || 1;
  const size = canvas.clientWidth * ratio;
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  return { ctx, scale: size / GRID };
}

function paint(canvas: HTMLCanvasElement, strokes: Stroke[], progress = 1) {
  const { ctx, scale } = fitCanvas(canvas);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const total = strokes.reduce((n, s) => n + s.p.length, 0);
  let budget = Math.ceil(total * progress);
  for (const stroke of strokes) {
    if (budget <= 0) break;
    const upTo = Math.min(stroke.p.length, Math.max(2, budget - (budget % 2)));
    drawStroke(ctx, stroke, scale, upTo);
    budget -= stroke.p.length;
  }
}

/** Shows a finished sketch. With `replay`, draws it stroke by stroke first. */
export function SketchView({ strokes, replay = false }: { strokes: Stroke[]; replay?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (!replay) {
      paint(canvas, strokes);
      const onResize = () => paint(canvas, strokes);
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
    }
    const duration = 2500;
    const started = performance.now();
    let frame = requestAnimationFrame(function step(time) {
      const progress = Math.min(1, (time - started) / duration);
      paint(canvas, strokes, progress);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [strokes, replay]);

  return <canvas ref={ref} className="sketch" />;
}

/** The drawing surface on a phone: four pens, two widths, undo and clear. */
export function SketchPad({ onChange }: { onChange: (strokes: Stroke[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(0);
  const [width, setWidth] = useState(0);
  const drawing = useRef<Stroke | null>(null);

  useEffect(() => {
    if (ref.current) paint(ref.current, strokes);
    onChange(strokes);
  }, [strokes, onChange]);

  useEffect(() => {
    const onResize = () => ref.current && paint(ref.current, strokes);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [strokes]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [
      Math.round(((event.clientX - rect.left) / rect.width) * GRID),
      Math.round(((event.clientY - rect.top) / rect.height) * GRID),
    ];
  };

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = { c: color, w: width, p: point(event) };
    const { ctx, scale } = fitCanvas(event.currentTarget);
    drawStroke(ctx, drawing.current, scale);
  };

  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const stroke = drawing.current;
    if (!stroke) return;
    const [x, y] = point(event);
    const n = stroke.p.length;
    if (Math.hypot(x - stroke.p[n - 2], y - stroke.p[n - 1]) < MIN_STEP) return;
    stroke.p.push(x, y);
    // Draw just the new segment; the full repaint happens when the stroke ends.
    const { ctx, scale } = fitCanvas(event.currentTarget);
    ctx.strokeStyle = PEN_COLORS[stroke.c];
    ctx.lineWidth = PEN_WIDTHS[stroke.w] * scale;
    ctx.beginPath();
    ctx.moveTo(stroke.p[n - 2] * scale, stroke.p[n - 1] * scale);
    ctx.lineTo(x * scale, y * scale);
    ctx.stroke();
  };

  const onUp = () => {
    const stroke = drawing.current;
    drawing.current = null;
    if (stroke) setStrokes((s) => [...s, stroke]);
  };

  return (
    <div className="pad">
      <canvas
        ref={ref}
        className="sketch sketch--live"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      <div className="tools">
        {PEN_COLORS.map((c, i) => (
          <button
            key={c}
            className={`swatch ${i === color ? "is-on" : ""}`}
            style={{ background: c }}
            aria-label={`Colour ${i + 1}`}
            onClick={() => setColor(i)}
          />
        ))}
        <span className="tools__gap" />
        {PEN_WIDTHS.map((w, i) => (
          <button
            key={w}
            className={`pen ${i === width ? "is-on" : ""}`}
            aria-label={i === 0 ? "Thin pen" : "Thick pen"}
            onClick={() => setWidth(i)}
          >
            <span style={{ width: w * 0.9, height: w * 0.9 }} />
          </button>
        ))}
        <span className="tools__gap" />
        <button className="tool" onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length}>
          Undo
        </button>
        <button className="tool" onClick={() => setStrokes([])} disabled={!strokes.length}>
          Clear
        </button>
      </div>
    </div>
  );
}
