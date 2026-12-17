/**
 * Clinical 4-Phase Finite State Machine (REST -> CONCENTRIC -> HOLD -> ECCENTRIC)
 * for post-stroke exercise execution:
 * - Tracks BOTH Raw Peak Angle AND True Uncompensated Peak Angle
 * - Enforces personalized adaptive targets (Baseline + 5°)
 * - Measures Isometric Hold stability (tremor std dev)
 * - Captures 3D trajectory for SPARC smoothness & Velocity Peaks
 * - Records 5-rep clinical duration for 5x Sit-to-Stand (5xSTS)
 */

import type {
  AffectedSide,
  ExerciseDefinition,
  ExerciseId,
  LiveAnalysisState,
  PoseFrameResult,
  RepMetric,
  RepPhase,
} from '../types/rehab';
import { CLINICAL_EXERCISES } from './exercises';
import { evaluateCompensations, measureExerciseJoint } from './kinematics3D';
import { analyzeMovementSmoothness, type TimedPoint3D } from './smoothnessMetrics';

export class ClinicalExerciseAnalyzer {
  private exercise: ExerciseDefinition;
  private side: AffectedSide;
  private adaptiveTargetDeg: number;

  private phase: RepPhase = 'REST';
  private completedReps = 0;
  private cleanReps = 0;
  private repHistory: RepMetric[] = [];

  private sessionStartMs: number | null = null;
  private fiveRepDurationSec = 0;

  // Per-rep tracking accumulators
  private repStartMs = 0;
  private holdStartMs = 0;
  private rawPeakExcursion = 0;
  private uncompensatedPeakExcursion = 0;
  private maxTrunkTiltInRep = 0;
  private maxShoulderHikeInRep = 0;
  private compScoresInRep: number[] = [];
  private holdAngles: number[] = [];
  private concentricTrajectory: TimedPoint3D[] = [];

  private feedbackVi = 'Ngồi/đứng vào vị trí chuẩn bị để bắt đầu buổi tập.';
  private feedbackLevel: 'neutral' | 'good' | 'warning' = 'neutral';

  constructor(exerciseId: ExerciseId, side: AffectedSide, adaptiveTargetDeg?: number) {
    this.exercise = CLINICAL_EXERCISES[exerciseId];
    this.side = side;
    this.adaptiveTargetDeg = adaptiveTargetDeg ?? this.defaultTargetFor(this.exercise);
  }

  private defaultTargetFor(ex: ExerciseDefinition): number {
    if (ex.id === 'UE-01' || ex.id === 'UE-02') return 90;
    if (ex.id === 'UE-03') return 110;
    if (ex.id === 'UE-04') return 85;
    if (ex.id === 'LE-01') return 160;
    if (ex.id === 'LE-02') return 164;
    return 32; // LE-03
  }

  configure(exerciseId: ExerciseId, side: AffectedSide, adaptiveTargetDeg?: number): void {
    this.exercise = CLINICAL_EXERCISES[exerciseId];
    this.side = side;
    this.adaptiveTargetDeg = adaptiveTargetDeg ?? this.defaultTargetFor(this.exercise);
    this.reset();
  }

  setAdaptiveTarget(targetDeg: number): void {
    this.adaptiveTargetDeg = targetDeg;
  }

  reset(): void {
    this.phase = 'REST';
    this.completedReps = 0;
    this.cleanReps = 0;
    this.repHistory = [];
    this.sessionStartMs = null;
    this.fiveRepDurationSec = 0;
    this.resetRepBuffers();
    this.feedbackVi = `Sẵn sàng tập ${this.exercise.nameVi} (Mục tiêu: ${Math.round(this.adaptiveTargetDeg)}°).`;
    this.feedbackLevel = 'neutral';
  }

  private resetRepBuffers(): void {
    this.repStartMs = 0;
    this.holdStartMs = 0;
    this.rawPeakExcursion = 0;
    this.uncompensatedPeakExcursion = 0;
    this.maxTrunkTiltInRep = 0;
    this.maxShoulderHikeInRep = 0;
    this.compScoresInRep = [];
    this.holdAngles = [];
    this.concentricTrajectory = [];
  }

  getFiveRepDurationSec(): number {
    return this.fiveRepDurationSec;
  }

  getRepHistory(): RepMetric[] {
    return this.repHistory;
  }

  processFrame(frame: PoseFrameResult): LiveAnalysisState {
    const nowMs = frame.timestampMs;
    if (this.sessionStartMs === null) {
      this.sessionStartMs = nowMs;
    }

    const joint = measureExerciseJoint(this.exercise.id, this.side, frame.worldLandmarks, frame.landmarks);
    const comp = evaluateCompensations(this.exercise, this.side, frame.worldLandmarks);

    // Baseline resting excursion for this exercise
    const restBase = this.exercise.direction === 'decreasing' ? 12 : this.exercise.restAngleDeg;
    const excursion = joint.excursionDeg;

    // Start threshold = rest + 22% of journey to target
    const span = Math.max(15, this.adaptiveTargetDeg - restBase);
    const startThreshold = restBase + span * 0.25;
    const targetHitThreshold = this.adaptiveTargetDeg - Math.min(6, span * 0.08);
    const returnRestThreshold = restBase + span * 0.20;

    const progressPct = Math.max(0, Math.min(100, ((excursion - restBase) / span) * 100));

    let holdRemainingSec = this.exercise.holdSeconds;

    if (joint.framingOk) {
      if (this.phase === 'REST') {
        if (excursion > startThreshold) {
          this.phase = 'CONCENTRIC';
          this.repStartMs = nowMs;
          this.rawPeakExcursion = excursion;
          this.uncompensatedPeakExcursion = comp.isCompensating ? restBase : excursion;
          this.maxTrunkTiltInRep = comp.trunkTiltDeg;
          this.maxShoulderHikeInRep = comp.shoulderHikeRatio;
          this.compScoresInRep = [comp.compensationScore];
          this.concentricTrajectory = [{ tSec: nowMs / 1000, p: joint.endpoint3D }];
          this.feedbackVi = 'Đang thực hiện — Di chuyển chậm rãi, giữ thẳng lưng.';
          this.feedbackLevel = 'neutral';
        }
      } else if (this.phase === 'CONCENTRIC') {
        this.rawPeakExcursion = Math.max(this.rawPeakExcursion, excursion);
        // Core Clinical Rule: Only credit True Uncompensated AROM when NOT compensating
        if (!comp.isCompensating) {
          this.uncompensatedPeakExcursion = Math.max(this.uncompensatedPeakExcursion, excursion);
        }
        this.maxTrunkTiltInRep = Math.max(this.maxTrunkTiltInRep, comp.trunkTiltDeg);
        this.maxShoulderHikeInRep = Math.max(this.maxShoulderHikeInRep, comp.shoulderHikeRatio);
        this.compScoresInRep.push(comp.compensationScore);
        this.concentricTrajectory.push({ tSec: nowMs / 1000, p: joint.endpoint3D });

        if (comp.isCompensating) {
          this.feedbackVi = `Chỉnh tư thế: ${comp.activeWarnings[0].labelVi}!`;
          this.feedbackLevel = 'warning';
        }

        const hitTarget =
          excursion >= targetHitThreshold ||
          (this.exercise.id === 'UE-04' && Boolean(joint.virtualTarget?.hit));

        if (hitTarget) {
          this.phase = 'HOLD';
          this.holdStartMs = nowMs;
          this.holdAngles = [excursion];
          if (!comp.isCompensating) {
            this.feedbackVi =
              this.exercise.holdSeconds >= 1.0
                ? `Đạt mục tiêu! Giữ vững ${this.exercise.holdSeconds.toFixed(0)} giây...`
                : 'Đứng thẳng rất tốt! Từ từ ngồi xuống.';
            this.feedbackLevel = 'good';
          }
        } else if (excursion < returnRestThreshold && nowMs - this.repStartMs > 600) {
          // Patient returned early before reaching adaptive target (shallow rep)
          this.finalizeRep(nowMs, false);
          this.phase = 'REST';
        }
      } else if (this.phase === 'HOLD') {
        this.rawPeakExcursion = Math.max(this.rawPeakExcursion, excursion);
        if (!comp.isCompensating) {
          this.uncompensatedPeakExcursion = Math.max(this.uncompensatedPeakExcursion, excursion);
        }
        this.maxTrunkTiltInRep = Math.max(this.maxTrunkTiltInRep, comp.trunkTiltDeg);
        this.maxShoulderHikeInRep = Math.max(this.maxShoulderHikeInRep, comp.shoulderHikeRatio);
        this.compScoresInRep.push(comp.compensationScore);
        this.holdAngles.push(excursion);

        const heldSec = (nowMs - this.holdStartMs) / 1000;
        holdRemainingSec = Math.max(0, this.exercise.holdSeconds - heldSec);

        if (comp.isCompensating) {
          this.feedbackVi = `Cảnh báo bù trừ khi giữ thế: ${comp.activeWarnings[0].labelVi}`;
          this.feedbackLevel = 'warning';
        } else if (heldSec >= this.exercise.holdSeconds) {
          this.phase = 'ECCENTRIC';
          this.feedbackVi = 'Tuyệt vời! Từ từ hạ về tư thế nghỉ có kiểm soát.';
          this.feedbackLevel = 'good';
        } else {
          this.feedbackVi = `Giữ yên tư thế... còn ${holdRemainingSec.toFixed(1)} giây`;
          this.feedbackLevel = 'good';
        }

        // If patient dropped quickly before finishing hold
        if (excursion < targetHitThreshold - span * 0.25) {
          this.phase = 'ECCENTRIC';
        }
      } else if (this.phase === 'ECCENTRIC') {
        this.compScoresInRep.push(comp.compensationScore);
        if (excursion <= returnRestThreshold) {
          this.finalizeRep(nowMs, true);
          this.phase = 'REST';
        }
      }
    } else {
      this.feedbackVi = joint.framingMessageVi;
      this.feedbackLevel = 'warning';
    }

    const elapsedSessionSec = this.sessionStartMs !== null ? (nowMs - this.sessionStartMs) / 1000 : 0;

    return {
      exerciseId: this.exercise.id,
      side: this.side,
      phase: this.phase,
      currentAngleDeg: Number(joint.rawAngleDeg.toFixed(1)),
      currentExcursionDeg: Number(excursion.toFixed(1)),
      targetAngleDeg: Number(this.adaptiveTargetDeg.toFixed(1)),
      progressPct: Number(progressPct.toFixed(1)),
      holdRemainingSec: Number(holdRemainingSec.toFixed(1)),
      completedReps: this.completedReps,
      cleanReps: this.cleanReps,
      elapsedSessionSec: Number(elapsedSessionSec.toFixed(1)),
      compensation: comp,
      feedbackVi: this.feedbackVi,
      feedbackLevel: this.feedbackLevel,
      repHistory: [...this.repHistory],
      framingOk: joint.framingOk,
      framingMessageVi: joint.framingMessageVi,
      virtualTarget: joint.virtualTarget,
      goniometer: joint.goniometer,
    };
  }

  private finalizeRep(nowMs: number, reachedTarget: boolean): void {
    this.completedReps += 1;

    if (this.completedReps === 5 && this.sessionStartMs !== null) {
      this.fiveRepDurationSec = Number(((nowMs - this.sessionStartMs) / 1000).toFixed(2));
    }

    const durationSec = Math.max(0.4, (nowMs - this.repStartMs) / 1000);
    const holdDurationSec =
      this.holdStartMs > 0 ? Math.min(this.exercise.holdSeconds, (nowMs - this.holdStartMs) / 1000) : 0;

    // Hold stability standard deviation (lower = steadier anti-gravity control)
    let holdStabilityStdDeg = 1.2;
    if (this.holdAngles.length >= 3) {
      const mean = this.holdAngles.reduce((a, b) => a + b, 0) / this.holdAngles.length;
      const variance =
        this.holdAngles.reduce((acc, v) => acc + (v - mean) ** 2, 0) / this.holdAngles.length;
      holdStabilityStdDeg = Number(Math.sqrt(variance).toFixed(2));
    }

    const avgCompScore =
      this.compScoresInRep.length > 0
        ? Math.round(this.compScoresInRep.reduce((a, b) => a + b, 0) / this.compScoresInRep.length)
        : 100;

    const smoothness = analyzeMovementSmoothness(this.concentricTrajectory);

    const isClean = reachedTarget && avgCompScore >= 82;
    let status: RepMetric['status'] = 'good';
    let repMsg = `Lần ${this.completedReps} đạt chuẩn (${Math.round(this.uncompensatedPeakExcursion)}° không bù trừ)!`;

    if (isClean) {
      this.cleanReps += 1;
      status = 'good';
      this.feedbackLevel = 'good';
    } else if (avgCompScore < 82) {
      status = 'compensated';
      repMsg = `Lần ${this.completedReps} có bù trừ thân/vai (nghiêng ${this.maxTrunkTiltInRep.toFixed(0)}°) — Chỉ ghi nhận ${Math.round(this.uncompensatedPeakExcursion)}° thực.`;
      this.feedbackLevel = 'warning';
    } else {
      status = 'shallow';
      repMsg = `Lần ${this.completedReps} chưa chạm mục tiêu ${Math.round(this.adaptiveTargetDeg)}° (đạt ${Math.round(this.uncompensatedPeakExcursion)}°).`;
      this.feedbackLevel = 'warning';
    }

    this.feedbackVi = repMsg;

    this.repHistory.push({
      repNumber: this.completedReps,
      rawPeakAngle: Number(this.rawPeakExcursion.toFixed(1)),
      uncompensatedPeakAngle: Number(this.uncompensatedPeakExcursion.toFixed(1)),
      holdStabilityStdDeg,
      holdDurationSec: Number(holdDurationSec.toFixed(1)),
      durationSec: Number(durationSec.toFixed(2)),
      maxTrunkTiltDeg: Number(this.maxTrunkTiltInRep.toFixed(1)),
      maxShoulderHikePct: Number(this.maxShoulderHikeInRep.toFixed(1)),
      compensationScore: avgCompScore,
      sparcSmoothness: smoothness.sparc,
      velocityPeaks: smoothness.velocityPeaks,
      smoothnessScore: smoothness.smoothnessScore,
      reachedTarget,
      status,
      feedbackVi: repMsg,
    });

    this.resetRepBuffers();
  }
}
