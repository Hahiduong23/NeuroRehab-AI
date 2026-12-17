import { describe, expect, it } from 'vitest';
import { generateSimulatedPoseFrame } from '../../ai/demoPoseSimulator';
import { ClinicalExerciseAnalyzer } from '../clinicalAnalyzer';
import { CLINICAL_EXERCISES } from '../exercises';
import { calculateAngle3D, evaluateCompensations } from '../kinematics3D';
import { analyzeLongitudinalTrend, scoreSession } from '../recoveryScorer';
import { analyzeMovementSmoothness, type TimedPoint3D } from '../smoothnessMetrics';

describe('Clinical 3D Kinematics & Compensation Detection', () => {
  it('computes exact 3D joint angles for orthogonal and collinear vectors', () => {
    const a = { x: 0, y: 1, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    const c90 = { x: 1, y: 0, z: 0 };
    const c180 = { x: 0, y: -1, z: 0 };
    const c3D = { x: 0, y: 0, z: 1 };

    expect(calculateAngle3D(a, b, c90)).toBeCloseTo(90, 2);
    expect(calculateAngle3D(a, b, c180)).toBeCloseTo(180, 2);
    expect(calculateAngle3D(a, b, c3D)).toBeCloseTo(90, 2);
  });

  it('detects trunk lean and shoulder hiking when compensation is injected', () => {
    const cleanFrame = generateSimulatedPoseFrame(2.8, {
      exerciseId: 'UE-01',
      side: 'right',
      injectCompensation: false,
      injectTremor: false,
      romCapacityRatio: 0.85,
    });
    const compFrame = generateSimulatedPoseFrame(2.8, {
      exerciseId: 'UE-01',
      side: 'right',
      injectCompensation: true,
      injectTremor: false,
      romCapacityRatio: 0.85,
    });

    const cleanEval = evaluateCompensations(CLINICAL_EXERCISES['UE-01'], 'right', cleanFrame.worldLandmarks);
    const compEval = evaluateCompensations(CLINICAL_EXERCISES['UE-01'], 'right', compFrame.worldLandmarks);

    expect(cleanEval.isCompensating).toBe(false);
    expect(cleanEval.compensationScore).toBeGreaterThanOrEqual(95);

    expect(compEval.isCompensating).toBe(true);
    expect(compEval.trunkTiltDeg).toBeGreaterThan(CLINICAL_EXERCISES['UE-01'].thresholds.maxTrunkTiltDeg);
    expect(compEval.compensationScore).toBeLessThan(80);
  });
});

describe('SPARC Neuromuscular Smoothness & Velocity Peaks', () => {
  it('scores smooth minimum-jerk reach higher than jerky/spastic multi-peak reach', () => {
    const smoothSamples: TimedPoint3D[] = [];
    const jerkySamples: TimedPoint3D[] = [];

    for (let i = 0; i <= 45; i++) {
      const t = i / 30; // 1.5s movement at 30 Hz
      const tau = t / 1.5;
      // Minimum-jerk bell velocity trajectory
      const posSmooth = 0.4 * (10 * tau ** 3 - 15 * tau ** 4 + 6 * tau ** 5);
      // Segmented jerky post-stroke movement with tremor ripples
      const posJerky = posSmooth + 0.018 * Math.sin(2 * Math.PI * 5.2 * t) * Math.sin(Math.PI * tau);

      smoothSamples.push({ tSec: t, p: { x: 0, y: posSmooth, z: 0 } });
      jerkySamples.push({ tSec: t, p: { x: 0, y: posJerky, z: 0 } });
    }

    const resSmooth = analyzeMovementSmoothness(smoothSamples);
    const resJerky = analyzeMovementSmoothness(jerkySamples);

    expect(resSmooth.velocityPeaks).toBeLessThanOrEqual(2);
    expect(resJerky.velocityPeaks).toBeGreaterThan(resSmooth.velocityPeaks);
    expect(resSmooth.smoothnessScore).toBeGreaterThan(resJerky.smoothnessScore);
  });
});

describe('4-Phase Clinical FSM & 5-Pillar Longitudinal Recovery Engine', () => {
  it('completes clean reps and clamps True Uncompensated AROM when compensating', () => {
    const cleanAnalyzer = new ClinicalExerciseAnalyzer('UE-01', 'right', 90);
    for (let t = 0; t <= 12; t += 0.05) {
      const frame = generateSimulatedPoseFrame(t, {
        exerciseId: 'UE-01',
        side: 'right',
        injectCompensation: false,
        injectTremor: false,
        romCapacityRatio: 0.85,
      });
      cleanAnalyzer.processFrame(frame);
    }

    const cleanReps = cleanAnalyzer.getRepHistory();
    expect(cleanReps.length).toBeGreaterThanOrEqual(2);
    expect(cleanReps[0].status).toBe('good');
    expect(cleanReps[0].uncompensatedPeakAngle).toBeGreaterThanOrEqual(90);

    const compAnalyzer = new ClinicalExerciseAnalyzer('UE-01', 'right', 90);
    for (let t = 0; t <= 12; t += 0.05) {
      const frame = generateSimulatedPoseFrame(t, {
        exerciseId: 'UE-01',
        side: 'right',
        injectCompensation: true,
        injectTremor: false,
        romCapacityRatio: 0.85,
      });
      compAnalyzer.processFrame(frame);
    }
    const compReps = compAnalyzer.getRepHistory();
    expect(compReps.length).toBeGreaterThanOrEqual(2);
    expect(compReps[0].status).toBe('compensated');
    expect(compReps[0].uncompensatedPeakAngle).toBeLessThan(compReps[0].rawPeakAngle);
  });

  it('detects MCID milestone achievement and computes CRS + FMA grade across sessions', () => {
    const makeRep = (
      repNumber: number,
      angle: number,
      compScore: number,
      smoothnessScore: number,
      holdStd: number
    ) => ({
      repNumber,
      rawPeakAngle: angle,
      uncompensatedPeakAngle: angle,
      holdStabilityStdDeg: holdStd,
      holdDurationSec: 2.0,
      durationSec: 4.5,
      maxTrunkTiltDeg: compScore < 75 ? 14.0 : 4.5,
      maxShoulderHikePct: compScore < 75 ? 9.0 : 2.0,
      compensationScore: compScore,
      sparcSmoothness: smoothnessScore < 65 ? -3.1 : -1.55,
      velocityPeaks: smoothnessScore < 65 ? 5 : 1,
      smoothnessScore,
      reachedTarget: true,
      status: compScore >= 82 ? ('good' as const) : ('compensated' as const),
      feedbackVi: 'OK',
    });

    const s1 = scoreSession({
      patientId: 'p1',
      exerciseId: 'UE-01',
      side: 'right',
      weekNumber: 1,
      unaffectedBenchmarkDeg: 160,
      adaptiveTargetDeg: 55,
      repMetrics: [
        makeRep(1, 52, 68, 52, 3.8),
        makeRep(2, 54, 70, 54, 3.6),
        makeRep(3, 53, 66, 50, 4.0),
      ],
      fiveRepDurationSec: 22,
      dateISO: '2026-10-01T08:00:00Z',
    });

    const s2 = scoreSession({
      patientId: 'p1',
      exerciseId: 'UE-01',
      side: 'right',
      weekNumber: 6,
      unaffectedBenchmarkDeg: 160,
      adaptiveTargetDeg: 135,
      repMetrics: [
        makeRep(1, 142, 96, 92, 1.0),
        makeRep(2, 145, 95, 93, 0.9),
        makeRep(3, 144, 96, 91, 1.1),
        makeRep(4, 143, 94, 92, 1.0),
        makeRep(5, 142, 95, 94, 0.9),
      ],
      fiveRepDurationSec: 20,
      dateISO: '2026-11-12T08:00:00Z',
    });

    expect(s1.pillars.fmaGrade).toBe(1);
    expect(s2.pillars.fmaGrade).toBe(2);
    expect(s2.pillars.crsScore).toBeGreaterThan(s1.pillars.crsScore + 30);

    const trend = analyzeLongitudinalTrend([s1, s2], 'UE-01');
    expect(trend.status).toBe('mcid_achieved');
    expect(trend.aromGainDeg).toBeGreaterThan(80);
  });
});
