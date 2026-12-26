/**
 * Client-side 3D Pose Estimation Engine powered by @mediapipe/tasks-vision.
 * Runs 100% on-device via WebAssembly + WebGL GPU (with automatic CPU fallback).
 * Zero patient video data ever leaves the browser.
 */

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark3D, PoseFrameResult } from '../types/dataset';
import { PoseOneEuroFilter } from './oneEuroFilter';

export type PoseModelVariant = 'lite' | 'full';

const MODEL_URLS: Record<PoseModelVariant, string> = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';

/** Standard MediaPipe 33-landmark indices used across clinical modules */
export const LM = {
  NOSE: 0,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const SKELETON_CONNECTIONS: [number, number][] = [
  // Torso
  [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER],
  [LM.LEFT_SHOULDER, LM.LEFT_HIP],
  [LM.RIGHT_SHOULDER, LM.RIGHT_HIP],
  [LM.LEFT_HIP, LM.RIGHT_HIP],
  // Left Arm & Hand
  [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  [LM.LEFT_WRIST, LM.LEFT_INDEX],
  [LM.LEFT_WRIST, LM.LEFT_PINKY],
  [LM.LEFT_WRIST, LM.LEFT_THUMB],
  // Right Arm & Hand
  [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  [LM.RIGHT_WRIST, LM.RIGHT_INDEX],
  [LM.RIGHT_WRIST, LM.RIGHT_PINKY],
  [LM.RIGHT_WRIST, LM.RIGHT_THUMB],
  // Left Leg & Foot
  [LM.LEFT_HIP, LM.LEFT_KNEE],
  [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  [LM.LEFT_ANKLE, LM.LEFT_HEEL],
  [LM.LEFT_ANKLE, LM.LEFT_FOOT_INDEX],
  [LM.LEFT_HEEL, LM.LEFT_FOOT_INDEX],
  // Right Leg & Foot
  [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
  [LM.RIGHT_ANKLE, LM.RIGHT_HEEL],
  [LM.RIGHT_ANKLE, LM.RIGHT_FOOT_INDEX],
  [LM.RIGHT_HEEL, LM.RIGHT_FOOT_INDEX],
];

export class MediaPipePoseEngine {
  private landmarker: PoseLandmarker | null = null;
  private filter2D = new PoseOneEuroFilter(33, 1.4, 0.025);
  private filter3D = new PoseOneEuroFilter(33, 1.2, 0.02);
  private currentVariant: PoseModelVariant | null = null;
  private activeDelegate: 'GPU' | 'CPU' = 'GPU';
  private lastTimestampMs = -1;

  get delegate(): 'GPU' | 'CPU' {
    return this.activeDelegate;
  }

  get isReady(): boolean {
    return this.landmarker !== null;
  }

  async initialize(
    variant: PoseModelVariant = 'full',
    onStatus?: (msg: string) => void
  ): Promise<void> {
    if (this.landmarker && this.currentVariant === variant) {
      return;
    }
    this.dispose();

    onStatus?.('Đang tải bộ giải mã WebAssembly MediaPipe...');
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

    onStatus?.(
      variant === 'full'
        ? 'Đang khởi tạo mô hình Pose 3D (Bản Chuẩn Lâm Sàng)...'
        : 'Đang khởi tạo mô hình Pose 3D (Bản Nhẹ Siêu Nhanh)...'
    );

    try {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URLS[variant],
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      });
      this.activeDelegate = 'GPU';
    } catch {
      onStatus?.('WebGL GPU không khả dụng, đang chuyển sang chế độ CPU WASM...');
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URLS[variant],
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      });
      this.activeDelegate = 'CPU';
    }

    this.currentVariant = variant;
    this.resetFilters();
    onStatus?.(`Sẵn sàng (33 mốc 3D • ${this.activeDelegate})`);
  }

  detectFrame(
    video: HTMLVideoElement,
    timestampMs: number,
    source: 'webcam' | 'video' = 'webcam'
  ): PoseFrameResult | null {
    if (!this.landmarker || video.readyState < 2) return null;

    // MediaPipe VIDEO mode requires strictly monotonically increasing timestamps
    const safeTs = timestampMs <= this.lastTimestampMs ? this.lastTimestampMs + 1 : timestampMs;
    this.lastTimestampMs = safeTs;

    const t0 = performance.now();
    const res = this.landmarker.detectForVideo(video, safeTs);
    const inferenceMs = performance.now() - t0;

    if (!res.landmarks || res.landmarks.length === 0) {
      return null;
    }

    const raw2D: Landmark3D[] = res.landmarks[0].map((l) => ({
      x: l.x,
      y: l.y,
      z: l.z,
      visibility: l.visibility,
    }));

    const raw3D: Landmark3D[] =
      res.worldLandmarks && res.worldLandmarks.length > 0
        ? res.worldLandmarks[0].map((l) => ({
            x: l.x,
            y: l.y,
            z: l.z,
            visibility: l.visibility,
          }))
        : raw2D;

    const filtered2D = this.filter2D.filterLandmarks(raw2D, safeTs);
    const filtered3D = this.filter3D.filterLandmarks(raw3D, safeTs);
    const aspectRatio =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : 16 / 9;

    return {
      landmarks: filtered2D,
      worldLandmarks: filtered3D,
      timestampMs: safeTs,
      inferenceMs,
      source,
      aspectRatio,
    };
  }

  resetFilters(): void {
    this.filter2D.reset();
    this.filter3D.reset();
    this.lastTimestampMs = -1;
  }

  dispose(): void {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    this.currentVariant = null;
    this.resetFilters();
  }
}
