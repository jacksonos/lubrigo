import { useEffect, useRef } from 'react';
import { Button } from './kit.tsx';

/** Finger/mouse signature captured as PNG. */
export function SignaturePad({ onChange }: { onChange: (blob: Blob | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);

  useEffect(() => {
    const c = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (dirty.current) ref.current!.toBlob((b) => onChange(b), 'image/png');
  };

  return (
    <div className="space-y-2">
      <canvas
        ref={ref}
        className="h-36 w-full touch-none rounded-lg border border-dashed border-slate-400 bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          const ctx = ref.current!.getContext('2d')!;
          ctx.beginPath();
          ctx.moveTo(...pos(e));
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = ref.current!.getContext('2d')!;
          ctx.lineTo(...pos(e));
          ctx.stroke();
          dirty.current = true;
        }}
        onPointerUp={finish}
        onPointerLeave={finish}
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={() => {
          const c = ref.current!;
          c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
          dirty.current = false;
          onChange(null);
        }}
      >
        Borrar firma
      </Button>
    </div>
  );
}
