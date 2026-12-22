/**
 * One-Euro Filter (Casiez, Roussel, Vogel — CHI 2012)
 * Adaptive low-pass filter ideal for real-time 3D pose landmarks:
 * - Strong smoothing at low velocity (eliminates jitter during isometric holds)
 * - Minimal phase lag at high velocity (preserves crisp movement peaks for SPARC & velocity analysis)
 */

import type { Landmark3D } from '../types/dataset';

class LowPassFilter {
  private y: number | null = null;
  private s: number | null = null;

  filter(value: number, alpha: number): number {
    if (this.y === null || this.s === null) {
      this.y = value;
      this.s = value;
      return value;
    }
    this.s = alpha * value + (1 - alpha) * this.s;
    this.y = value;
    return this.s;
  }

  lastRaw(): number {
    return this.y ?? 0;
  }

  hasLast(): boolean {
    return this.y !== null;
  }

  reset(): void {
    this.y = null;
    this.s = null;
  }
}

export class OneEuroFilter1D {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xFilter = new LowPassFilter();
  private dxFilter = new LowPassFilter();
  private lastTimestampSec: number | null = null;

  constructor(minCutoff = 1.2, beta = 0.015, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const te = Math.max(dt, 1 / 120);
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / te);
  }

  filter(value: number, timestampSec: number): number {
    if (this.lastTimestampSec === null) {
      this.lastTimestampSec = timestampSec;
      return this.xFilter.filter(value, 1.0);
    }

    const dt = Math.max(timestampSec - this.lastTimestampSec, 1 / 120);
    this.lastTimestampSec = timestampSec;

    const dValue = this.xFilter.hasLast() ? (value - this.xFilter.lastRaw()) / dt : 0;
    const edValue = this.dxFilter.filter(dValue, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimestampSec = null;
  }
}

/**
 * Filters a full 33-landmark pose array (both 2D normalized or 3D world meters).
 */
export class PoseOneEuroFilter {
  private filters: { x: OneEuroFilter1D; y: OneEuroFilter1D; z: OneEuroFilter1D }[] = [];
  private minCutoff: number;
  private beta: number;

  constructor(numLandmarks = 33, minCutoff = 1.3, beta = 0.02) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.init(numLandmarks);
  }

  private init(count: number): void {
    this.filters = Array.from({ length: count }, () => ({
      x: new OneEuroFilter1D(this.minCutoff, this.beta),
      y: new OneEuroFilter1D(this.minCutoff, this.beta),
      z: new OneEuroFilter1D(this.minCutoff, this.beta),
    }));
  }

  filterLandmarks(landmarks: Landmark3D[], timestampMs: number): Landmark3D[] {
    if (landmarks.length !== this.filters.length) {
      this.init(landmarks.length);
    }
    const tSec = timestampMs / 1000;
    return landmarks.map((lm, i) => ({
      x: this.filters[i].x.filter(lm.x, tSec),
      y: this.filters[i].y.filter(lm.y, tSec),
      z: this.filters[i].z.filter(lm.z, tSec),
      visibility: lm.visibility,
    }));
  }

  reset(): void {
    for (const f of this.filters) {
      f.x.reset();
      f.y.reset();
      f.z.reset();
    }
  }
}
