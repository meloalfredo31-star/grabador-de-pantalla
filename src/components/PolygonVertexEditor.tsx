import React, { useRef, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Point2D } from '../types/studio';
import { DEFAULT_CUSTOM_POINTS } from '../utils/maskGeometry';

interface PolygonVertexEditorProps {
  points: Point2D[];
  onChange: (points: Point2D[]) => void;
}

export const PolygonVertexEditor: React.FC<PolygonVertexEditorProps> = ({
  points,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const size = 200;

  const clientToNorm = (clientX: number, clientY: number): Point2D => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0.5, y: 0.5 };
    const x = Math.max(0.03, Math.min(0.97, (clientX - rect.left) / rect.width));
    const y = Math.max(0.03, Math.min(0.97, (clientY - rect.top) / rect.height));
    return {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx === null) return;
    const pt = clientToNorm(e.clientX, e.clientY);
    const next = points.map((p, idx) => (idx === draggingIdx ? pt : p));
    onChange(next);
  };

  const handlePointerUp = () => {
    setDraggingIdx(null);
  };

  const insertMidpoint = (edgeIndex: number) => {
    const a = points[edgeIndex];
    const b = points[(edgeIndex + 1) % points.length];
    const mid: Point2D = {
      x: Math.round(((a.x + b.x) / 2) * 100) / 100,
      y: Math.round(((a.y + b.y) / 2) * 100) / 100,
    };
    const next = [...points];
    next.splice(edgeIndex + 1, 0, mid);
    onChange(next);
    setSelectedIdx(edgeIndex + 1);
  };

  const removeVertex = (idx: number) => {
    if (points.length <= 3) return;
    const next = points.filter((_, i) => i !== idx);
    onChange(next);
    setSelectedIdx(null);
  };

  const polyPointsAttr = points
    .map((p) => `${(p.x * size).toFixed(1)},${(p.y * size).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-3 pt-1">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>Vértices ({points.length})</span>
        <div className="flex items-center gap-2">
          {selectedIdx !== null && points.length > 3 && (
            <button
              type="button"
              onClick={() => removeVertex(selectedIdx)}
              className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
              title="Eliminar vértice seleccionado"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Quitar</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onChange(DEFAULT_CUSTOM_POINTS);
              setSelectedIdx(null);
            }}
            className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restablecer</span>
          </button>
        </div>
      </div>

      <div className="relative rounded-lg border border-white/[0.08] bg-[#0B0D12] p-2 flex justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size} ${size}`}
          className="w-48 h-48 touch-none select-none overflow-visible"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {/* Subtle coordinate grid */}
          {[0.25, 0.5, 0.75].map((g) => (
            <React.Fragment key={g}>
              <line
                x1={g * size}
                y1={0}
                x2={g * size}
                y2={size}
                stroke="rgba(148,163,184,0.1)"
                strokeDasharray="3 3"
              />
              <line
                x1={0}
                y1={g * size}
                x2={size}
                y2={g * size}
                stroke="rgba(148,163,184,0.1)"
                strokeDasharray="3 3"
              />
            </React.Fragment>
          ))}

          {/* Polygon fill preview */}
          <polygon
            points={polyPointsAttr}
            fill="rgba(225, 29, 72, 0.16)"
            stroke="rgba(244, 63, 94, 0.85)"
            strokeWidth={2}
          />

          {/* Edge midpoints to insert vertices */}
          {points.length < 14 &&
            points.map((p, idx) => {
              const next = points[(idx + 1) % points.length];
              const mx = ((p.x + next.x) / 2) * size;
              const my = ((p.y + next.y) / 2) * size;
              return (
                <g
                  key={`mid-${idx}`}
                  onClick={() => insertMidpoint(idx)}
                  className="cursor-pointer opacity-60 hover:opacity-100 transition-opacity"
                >
                  <circle cx={mx} cy={my} r={5} fill="#1E293B" stroke="#94A3B8" strokeWidth={1} />
                  <Plus
                    x={mx - 3.5}
                    y={my - 3.5}
                    width={7}
                    height={7}
                    className="text-slate-200 pointer-events-none"
                  />
                </g>
              );
            })}

          {/* Draggable vertices */}
          {points.map((p, idx) => {
            const cx = p.x * size;
            const cy = p.y * size;
            const active = draggingIdx === idx || selectedIdx === idx;
            return (
              <circle
                key={`v-${idx}`}
                cx={cx}
                cy={cy}
                r={active ? 7 : 5.5}
                fill={active ? '#F43F5E' : '#F8FAFC'}
                stroke="#0B0D12"
                strokeWidth={2}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  setDraggingIdx(idx);
                  setSelectedIdx(idx);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  removeVertex(idx);
                }}
              />
            );
          })}
        </svg>
      </div>

      <p className="text-[11px] text-slate-400 leading-relaxed">
        Arrastra los puntos blancos para moldear la máscara. Pulsa un punto <span className="text-slate-200">+</span> para añadir vértices o haz doble clic para eliminar.
      </p>
    </div>
  );
};
