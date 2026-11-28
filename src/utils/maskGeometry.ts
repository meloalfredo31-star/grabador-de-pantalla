import type { CameraMaskConfig, MaskPresetId, Point2D } from '../types/studio';

export interface MaskPresetMeta {
  id: MaskPresetId;
  label: string;
}

export const MASK_PRESETS: MaskPresetMeta[] = [
  { id: 'circle', label: 'Circular' },
  { id: 'rounded-rect', label: 'Cuadrada' },
  { id: 'hexagon', label: 'Hexágono' },
  { id: 'octagon', label: 'Octágono' },
  { id: 'diamond', label: 'Rombo' },
  { id: 'triangle', label: 'Triángulo' },
  { id: 'pentagon', label: 'Pentágono' },
  { id: 'star', label: 'Estrella' },
  { id: 'shield', label: 'Escudo' },
  { id: 'custom-polygon', label: 'Polígono libre' },
];

export const DEFAULT_CUSTOM_POINTS: Point2D[] = [
  { x: 0.5, y: 0.04 },
  { x: 0.94, y: 0.28 },
  { x: 0.82, y: 0.9 },
  { x: 0.18, y: 0.9 },
  { x: 0.06, y: 0.28 },
];

export function generateRegularPolygonPoints(sides: number, rotationDeg = 0): Point2D[] {
  const count = Math.max(3, Math.min(12, Math.round(sides)));
  const radOffset = ((rotationDeg - 90) * Math.PI) / 180;
  const radius = 0.48;
  const pts: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const angle = radOffset + (i * 2 * Math.PI) / count;
    pts.push({
      x: 0.5 + radius * Math.cos(angle),
      y: 0.5 + radius * Math.sin(angle),
    });
  }
  return pts;
}

export function generateStarPoints(
  arms: number,
  innerRatio = 0.48,
  rotationDeg = 0
): Point2D[] {
  const count = Math.max(4, Math.min(12, Math.round(arms)));
  const radOffset = ((rotationDeg - 90) * Math.PI) / 180;
  const outerR = 0.48;
  const innerR = outerR * Math.max(0.2, Math.min(0.85, innerRatio));
  const pts: Point2D[] = [];
  const total = count * 2;
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = radOffset + (i * 2 * Math.PI) / total;
    pts.push({
      x: 0.5 + r * Math.cos(angle),
      y: 0.5 + r * Math.sin(angle),
    });
  }
  return pts;
}

export function getShieldPoints(rotationDeg = 0): Point2D[] {
  const base: Point2D[] = [
    { x: 0.5, y: 0.04 },
    { x: 0.92, y: 0.16 },
    { x: 0.88, y: 0.58 },
    { x: 0.5, y: 0.96 },
    { x: 0.12, y: 0.58 },
    { x: 0.08, y: 0.16 },
  ];
  if (rotationDeg === 0) return base;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return base.map((p) => {
    const dx = p.x - 0.5;
    const dy = p.y - 0.5;
    return {
      x: 0.5 + dx * cos - dy * sin,
      y: 0.5 + dx * sin + dy * cos,
    };
  });
}

export function getMaskPolygonPoints(mask: CameraMaskConfig): Point2D[] {
  switch (mask.preset) {
    case 'hexagon':
      return generateRegularPolygonPoints(6, mask.polygonRotation);
    case 'octagon':
      return generateRegularPolygonPoints(8, mask.polygonRotation + 22.5);
    case 'diamond':
      return generateRegularPolygonPoints(4, mask.polygonRotation);
    case 'triangle':
      return generateRegularPolygonPoints(3, mask.polygonRotation);
    case 'pentagon':
      return generateRegularPolygonPoints(5, mask.polygonRotation);
    case 'star':
      return generateStarPoints(mask.polygonSides || 5, mask.starInnerRatio, mask.polygonRotation);
    case 'shield':
      return getShieldPoints(mask.polygonRotation);
    case 'custom-polygon':
      return mask.customPoints.length >= 3 ? mask.customPoints : DEFAULT_CUSTOM_POINTS;
    default:
      return generateRegularPolygonPoints(mask.polygonSides || 6, mask.polygonRotation);
  }
}

/**
 * Generates an SVG path string (`d`) in pixel coordinates [0..width, 0..height]
 * with optional corner smoothing for polygons and rounded-rect.
 */
export function getMaskSvgPath(mask: CameraMaskConfig, width: number, height: number): string {
  const w = Math.max(1, width);
  const h = Math.max(1, height);

  if (mask.preset === 'circle') {
    const rx = w / 2;
    const ry = h / 2;
    return `M ${rx},0 A ${rx},${ry} 0 1,0 ${rx},${h} A ${rx},${ry} 0 1,0 ${rx},0 Z`;
  }

  if (mask.preset === 'rounded-rect') {
    const maxR = Math.min(w, h) / 2;
    const r = Math.min(maxR, (mask.cornerRadius / 50) * maxR);
    if (r <= 0.5) {
      return `M 0,0 L ${w},0 L ${w},${h} L 0,${h} Z`;
    }
    return [
      `M ${r},0`,
      `L ${w - r},0`,
      `Q ${w},0 ${w},${r}`,
      `L ${w},${h - r}`,
      `Q ${w},${h} ${w - r},${h}`,
      `L ${r},${h}`,
      `Q 0,${h} 0,${h - r}`,
      `L 0,${r}`,
      `Q 0,0 ${r},0`,
      'Z',
    ].join(' ');
  }

  const pts = getMaskPolygonPoints(mask).map((p) => ({
    x: p.x * w,
    y: p.y * h,
  }));

  if (pts.length < 3) return `M 0,0 L ${w},0 L ${w},${h} L 0,${h} Z`;

  const roundFactor = Math.max(0, Math.min(0.42, (mask.cornerRadius / 50) * 0.42));
  if (roundFactor <= 0.01) {
    return (
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(' ') + ' Z'
    );
  }

  const parts: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const pStartX = curr.x + v1x * roundFactor;
    const pStartY = curr.y + v1y * roundFactor;
    const pEndX = curr.x + v2x * roundFactor;
    const pEndY = curr.y + v2y * roundFactor;

    if (i === 0) {
      parts.push(`M ${pStartX.toFixed(2)},${pStartY.toFixed(2)}`);
    } else {
      parts.push(`L ${pStartX.toFixed(2)},${pStartY.toFixed(2)}`);
    }
    parts.push(
      `Q ${curr.x.toFixed(2)},${curr.y.toFixed(2)} ${pEndX.toFixed(2)},${pEndY.toFixed(2)}`
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Traces the exact same camera mask path directly onto a Canvas 2D context
 * at (x, y, width, height) for frame-accurate recording composition.
 */
export function traceMaskPathOnCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  mask: CameraMaskConfig
): void {
  ctx.beginPath();

  if (mask.preset === 'circle') {
    ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }

  if (mask.preset === 'rounded-rect') {
    const maxR = Math.min(width, height) / 2;
    const r = Math.min(maxR, (mask.cornerRadius / 50) * maxR);
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, width, height, r);
    } else {
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + width - r, y);
      ctx.quadraticCurveTo(x + width, y, x + width, y + r);
      ctx.lineTo(x + width, y + height - r);
      ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
      ctx.lineTo(x + r, y + height);
      ctx.quadraticCurveTo(x, y + height, x, y + height - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
    return;
  }

  const pts = getMaskPolygonPoints(mask).map((p) => ({
    x: x + p.x * width,
    y: y + p.y * height,
  }));

  if (pts.length < 3) {
    ctx.rect(x, y, width, height);
    return;
  }

  const roundFactor = Math.max(0, Math.min(0.42, (mask.cornerRadius / 50) * 0.42));
  if (roundFactor <= 0.01) {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    return;
  }

  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];

    const pStartX = curr.x + (prev.x - curr.x) * roundFactor;
    const pStartY = curr.y + (prev.y - curr.y) * roundFactor;
    const pEndX = curr.x + (next.x - curr.x) * roundFactor;
    const pEndY = curr.y + (next.y - curr.y) * roundFactor;

    if (i === 0) {
      ctx.moveTo(pStartX, pStartY);
    } else {
      ctx.lineTo(pStartX, pStartY);
    }
    ctx.quadraticCurveTo(curr.x, curr.y, pEndX, pEndY);
  }
  ctx.closePath();
}
