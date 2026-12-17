import { useEffect, useRef } from 'react';
import { angleAt, drawFrame, type DiscLook } from '../lib/render';

type Props = {
  image: HTMLImageElement;
  look: DiscLook;
  rpm: number;
  onPan: (dx: number, dy: number) => void;
  onZoom: (deltaY: number) => void;
  /** Change this value to restart the spin from angle 0. */
  restartKey?: string | number | null;
  /** When set, the spin repeats every so many seconds. */
  loopSeconds?: number | null;
};

/** Live preview. It draws with the same function the exporters use. */
export function DiscCanvas({
  image,
  look,
  rpm,
  onPan,
  onZoom,
  restartKey = null,
  loopSeconds = null,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ image, look, rpm, loopSeconds });
  latest.current = { image, look, rpm, loopSeconds };
  const startRef = useRef(performance.now());
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (restartKey !== null) startRef.current = performance.now();
  }, [restartKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frameId = 0;

    const loop = () => {
      const current = latest.current;
      const cssSize = canvas.clientWidth || 480;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const resolution = Math.max(320, Math.round(cssSize * ratio));
      if (canvas.width !== resolution) {
        canvas.width = resolution;
        canvas.height = resolution;
      }
      let seconds = (performance.now() - startRef.current) / 1000;
      if (current.loopSeconds && current.loopSeconds > 0) {
        seconds %= current.loopSeconds;
      }
      drawFrame(
        ctx,
        { ...current.look, rpm: current.rpm, size: resolution },
        current.image,
        angleAt(seconds, current.rpm),
      );
      frameId = requestAnimationFrame(loop);
    };

    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handler = (event: WheelEvent) => {
      event.preventDefault();
      onZoom(event.deltaY);
    };
    canvas.addEventListener('wheel', handler, { passive: false });
    return () => canvas.removeEventListener('wheel', handler);
  }, [onZoom]);

  return (
    <canvas
      ref={canvasRef}
      className="disc-canvas"
      title="Drag to move the image, scroll to zoom"
      onPointerDown={(event) => {
        drag.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const last = drag.current;
        if (!last) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const dx = (event.clientX - last.x) / rect.width;
        const dy = (event.clientY - last.y) / rect.height;
        if (dx === 0 && dy === 0) return;
        drag.current = { x: event.clientX, y: event.clientY };
        onPan(dx, dy);
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    />
  );
}
