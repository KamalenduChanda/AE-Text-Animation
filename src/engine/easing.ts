import type { EasingSpec } from '../types/animation';

function clamp01(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

function cubicBezierSample(a1: number, a2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * t * a1 + 3 * inv * t * t * a2 + t * t * t;
}

function cubicBezierSlope(a1: number, a2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * a1 + 6 * inv * t * (a2 - a1) + 3 * t * t * (1 - a2);
}

/**
 * Evaluates a cubic-bezier(x1, y1, x2, y2) timing function at normalized time x in [0, 1].
 * Supports overshoot y values outside [0, 1] (e.g. cubic-bezier(0.34, 1.56, 0.64, 1)).
 */
export function evaluateCubicBezier(
  x: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x1 === y1 && x2 === y2) return x;

  let t = x;
  for (let i = 0; i < 8; i++) {
    const xSample = cubicBezierSample(x1, x2, t) - x;
    if (Math.abs(xSample) < 1e-6) {
      return cubicBezierSample(y1, y2, t);
    }
    const slope = cubicBezierSlope(x1, x2, t);
    if (Math.abs(slope) < 1e-6) break;
    t -= xSample / slope;
  }

  // Fallback bisection to guarantee convergence
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 16; i++) {
    const xSample = cubicBezierSample(x1, x2, t);
    if (Math.abs(xSample - x) < 1e-6) break;
    if (x > xSample) lo = t;
    else hi = t;
    t = 0.5 * (lo + hi);
  }
  return cubicBezierSample(y1, y2, t);
}

/**
 * Evaluates an overshoot curve (BackOut-style) with controllable overshoot ratio.
 */
export function evaluateOvershoot(t: number, overshoot = 0.25): number {
  const p = clamp01(t);
  if (p === 0 || p === 1) return p;
  const s = 1.70158 * Math.max(0.1, overshoot * 4.2);
  const inv = p - 1;
  return 1 + inv * inv * ((s + 1) * inv + s);
}

/**
 * Evaluates an analytical damped spring curve over normalized t in [0, 1].
 * Normalized so at t=1 it smoothly settles to 1.0 without jump.
 */
export function evaluateSpring(
  t: number,
  damping = 0.45,
  frequency = 2.6
): number {
  const p = clamp01(t);
  if (p === 0) return 0;
  if (p === 1) return 1;

  const zeta = Math.max(0.08, Math.min(1.8, damping));
  const omega = Math.max(0.5, frequency) * Math.PI * 2;
  const raw = (timeNorm: number): number => {
    if (zeta < 1) {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      const decay = Math.exp(-zeta * omega * timeNorm);
      return (
        1 -
        decay *
          (Math.cos(wd * timeNorm) +
            ((zeta * omega) / wd) * Math.sin(wd * timeNorm))
      );
    }
    const decay = Math.exp(-omega * timeNorm);
    return 1 - decay * (1 + omega * timeNorm);
  };

  // Blend last 8% smoothly to guarantee exact 1.0 arrival without jump
  const val = raw(p);
  const tailBlend = p > 0.92 ? (p - 0.92) / 0.08 : 0;
  return val * (1 - tailBlend) + tailBlend;
}

export function evaluateEasing(t: number, easing?: EasingSpec): number {
  const p = clamp01(t);
  if (!easing || easing.type === 'linear') return p;

  switch (easing.type) {
    case 'easeIn':
      return evaluateCubicBezier(p, 0.42, 0, 1, 1);
    case 'easeOut':
      return evaluateCubicBezier(p, 0, 0, 0.2, 1);
    case 'easeInOut':
      return evaluateCubicBezier(p, 0.42, 0, 0.58, 1);
    case 'cubicBezier': {
      const [x1, y1, x2, y2] = easing.bezier ?? [0.22, 1, 0.36, 1];
      return evaluateCubicBezier(p, x1, y1, x2, y2);
    }
    case 'overshoot': {
      const ov = easing.overshoot ?? 0.25;
      if (ov <= 0) return evaluateCubicBezier(p, 0.22, 1, 0.36, 1);
      return evaluateOvershoot(p, ov);
    }
    case 'spring':
      return evaluateSpring(
        p,
        easing.damping ?? 0.42,
        easing.frequency ?? 2.4
      );
    default:
      return p;
  }
}

export function easingToBezierTuple(
  easing?: EasingSpec
): [number, number, number, number] {
  if (!easing) return [0, 0, 1, 1];
  switch (easing.type) {
    case 'linear':
      return [0, 0, 1, 1];
    case 'easeIn':
      return [0.42, 0, 1, 1];
    case 'easeOut':
      return [0, 0, 0.2, 1];
    case 'easeInOut':
      return [0.42, 0, 0.58, 1];
    case 'cubicBezier':
      return easing.bezier ?? [0.22, 1, 0.36, 1];
    case 'overshoot': {
      const ov = Math.min(1.6, 1 + (easing.overshoot ?? 0.25) * 2.2);
      return [0.34, ov, 0.64, 1];
    }
    case 'spring':
      return [0.22, 1.28, 0.36, 1];
  }
}

/**
 * Converts an EasingSpec into After Effects KeyframeEase influence percentages (0.1..100).
 */
export function easingToAeInfluence(easing?: EasingSpec): {
  outInfluence: number;
  inInfluence: number;
} {
  const [x1, , x2] = easingToBezierTuple(easing);
  const outInf = Math.max(0.1, Math.min(100, x1 * 100 || 33.33));
  const inInf = Math.max(0.1, Math.min(100, (1 - x2) * 100 || 33.33));
  if (easing?.type === 'linear') {
    return { outInfluence: 0.1, inInfluence: 0.1 };
  }
  return { outInfluence: Number(outInf.toFixed(2)), inInfluence: Number(inInf.toFixed(2)) };
}

export function easingToDisplayName(easing?: EasingSpec): string {
  if (!easing) return 'Linear';
  switch (easing.type) {
    case 'linear':
      return 'Linear';
    case 'easeIn':
      return 'Ease In';
    case 'easeOut':
      return 'Ease Out';
    case 'easeInOut':
      return 'Ease In-Out';
    case 'cubicBezier': {
      const b = easing.bezier ?? [0.22, 1, 0.36, 1];
      return `Bezier (${b.map((n) => n.toFixed(2)).join(', ')})`;
    }
    case 'overshoot':
      return `Overshoot (${Math.round((easing.overshoot ?? 0.25) * 100)}%)`;
    case 'spring':
      return `Spring (d=${(easing.damping ?? 0.42).toFixed(2)}, f=${(easing.frequency ?? 2.4).toFixed(1)})`;
  }
}
