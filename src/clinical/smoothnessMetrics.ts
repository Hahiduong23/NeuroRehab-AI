/**
 * Neuromuscular Movement Smoothness Biomarkers for Post-Stroke Recovery:
 * 1. SPARC (Spectral Arc Length) — Balasubramanian et al. (2015); validated longitudinally
 *    against Fugl-Meyer (FMA-UE) in stroke (Refai et al. 2021; Saes et al. 2021).
 * 2. Number of Velocity Peaks (NVP) — SALGOT Stroke Cohort biomarker (Alt Murphy et al.).
 */

import type { Landmark3D } from '../types/rehab';

export interface TimedPoint3D {
  tSec: number;
  p: Landmark3D;
}

export interface SmoothnessResult {
  /** Negative spectral arc length: closer to -1.4..-1.8 = healthy smooth; < -3.0 = jerky/spastic */
  sparc: number;
  /** Number of local speed maxima during movement (ideal single-phase reach = 1) */
  velocityPeaks: number;
  /** Normalized clinical smoothness score 0..100 */
  smoothnessScore: number;
}

/**
 * Computes uniformly resampled 3D scalar speed profile v(t) from raw timestamped 3D trajectory.
 */
function computeUniformSpeedProfile(samples: TimedPoint3D[], fs = 30): number[] {
  if (samples.length < 6) return [];

  const t0 = samples[0].tSec;
  const tEnd = samples[samples.length - 1].tSec;
  const duration = tEnd - t0;
  if (duration < 0.25) return [];

  const nSteps = Math.max(12, Math.min(256, Math.floor(duration * fs)));
  const dt = duration / nSteps;

  // Linear interpolation onto uniform time grid
  const uniformPts: { x: number; y: number; z: number }[] = [];
  let cursor = 0;
  for (let i = 0; i <= nSteps; i++) {
    const t = t0 + i * dt;
    while (cursor < samples.length - 2 && samples[cursor + 1].tSec < t) {
      cursor++;
    }
    const s0 = samples[cursor];
    const s1 = samples[Math.min(cursor + 1, samples.length - 1)];
    const span = Math.max(1e-6, s1.tSec - s0.tSec);
    const alpha = Math.max(0, Math.min(1, (t - s0.tSec) / span));
    uniformPts.push({
      x: s0.p.x + (s1.p.x - s0.p.x) * alpha,
      y: s0.p.y + (s1.p.y - s0.p.y) * alpha,
      z: s0.p.z + (s1.p.z - s0.p.z) * alpha,
    });
  }

  // Central finite difference speed magnitude
  const speeds: number[] = [];
  for (let i = 1; i < uniformPts.length - 1; i++) {
    const vx = (uniformPts[i + 1].x - uniformPts[i - 1].x) / (2 * dt);
    const vy = (uniformPts[i + 1].y - uniformPts[i - 1].y) / (2 * dt);
    const vz = (uniformPts[i + 1].z - uniformPts[i - 1].z) / (2 * dt);
    speeds.push(Math.hypot(vx, vy, vz));
  }

  // Light 3-point moving average to suppress numerical differentiation jitter
  const smoothed = speeds.map((_, i) => {
    const a = speeds[Math.max(0, i - 1)];
    const b = speeds[i];
    const c = speeds[Math.min(speeds.length - 1, i + 1)];
    return (a + 2 * b + c) / 4;
  });

  return smoothed;
}

/**
 * Counts prominent local maxima in the speed profile (> 15% of max speed).
 */
export function countVelocityPeaks(speeds: number[]): number {
  if (speeds.length < 5) return 1;
  const maxSpeed = Math.max(...speeds);
  if (maxSpeed < 1e-4) return 1;

  const minProminence = maxSpeed * 0.15;
  let peaks = 0;
  for (let i = 1; i < speeds.length - 1; i++) {
    if (speeds[i] > speeds[i - 1] && speeds[i] >= speeds[i + 1] && speeds[i] >= minProminence) {
      peaks++;
    }
  }
  return Math.max(1, peaks);
}

/**
 * Computes Spectral Arc Length (SPARC) via zero-padded DFT of the speed profile.
 * Parameters follow Balasubramanian et al. (2015): ampThreshold = 0.05, fcMax = 10 Hz.
 */
export function computeSPARC(
  speeds: number[],
  fs = 30,
  ampThreshold = 0.05,
  fcMax = 10.0
): number {
  if (speeds.length < 8) return -1.8;

  // Zero-pad to next power of 2 * 4 for high frequency resolution
  let nFft = 64;
  while (nFft < speeds.length * 4) nFft *= 2;
  nFft = Math.min(nFft, 1024);

  const halfN = Math.floor(nFft / 2);
  const df = fs / nFft;
  const maxBin = Math.min(halfN, Math.ceil(fcMax / df));

  const mag: number[] = new Array(maxBin + 1).fill(0);
  for (let k = 0; k <= maxBin; k++) {
    let re = 0;
    let im = 0;
    const angleStep = (-2 * Math.PI * k) / nFft;
    for (let n = 0; n < speeds.length; n++) {
      const ang = angleStep * n;
      re += speeds[n] * Math.cos(ang);
      im += speeds[n] * Math.sin(ang);
    }
    mag[k] = Math.hypot(re, im);
  }

  const dcMag = mag[0];
  if (dcMag < 1e-7) return -2.2;

  // Normalize spectrum by DC magnitude
  const normMag = mag.map((m) => m / dcMag);

  // Adaptive cutoff frequency: last frequency bin where normalized magnitude >= ampThreshold
  let cutoffBin = 2;
  for (let k = 1; k <= maxBin; k++) {
    if (normMag[k] >= ampThreshold) {
      cutoffBin = k;
    }
  }
  cutoffBin = Math.max(2, cutoffBin);

  // Integrate arc length over normalized frequency axis [0..1]
  const dOmegaNorm = 1 / cutoffBin;
  let arcLength = 0;
  for (let k = 0; k < cutoffBin; k++) {
    const dAmp = normMag[k + 1] - normMag[k];
    arcLength += Math.hypot(dOmegaNorm, dAmp);
  }

  return Number((-arcLength).toFixed(3));
}

/**
 * Full movement smoothness analysis for one concentric/reach trajectory segment.
 */
export function analyzeMovementSmoothness(samples: TimedPoint3D[]): SmoothnessResult {
  const fs = 30;
  const speeds = computeUniformSpeedProfile(samples, fs);
  if (speeds.length < 8) {
    return { sparc: -1.75, velocityPeaks: 1, smoothnessScore: 82 };
  }

  const sparc = computeSPARC(speeds, fs);
  const velocityPeaks = countVelocityPeaks(speeds);

  // Map SPARC (-1.4 = 100 pts, -4.5 = 20 pts) and Velocity Peaks (1-2 = 100 pts, >= 8 = 25 pts)
  const sparcScore = Math.max(15, Math.min(100, 100 - Math.max(0, Math.abs(sparc) - 1.45) * 28));
  const peakScore = Math.max(20, Math.min(100, 100 - Math.max(0, velocityPeaks - 2) * 13));
  const smoothnessScore = Math.round(0.65 * sparcScore + 0.35 * peakScore);

  return {
    sparc,
    velocityPeaks,
    smoothnessScore,
  };
}
