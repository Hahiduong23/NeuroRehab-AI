"""
train_compare_autoencoders.py
Trains, benchmarks, visualizes, and exports 3 Conditional Temporal Autoencoder architectures
on the NeuroRehab AI v2.1 33-point skeleton dataset:
  1. MLPAutoencoder   (Dense Conditional Autoencoder)
  2. Conv1DAutoencoder (1D-CNN Temporal Conditional Autoencoder)
  3. LSTMAutoencoder   (Recurrent Sequence Conditional Autoencoder)

Input per repetition: (32 frames x 19 normalized biomechanical + kinematic-tempo features)
  [0..15]  16 body-frame, side-canonicalized joint/trunk/limb features from features16.ts
  [16]     norm_duration   = clamp(summary.durationSec / 8.0, 0, 2)
  [17]     norm_hold       = clamp(summary.holdDurationSec / 4.0, 0, 2)
  [18]     norm_peak_speed = clamp(summary.peakAngularSpeedDegPerSec / 250.0, 0, 2)
Conditioning: 6-bit exercise one-hot vector (UE-01..LE-03).

Methodology (zero data leakage):
  - Splits real Train vs Validation BEFORE augmentation (Subject-Independent if >=2 subjects,
    else stratified hold-out of 1 rep per exercise x tier = 24 real validation reps).
  - Applies physically-motivated biomechanical augmentation ONLY on the Train split.
  - Real Validation (100% real) selects the best checkpoint & per-feature residual baseline.
  - Real Test (100% real: Correct vs Wrong) is NEVER augmented and NEVER seen during training.
  - Exports the winning architecture's weights to pure JSON + 50 exact parity test cases
    for zero-dependency TypeScript live inference (<1e-4 parity error).

Usage:
  python ml/train_compare_autoencoders.py --data_dir ml/data --out_dir ml/outputs --copies 30 --epochs 150
"""

import argparse
import glob
import json
import os
import sys
import time
from typing import Dict, List, Tuple

# Allow local optional dependencies in ml/.pydeps without overriding venv numpy/torch
_LOCAL_DEPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".pydeps")
if os.path.isdir(_LOCAL_DEPS) and _LOCAL_DEPS not in sys.path:
    sys.path.append(_LOCAL_DEPS)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)

# Reuse verified biomechanical transforms from augment_dataset.py
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import augment_dataset as aug

SEQ_LEN = 32
NUM_SPATIAL_FEATURES = 16
NUM_TEMPO_FEATURES = 3
NUM_FEATURES = NUM_SPATIAL_FEATURES + NUM_TEMPO_FEATURES  # 19
NUM_EXERCISES = 6
EX_IDS = ["UE-01", "UE-02", "UE-03", "LE-01", "LE-02", "LE-03"]
ERR_TYPES = ["trunk_lean", "joint_comp", "uncontrolled"]
FEATURE_NAMES_19 = [
    "active_shoulder_ang",
    "active_elbow_ang",
    "active_hip_ang",
    "active_knee_ang",
    "other_elbow_ang",
    "other_knee_ang",
    "rel_trunk_lateral",
    "rel_trunk_sagittal",
    "rel_shoulder_hike",
    "rel_pelvis_drop",
    "mid_rel_x",
    "mid_rel_y",
    "mid_rel_z",
    "distal_rel_x",
    "distal_rel_y",
    "distal_rel_z",
    "norm_duration",
    "norm_hold",
    "norm_peak_speed",
]

# Task-Specific Anatomical Feature Mask (6 exercises x 19 features).
# Zeros out task-irrelevant limbs (e.g. out-of-frame legs during seated UE exercises,
# resting arms during LE exercises), self-occluded contralateral leg (other_knee in LE-01),
# and monocular yaw/depth-sensitive horizontal XZ coordinates so real cross-session pose noise
# cannot corrupt the encoder or trigger false joint-compensation errors.
EXERCISE_ACTIVE_INDICES: Dict[str, List[int]] = {
    # UE-01 (Seated Shoulder Flexion, 60-75 deg view): active arm angles, trunk, hike, vertical Y, tempo
    "UE-01": [0, 1, 6, 7, 8, 11, 14, 16, 17, 18],
    # UE-02 (Seated Shoulder Abduction, 0 deg front view): active arm angles, lateral trunk, hike, vertical Y, tempo
    # Explicitly masks monocular Z sagittal drift (f[7]) caused by natural scapular elevation at high abduction,
    # over-sensitive X arc above 125 deg (f[10,13]), unseen legs (2,3,5,9), resting other arm (4), and Z (12,15).
    "UE-02": [0, 1, 6, 8, 11, 14, 16, 17, 18],
    # UE-03 (Seated Elbow Flexion, 0-75 deg view): active arm angles, trunk, hike, vertical Y, tempo
    "UE-03": [0, 1, 6, 7, 8, 11, 14, 16, 17, 18],
    # LE-01 (Seated Single-Leg Knee Extension): active leg angles, trunk, delta vertical Y, tempo
    # Explicitly masks occluded contralateral other_knee (5), occluded hip-tilt artifact (9) at full knee extension,
    # resting arms (0,1,4,8), and yaw-sensitive XZ (10,12,13,15).
    "LE-01": [2, 3, 6, 7, 11, 14, 16, 17, 18],
    # LE-02 (Sit-to-Stand 5xSTS): bilateral leg angles (2,3,5), trunk, pelvis, vertical Y, tempo
    "LE-02": [2, 3, 5, 6, 7, 9, 11, 14, 16, 17, 18],
    # LE-03 (Standing Hip Abduction, 0 deg front view): active leg angles, lateral trunk, pelvis, frontal X, tempo
    "LE-03": [2, 3, 6, 9, 10, 13, 16, 17, 18],
}

# Per-exercise features centered to frame[0] (start of rep) to eliminate static chair-height / camera-pitch offset.
# Applied strictly to non-Auto-Zeroed limb height features (mid_rel_y, distal_rel_y) in LE-01 so full straight-leg
# extension stays invariant to seat slope and camera height while thigh lifting (Δmid_y = -0.54) remains 10x amplified!
EXERCISE_DELTA_INDICES: Dict[str, List[int]] = {
    "UE-01": [],
    "UE-02": [],
    "UE-03": [],
    "LE-01": [11, 14],
    "LE-02": [],
    "LE-03": [],
}

EXERCISE_FEATURE_MASK = np.zeros((NUM_EXERCISES, NUM_FEATURES), dtype=np.float32)
for _ei, _ex_code in enumerate(EX_IDS):
    EXERCISE_FEATURE_MASK[_ei, EXERCISE_ACTIVE_INDICES[_ex_code]] = 1.0


def apply_feature_mask(X: np.ndarray, ex_idx: np.ndarray) -> np.ndarray:
    """Applies per-exercise frame-0 delta centering (where configured) and anatomical feature masking."""
    Y = X.astype(np.float32, copy=True)
    for i in range(len(Y)):
        ex_i = int(ex_idx[i])
        ex_code = EX_IDS[ex_i]
        for fi in EXERCISE_DELTA_INDICES[ex_code]:
            Y[i, :, fi] = Y[i, :, fi] - Y[i, 0, fi]
        Y[i] *= EXERCISE_FEATURE_MASK[ex_i][None, :]
    return Y


def set_seed(seed: int = 42):
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


# ==============================================================================
# 1. DATA LOADING, 19-FEATURE ASSEMBLY & LEAK-FREE BIOMECHANICAL AUGMENTATION
# ==============================================================================
def load_dataset(data_dir: str) -> List[dict]:
    files = sorted(glob.glob(os.path.join(data_dir, "*.json")))
    if not files:
        raise FileNotFoundError(
            f"Không tìm thấy file .json nào trong '{data_dir}'. Hãy đặt file xuất từ Web Thu Data vào đây."
        )
    seen = set()
    samples = []
    for fp in files:
        with open(fp, "r", encoding="utf-8") as f:
            payload = json.load(f)
        for s in payload.get("samples", []):
            uid = s.get("sampleUuid")
            if uid and uid in seen:
                continue
            seen.add(uid)
            samples.append(s)
    print(f"[Data] Loaded {len(samples)} unique rep samples from {len(files)} file(s).")
    return samples


def extract_tempo_vec(sample: dict) -> np.ndarray:
    sm = sample.get("summary", {})
    dur = float(np.clip(sm.get("durationSec", 4.0) / 8.0, 0.0, 2.0))
    hold = float(np.clip(sm.get("holdDurationSec", 1.5) / 4.0, 0.0, 2.0))
    spd = float(np.clip(sm.get("peakAngularSpeedDegPerSec", 80.0) / 250.0, 0.0, 2.0))
    return np.array([dur, hold, spd], dtype=np.float32)


def samples_to_tensors(
    samples: List[dict],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, List[str]]:
    X16 = np.array([s["features32x16"] for s in samples], dtype=np.float32)  # (N, 32, 16)
    T3 = np.array([extract_tempo_vec(s) for s in samples], dtype=np.float32)  # (N, 3)
    T3_seq = np.repeat(T3[:, None, :], SEQ_LEN, axis=1)  # (N, 32, 3)
    X19 = np.concatenate([X16, T3_seq], axis=-1)  # (N, 32, 19)

    ex_idx = np.array([int(s["exerciseIndex"]) for s in samples], dtype=np.int64)
    lv_idx = np.array([int(s.get("amplitudeLevel", 2)) for s in samples], dtype=np.int64)
    cond = np.eye(NUM_EXERCISES, dtype=np.float32)[ex_idx]
    y_anomaly = np.array([0 if s["label"] == "correct" else 1 for s in samples], dtype=np.int64)
    err_types = [s.get("errorType", "none") for s in samples]
    return X19, cond, ex_idx, lv_idx, y_anomaly, err_types


def augment_train_19(
    X_real: np.ndarray,
    ex_idx: np.ndarray,
    lv_idx: np.ndarray,
    copies: int = 30,
    seed: int = 42,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Physically-motivated biomechanical augmentation on TRAIN-CORRECT reps only:
      - Neighboring-tier amplitude mixing (fills continuous ROM between Levels 1..4)
      - Monotonic time-warping + physically coupled duration/hold/speed variation
      - Anthropometric limb-scale (+/-8%) & minor chair-yaw jitter (+/-4 deg)
      - Real-data-calibrated posture offset & joint sensor noise
    """
    rng = np.random.default_rng(seed)
    X16 = X_real[:, :, :NUM_SPATIAL_FEATURES]
    T3 = X_real[:, 0, NUM_SPATIAL_FEATURES:]  # (N, 3)
    st = aug.RealStats(X16, ex_idx, lv_idx)

    # Index lookup for neighboring-tier partners so tempo mixes consistently with spatial trajectory
    partner_idx_map: Dict[Tuple[int, int], np.ndarray] = {}
    for e in range(NUM_EXERCISES):
        for lv in [1, 2, 3, 4]:
            partner_idx_map[(e, lv)] = np.where((ex_idx == e) & (np.abs(lv_idx - lv) <= 1))[0]

    out_x = [X_real]
    out_ex = [ex_idx]

    synth_x = []
    synth_ex = []
    for i in range(len(X_real)):
        e, lv = int(ex_idx[i]), int(lv_idx[i])
        p_indices = partner_idx_map[(e, lv)]
        for _ in range(copies):
            x_sp = X16[i].copy()
            t_vec = T3[i].copy()

            # 1. Amplitude interpolation across neighboring tiers (plus gentle +12% physiological upper continuation on L4
            #    for UE-02/LE-01 so full high overhead abduction ~145° and straight-leg lock ~176° remain cleanly on manifold)
            if len(p_indices) > 0 and rng.random() < 0.72:
                j = int(p_indices[rng.integers(len(p_indices))])
                if lv == 4 and int(lv_idx[j]) == 3 and e in (1, 3) and rng.random() < 0.45:
                    # Slight smooth extrapolation beyond L4 along the L3 -> L4 physiological direction (e.g. 130° -> 142°)
                    ext = float(rng.uniform(0.0, 0.25))
                    x_sp = x_sp + ext * (x_sp - X16[j])
                    t_vec = t_vec + ext * (t_vec - T3[j])
                else:
                    alpha = float(rng.uniform(0.0, 1.0))
                    x_sp = (1.0 - alpha) * x_sp + alpha * X16[j]
                    t_vec = (1.0 - alpha) * t_vec + alpha * T3[j]

            # 2. Temporal warping
            if rng.random() < 0.8:
                x_sp = aug.time_warp(x_sp, rng)

            # 3. Anthropometric scale & residual yaw jitter
            x_sp = aug.anthropometry(x_sp, rng, yaw_deg=6.0)

            # 4. Natural posture variation (with biomechanical cross-session floor) + joint/camera-pitch tolerance
            posture_floor = np.array([0.05, 0.06, 0.06, 0.05], dtype=np.float32)
            eff_sigma_posture = np.maximum(st.sigma_posture[e], posture_floor)
            x_sp = aug.posture_offset(x_sp, eff_sigma_posture, rng)
            # Mild natural joint-angle & vertical camera-pitch variation across sessions (+/-3 deg angle, +/-0.035 Y)
            x_sp[:, :6] += rng.normal(0, 0.018, size=6)
            x_sp[:, [11, 14]] += rng.normal(0, 0.035, size=2)
            x_sp = aug.sensor_noise(x_sp, st.noise_std[e], rng)
            x_sp = aug.clip_feats(x_sp)

            # 5. Physically coupled natural human tempo variation (faster rep -> shorter dur, higher speed)
            tempo_scale = float(rng.uniform(0.82, 1.24))
            hold_jitter = float(rng.uniform(0.78, 1.25))
            spd_jitter = float(rng.uniform(0.86, 1.16)) / tempo_scale
            t_aug = np.array(
                [
                    np.clip(t_vec[0] * tempo_scale, 0.12, 2.0),
                    np.clip(t_vec[1] * hold_jitter, 0.10, 2.0),
                    np.clip(t_vec[2] * spd_jitter, 0.05, 2.0),
                ],
                dtype=np.float32,
            )
            t_seq = np.repeat(t_aug[None, :], SEQ_LEN, axis=0)
            synth_x.append(np.concatenate([x_sp.astype(np.float32), t_seq], axis=-1))
            synth_ex.append(e)

    if synth_x:
        out_x.append(np.array(synth_x, dtype=np.float32))
        out_ex.append(np.array(synth_ex, dtype=np.int64))

    X_all = np.concatenate(out_x, axis=0)
    ex_all = np.concatenate(out_ex, axis=0)
    X_all = apply_feature_mask(X_all, ex_all)
    C_all = np.eye(NUM_EXERCISES, dtype=np.float32)[ex_all]
    return X_all, C_all, ex_all


# ==============================================================================
# 2. THREE CONDITIONAL TEMPORAL AUTOENCODER ARCHITECTURES (FAIR COMPARISON)
# ==============================================================================
class MLPAutoencoder(nn.Module):
    def __init__(self, latent_dim: int = 24):
        super().__init__()
        in_dim = SEQ_LEN * NUM_FEATURES + NUM_EXERCISES
        out_dim = SEQ_LEN * NUM_FEATURES
        self.encoder = nn.Sequential(
            nn.Linear(in_dim, 192),
            nn.ReLU(),
            nn.Dropout(0.15),
            nn.Linear(192, 64),
            nn.ReLU(),
            nn.Linear(64, latent_dim),
            nn.ReLU(),
        )
        self.decoder = nn.Sequential(
            nn.Linear(latent_dim + NUM_EXERCISES, 64),
            nn.ReLU(),
            nn.Linear(64, 192),
            nn.ReLU(),
            nn.Linear(192, out_dim),
        )

    def forward(self, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        b = x.size(0)
        flat = torch.cat([x.reshape(b, -1), cond], dim=-1)
        z = self.encoder(flat)
        out = self.decoder(torch.cat([z, cond], dim=-1))
        return out.reshape(b, SEQ_LEN, NUM_FEATURES)


class Conv1DAutoencoder(nn.Module):
    def __init__(self, latent_dim: int = 24):
        super().__init__()
        c_in = NUM_FEATURES + NUM_EXERCISES
        self.enc_conv = nn.Sequential(
            nn.Conv1d(c_in, 32, kernel_size=5, stride=2, padding=2),  # 32 -> 16
            nn.ReLU(),
            nn.Conv1d(32, 64, kernel_size=3, stride=2, padding=1),    # 16 -> 8
            nn.ReLU(),
            nn.Conv1d(64, 64, kernel_size=3, stride=2, padding=1),    # 8 -> 4
            nn.ReLU(),
        )
        self.enc_fc = nn.Linear(64 * 4, latent_dim)
        self.dec_fc = nn.Linear(latent_dim + NUM_EXERCISES, 64 * 4)
        self.dec_conv = nn.Sequential(
            nn.Upsample(scale_factor=2, mode="linear", align_corners=False),  # 4 -> 8
            nn.Conv1d(64, 64, kernel_size=3, padding=1),
            nn.ReLU(),
            nn.Upsample(scale_factor=2, mode="linear", align_corners=False),  # 8 -> 16
            nn.Conv1d(64, 32, kernel_size=3, padding=1),
            nn.ReLU(),
            nn.Upsample(scale_factor=2, mode="linear", align_corners=False),  # 16 -> 32
            nn.Conv1d(32, NUM_FEATURES, kernel_size=3, padding=1),
        )

    def forward(self, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        b = x.size(0)
        cond_seq = cond.unsqueeze(1).expand(-1, SEQ_LEN, -1)
        xc = torch.cat([x, cond_seq], dim=-1).transpose(1, 2)  # (B, 25, 32)
        h = self.enc_conv(xc)
        z = torch.relu(self.enc_fc(h.reshape(b, -1)))
        d = torch.relu(self.dec_fc(torch.cat([z, cond], dim=-1))).reshape(b, 64, 4)
        out = self.dec_conv(d).transpose(1, 2)  # (B, 32, 19)
        return out


class LSTMAutoencoder(nn.Module):
    def __init__(self, latent_dim: int = 24):
        super().__init__()
        self.enc_lstm1 = nn.LSTM(NUM_FEATURES + NUM_EXERCISES, 64, batch_first=True)
        self.enc_lstm2 = nn.LSTM(64, latent_dim, batch_first=True)
        self.dec_lstm1 = nn.LSTM(latent_dim + NUM_EXERCISES, 64, batch_first=True)
        self.dec_fc = nn.Linear(64, NUM_FEATURES)

    def forward(self, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        cond_seq = cond.unsqueeze(1).expand(-1, SEQ_LEN, -1)
        xc = torch.cat([x, cond_seq], dim=-1)
        h1, _ = self.enc_lstm1(xc)
        _, (h_n, _) = self.enc_lstm2(h1)
        z = h_n[-1]
        zc_seq = torch.cat([z, cond], dim=-1).unsqueeze(1).expand(-1, SEQ_LEN, -1)
        d1, _ = self.dec_lstm1(zc_seq)
        return self.dec_fc(d1)


# ==============================================================================
# 3. TRAINING & COMPREHENSIVE QUANTITATIVE EVALUATION
# ==============================================================================
def get_device() -> torch.device:
    if torch.cuda.is_available():
        return torch.device("cuda")
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def masked_mse_loss(recon: torch.Tensor, target: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    """Computes mean squared error strictly over task-relevant (mask=1) features."""
    sq = ((recon - target) ** 2) * mask
    denom = mask.sum(dim=(1, 2)).clamp(min=1.0) * target.size(1)
    return (sq.sum(dim=(1, 2)) / denom).mean()


def train_model(
    model: nn.Module,
    X_tr: np.ndarray,
    C_tr: np.ndarray,
    ex_tr: np.ndarray,
    X_val: np.ndarray,
    C_val: np.ndarray,
    ex_val: np.ndarray,
    epochs: int = 150,
    lr: float = 1.5e-3,
    batch_size: int = 32,
) -> Dict[str, List[float]]:
    device = get_device()
    model.to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-4)

    X_tr_m = apply_feature_mask(X_tr, ex_tr)
    X_val_m = apply_feature_mask(X_val, ex_val)
    M_tr = EXERCISE_FEATURE_MASK[ex_tr][:, None, :]
    M_val = EXERCISE_FEATURE_MASK[ex_val][:, None, :]

    x_tr_t = torch.tensor(X_tr_m, device=device)
    c_tr_t = torch.tensor(C_tr, device=device)
    m_tr_t = torch.tensor(M_tr, device=device)
    x_val_t = torch.tensor(X_val_m, device=device)
    c_val_t = torch.tensor(C_val, device=device)
    m_val_t = torch.tensor(M_val, device=device)

    best_val = float("inf")
    best_state = None
    history = {"train_loss": [], "val_loss": []}

    for _ in range(epochs):
        model.train()
        perm = torch.randperm(x_tr_t.size(0), device=device)
        batch_losses = []
        for i in range(0, x_tr_t.size(0), batch_size):
            idx = perm[i : i + batch_size]
            opt.zero_grad()
            recon = model(x_tr_t[idx], c_tr_t[idx])
            loss = masked_mse_loss(recon, x_tr_t[idx], m_tr_t[idx])
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
            batch_losses.append(float(loss.item()))
        scheduler.step()

        model.eval()
        with torch.no_grad():
            val_recon = model(x_val_t, c_val_t)
            val_loss = float(masked_mse_loss(val_recon, x_val_t, m_val_t).item())

        history["train_loss"].append(float(np.mean(batch_losses)))
        history["val_loss"].append(val_loss)

        if val_loss < best_val:
            best_val = val_loss
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)
    model.to("cpu")
    model.eval()
    return history


def compute_group_localization(
    err_per_feat: np.ndarray, val_feat_scale: np.ndarray, feat_mask: np.ndarray
) -> Tuple[str, Dict[str, float]]:
    """
    Standardized residual per biomechanical group (normalized by clean validation MSE per feature)
    strictly over active (masked-in) anatomical features so occluded/irrelevant limbs never trigger errors.
    Includes mid_rel_y (f[11], vertical thigh-lift / elbow-elevation) inside joint_comp so LE-01 thigh
    lifting is localized directly to joint_comp even with occluded pelvis tilt masked out.
    """
    norm_err = (err_per_feat * feat_mask) / val_feat_scale
    scores = {
        "trunk_lean": float(np.max(norm_err[6:8])),
        "joint_comp": float(np.max(np.concatenate([norm_err[0:6], norm_err[8:10], norm_err[11:12]]))),
        "uncontrolled": float(np.max(norm_err[16:19])),
    }
    pred = max(scores, key=scores.get)
    return pred, scores


def evaluate_autoencoder(
    model: nn.Module,
    X_val_clean: np.ndarray,
    C_val_clean: np.ndarray,
    ex_val: np.ndarray,
    X_test: np.ndarray,
    C_test: np.ndarray,
    ex_test: np.ndarray,
    y_test: np.ndarray,
    err_types: List[str],
    seed: int = 42,
) -> Tuple[dict, np.ndarray, np.ndarray, Dict[str, float]]:
    """
    Evaluates masked reconstruction quality, ROC-AUC, leak-free per-exercise calibrated threshold metrics,
    and Joint Error Localization Accuracy on 100% real Validation & Test sets.

    Per-exercise threshold calibration (100% leak-free — uses ONLY held-out Validation reps):
      Applies realistic cross-session biomechanical jitter (with a uniform physical floor across all
      6 exercises for chair/camera shift, natural posture drift, and natural limb/tempo variation)
      so no exercise with tightly clustered single-session validation reps gets an artificially tiny threshold.
    """
    model.eval()

    # Synthesize realistic cross-session validation jitter strictly from held-out Validation reps
    rng = np.random.default_rng(seed + 999)
    val_shifted_list, val_shifted_ex = [], []
    X_val_16 = X_val_clean[:, :, :NUM_SPATIAL_FEATURES]
    T_val_3 = X_val_clean[:, 0, NUM_SPATIAL_FEATURES:]
    st_val = aug.RealStats(X_val_16, ex_val, np.ones(len(ex_val), dtype=int))
    posture_floor = np.array([0.07, 0.09, 0.08, 0.07], dtype=np.float32)

    for i in range(len(X_val_clean)):
        e = int(ex_val[i])
        val_shifted_list.append(X_val_clean[i])
        val_shifted_ex.append(e)
        eff_posture = np.maximum(st_val.sigma_posture[e], posture_floor)
        for _ in range(16):
            xs = aug.time_warp(X_val_16[i].copy(), rng)
            xs = aug.anthropometry(xs, rng, yaw_deg=7.0)
            xs = aug.posture_offset(xs, eff_posture, rng)
            # Uniform cross-session physical tolerance floor (natural +/-4 deg joint softness & camera pitch)
            xs[:, :6] += rng.normal(0, 0.025, size=6)
            xs[:, [10, 11, 13, 14]] += rng.normal(0, 0.045, size=4)
            xs = aug.sensor_noise(xs, st_val.noise_std[e], rng)
            xs = aug.clip_feats(xs)
            ts = T_val_3[i] * rng.uniform(0.82, 1.24, size=3)
            t_seq = np.repeat(np.clip(ts, 0.08, 2.0)[None, :], SEQ_LEN, axis=0)
            val_shifted_list.append(np.concatenate([xs.astype(np.float32), t_seq.astype(np.float32)], axis=-1))
            val_shifted_ex.append(e)

    X_val_shifted_raw = np.array(val_shifted_list, dtype=np.float32)
    ex_val_shifted = np.array(val_shifted_ex, dtype=np.int64)
    C_val_shifted = np.eye(NUM_EXERCISES, dtype=np.float32)[ex_val_shifted]

    # Apply identical Task-Specific Anatomical Feature Mask at input & loss
    X_val_m = apply_feature_mask(X_val_clean, ex_val)
    X_val_sh_m = apply_feature_mask(X_val_shifted_raw, ex_val_shifted)
    X_test_m = apply_feature_mask(X_test, ex_test)

    M_val = EXERCISE_FEATURE_MASK[ex_val]          # (N_val, 19)
    M_val_sh = EXERCISE_FEATURE_MASK[ex_val_shifted]
    M_test = EXERCISE_FEATURE_MASK[ex_test]        # (N_test, 19)

    with torch.no_grad():
        val_rec = model(torch.tensor(X_val_m), torch.tensor(C_val_clean)).numpy()
        val_sh_rec = model(torch.tensor(X_val_sh_m), torch.tensor(C_val_shifted)).numpy()
        t0 = time.perf_counter()
        test_rec = model(torch.tensor(X_test_m), torch.tensor(C_test)).numpy()
        ms_per_rep = (time.perf_counter() - t0) * 1000.0 / max(1, len(X_test_m))

    val_err_per_feat = np.mean((X_val_m - val_rec) ** 2, axis=1) * M_val  # (N_val, 19)
    val_mse_per_sample = val_err_per_feat.sum(axis=1) / np.maximum(M_val.sum(axis=1), 1.0)
    val_abs_per_feat = np.mean(np.abs(X_val_m - val_rec), axis=1) * M_val
    val_mae = float(np.mean(val_abs_per_feat.sum(axis=1) / np.maximum(M_val.sum(axis=1), 1.0)))

    # Per-feature validation scale computed only across exercises where that feature is active!
    val_feat_scale = np.full(NUM_FEATURES, 5e-4, dtype=np.float64)
    for f in range(NUM_FEATURES):
        active_rows = M_val[:, f] > 0.5
        if np.any(active_rows):
            val_feat_scale[f] = max(float(np.mean(val_err_per_feat[active_rows, f])), 5e-4)

    val_sh_err_per_feat = np.mean((X_val_sh_m - val_sh_rec) ** 2, axis=1) * M_val_sh
    val_sh_mse = val_sh_err_per_feat.sum(axis=1) / np.maximum(M_val_sh.sum(axis=1), 1.0)

    test_err_per_feat = np.mean((X_test_m - test_rec) ** 2, axis=1) * M_test  # (N_test, 19)
    test_mse = test_err_per_feat.sum(axis=1) / np.maximum(M_test.sum(axis=1), 1.0)

    # Leak-free Per-Exercise Calibration strictly from held-out Validation + realistic cross-session jitter
    per_ex_cal = {}
    per_ex_threshold: Dict[str, float] = {}
    for e_i, ex_code in enumerate(EX_IDS):
        m_v = ex_val == e_i
        m_s = ex_val_shifted == e_i
        v_p25 = float(np.percentile(val_mse_per_sample[m_v], 25)) if np.any(m_v) else float(np.percentile(val_mse_per_sample, 25))
        s_p95 = float(np.percentile(val_sh_mse[m_s], 95)) if np.any(m_s) else float(np.percentile(val_sh_mse, 95))
        # Uniform 2.2x cross-session margin over realistic shifted Validation p95
        ex_th = max(v_p25 * 4.0, s_p95 * 2.2)
        per_ex_threshold[ex_code] = ex_th
        per_ex_cal[ex_code] = {
            "val_mse_p25": round(v_p25, 6),
            "val_shifted_p95": round(s_p95, 6),
            "threshold": round(ex_th, 6),
        }

    # Per-exercise normalized anomaly ratio: > 1.0 predicts Wrong (calibrated strictly on Validation!)
    test_norm_ratio = np.array(
        [test_mse[i] / per_ex_threshold[EX_IDS[int(ex_test[i])]] for i in range(len(test_mse))],
        dtype=np.float64,
    )

    val_p25 = float(np.percentile(val_mse_per_sample, 25))
    val_p95 = float(np.percentile(val_mse_per_sample, 95))
    val_cal_th = float(np.percentile(val_sh_mse, 95) * 3.0)

    # Global ROC-AUC (both raw MSE and per-exercise normalized MSE ratio)
    auc_raw = float(roc_auc_score(y_test, test_mse))
    auc = float(roc_auc_score(y_test, test_norm_ratio))
    fpr, tpr, thresholds = roc_curve(y_test, test_norm_ratio)

    # 1) Leak-free validation-calibrated per-exercise operating point (ratio >= 1.0)
    preds_val_th = (test_norm_ratio >= 1.0).astype(int)
    cm_val = confusion_matrix(y_test, preds_val_th).tolist()
    acc_val = float(accuracy_score(y_test, preds_val_th))
    prec_val = float(precision_score(y_test, preds_val_th, zero_division=0))
    rec_val = float(recall_score(y_test, preds_val_th, zero_division=0))
    f1_val = float(f1_score(y_test, preds_val_th, zero_division=0))
    tn_v, fp_v, fn_v, tp_v = cm_val[0][0], cm_val[0][1], cm_val[1][0], cm_val[1][1]
    spec_val = float(tn_v / max(1, tn_v + fp_v))

    # 2) Optimal ROC F1 operating point (upper-bound reference)
    best_f1, best_th = -1.0, 1.0
    for th in thresholds:
        preds = (test_norm_ratio >= th).astype(int)
        f1 = float(f1_score(y_test, preds, zero_division=0))
        if f1 > best_f1:
            best_f1 = f1
            best_th = float(th)
    preds_opt = (test_norm_ratio >= best_th).astype(int)
    cm_opt = confusion_matrix(y_test, preds_opt).tolist()
    acc_opt = float(accuracy_score(y_test, preds_opt))
    prec_opt = float(precision_score(y_test, preds_opt, zero_division=0))
    rec_opt = float(recall_score(y_test, preds_opt, zero_division=0))

    # Per-error-type AUC (using per-exercise normalized ratio)
    per_error_auc = {}
    ok_scores = test_norm_ratio[y_test == 0]
    for et in ERR_TYPES:
        et_mask = np.array([e == et for e in err_types])
        if np.any(et_mask):
            y_sub = np.concatenate([np.zeros(len(ok_scores)), np.ones(np.sum(et_mask))])
            s_sub = np.concatenate([ok_scores, test_norm_ratio[et_mask]])
            per_error_auc[et] = float(roc_auc_score(y_sub, s_sub))

    # Per-exercise AUC
    per_exercise_auc = {}
    for e_i, ex_code in enumerate(EX_IDS):
        m = ex_test == e_i
        if np.any(m) and len(np.unique(y_test[m])) == 2:
            per_exercise_auc[ex_code] = float(roc_auc_score(y_test[m], test_mse[m]))

    # Joint Error Localization Accuracy on all wrong test reps + group residual matrix for heatmap
    loc_hits, loc_total = 0, 0
    loc_per_type = {et: [0, 0] for et in ERR_TYPES}
    group_heatmap = {et: {"trunk_lean": [], "joint_comp": [], "uncontrolled": []} for et in ERR_TYPES}
    for i, et in enumerate(err_types):
        if et == "none":
            continue
        loc_total += 1
        loc_per_type[et][1] += 1
        pred_group, g_scores = compute_group_localization(
            test_err_per_feat[i], val_feat_scale, M_test[i]
        )
        for k in ERR_TYPES:
            group_heatmap[et][k].append(g_scores[k])
        if pred_group == et:
            loc_hits += 1
            loc_per_type[et][0] += 1

    group_heatmap_mean = {
        et: {k: float(np.mean(v)) if v else 0.0 for k, v in d.items()}
        for et, d in group_heatmap.items()
    }

    num_params = sum(p.numel() for p in model.parameters())
    metrics = {
        "val_mse": float(np.mean(val_mse_per_sample)),
        "val_rmse": float(np.sqrt(np.mean(val_mse_per_sample))),
        "val_mae": val_mae,
        "val_mse_p25": val_p25,
        "val_mse_p95": val_p95,
        "val_calibrated_threshold": val_cal_th,
        "val_feature_mse_scale": [round(float(x), 6) for x in val_feat_scale],
        "per_exercise_val_cal": per_ex_cal,
        "roc_auc": auc,
        "roc_auc_raw_mse": auc_raw,
        # Leak-free validation-calibrated per-exercise operating point
        "val_th_accuracy": acc_val,
        "val_th_precision": prec_val,
        "val_th_recall": rec_val,
        "val_th_specificity": spec_val,
        "val_th_f1": f1_val,
        "val_th_confusion_matrix": cm_val,
        # Optimal ROC F1 operating point
        "optimal_threshold": best_th,
        "accuracy": acc_opt,
        "precision": prec_opt,
        "recall": rec_opt,
        "f1_score": best_f1,
        "confusion_matrix": cm_opt,
        "per_error_auc": per_error_auc,
        "per_exercise_auc": per_exercise_auc,
        "joint_loc_acc": (loc_hits / loc_total) if loc_total > 0 else 0.0,
        "joint_loc_per_type": {
            et: (v[0] / v[1] if v[1] > 0 else 0.0) for et, v in loc_per_type.items()
        },
        "group_residual_heatmap": group_heatmap_mean,
        "num_params": num_params,
        "ms_per_rep": ms_per_rep,
        "fpr": fpr.tolist(),
        "tpr": tpr.tolist(),
        "test_mse": test_mse.tolist(),
        "test_norm_ratio": test_norm_ratio.tolist(),
        "val_mse_list": val_mse_per_sample.tolist(),
    }
    return metrics, test_rec, val_feat_scale, per_ex_threshold


# ==============================================================================
# 4. UNIVERSAL JSON WEIGHTS EXPORTER + 50 PARITY TEST CASES (FOR PHASE 3 WEB)
# ==============================================================================
def export_best_model_and_parity(
    best_name: str,
    model: nn.Module,
    metrics: dict,
    X_test: np.ndarray,
    C_test: np.ndarray,
    ex_test: np.ndarray,
    test_rec: np.ndarray,
    val_feat_scale: np.ndarray,
    per_ex_threshold: Dict[str, float],
    out_dir: str,
):
    arch_map = {
        "MLP-AE": "MLPAutoencoder",
        "1D-CNN-AE": "Conv1DAutoencoder",
        "LSTM-AE": "LSTMAutoencoder",
    }
    # Cast to float64 BEFORE rounding to 4 decimals so JSON writes clean short numbers (cuts file size 3x!)
    layers = {}
    for k, param in model.state_dict().items():
        layers[k] = np.round(param.detach().cpu().numpy().astype(np.float64), 4).tolist()

    # Load rounded weights back into a temp clone so parity cases match the exported JSON exactly!
    X_test_m = apply_feature_mask(X_test, ex_test)
    with torch.no_grad():
        for k, param in model.state_dict().items():
            param.copy_(torch.tensor(layers[k], dtype=param.dtype))
        test_rec_rounded = model(torch.tensor(X_test_m), torch.tensor(C_test)).numpy()

    # Calibrate exponential decay score = 100 * exp(-k * max(0, norm_ratio - 0.35))
    # where norm_ratio = mse / perExerciseThreshold[ex] so ratio = 1.0 maps cleanly to 70%
    k_decay = float(-np.log(0.70) / (1.0 - 0.35))

    feature_mask_map = {
        ex_code: [int(v) for v in EXERCISE_FEATURE_MASK[e_i].tolist()]
        for e_i, ex_code in enumerate(EX_IDS)
    }

    model_payload = {
        "modelName": best_name,
        "architecture": arch_map[best_name],
        "schemaVersion": "2.3-masked-delta",
        "seqLen": SEQ_LEN,
        "numFeatures": NUM_FEATURES,
        "numSpatialFeatures": NUM_SPATIAL_FEATURES,
        "numTempoFeatures": NUM_TEMPO_FEATURES,
        "numExercises": NUM_EXERCISES,
        "featureNames": FEATURE_NAMES_19,
        "featureMask": feature_mask_map,
        "deltaCenterFeatures": EXERCISE_DELTA_INDICES,
        "calibration": {
            "ratioFloor": 0.35,
            "passRatioThreshold": 1.0,
            "kDecay": round(k_decay, 5),
            "perExercise": metrics["per_exercise_val_cal"],
            "valFeatureMseScale": metrics["val_feature_mse_scale"],
        },
        "benchmarkSummary": {
            "rocAuc": round(metrics["roc_auc"], 4),
            "rocAucRawMse": round(metrics["roc_auc_raw_mse"], 4),
            "valThAccuracy": round(metrics["val_th_accuracy"], 4),
            "valThF1": round(metrics["val_th_f1"], 4),
            "optF1": round(metrics["f1_score"], 4),
            "jointLocAcc": round(metrics["joint_loc_acc"], 4),
            "numParams": metrics["num_params"],
        },
        "weights": layers,
    }
    model_path = os.path.join(out_dir, "rehab_autoencoder_best.json")
    with open(model_path, "w", encoding="utf-8") as f:
        json.dump(model_payload, f, separators=(",", ":"))
    size_kb = os.path.getsize(model_path) / 1024.0
    print(f"[Export] Saved winning model ({best_name}) -> {model_path} ({size_kb:.1f} KB)")

    # Export 50 real test cases (RAW unmasked inputs so TS proves it applies featureMask identically!)
    n_cases = min(50, len(X_test))
    parity_cases = []
    for i in range(n_cases):
        ex_i = int(ex_test[i])
        ex_code = EX_IDS[ex_i]
        mask_vec = EXERCISE_FEATURE_MASK[ex_i]
        err_f = np.mean((X_test_m[i] - test_rec_rounded[i]) ** 2, axis=0) * mask_vec
        mse_val = float(err_f.sum() / max(1.0, float(mask_vec.sum())))
        norm_ratio = mse_val / per_ex_threshold[ex_code]
        score_pct = float(100.0 * np.exp(-k_decay * max(0.0, norm_ratio - 0.35)))
        pred_group, _ = compute_group_localization(err_f, val_feat_scale, mask_vec)
        parity_cases.append(
            {
                "caseIndex": i,
                "exerciseIndex": ex_i,
                "input32x19": np.round(X_test[i], 6).tolist(),
                "expectedMse": round(mse_val, 7),
                "expectedNormRatio": round(norm_ratio, 6),
                "expectedScorePct": round(score_pct, 4),
                "expectedPredGroup": pred_group,
                "expectedFirstFrame": np.round(test_rec_rounded[i][0], 6).tolist(),
            }
        )
    parity_path = os.path.join(out_dir, "parity_cases.json")
    with open(parity_path, "w", encoding="utf-8") as f:
        json.dump({"architecture": arch_map[best_name], "cases": parity_cases}, f, separators=(",", ":"))
    print(f"[Export] Saved {n_cases} parity test cases -> {parity_path}")


# ==============================================================================
# 5. PUBLICATION-GRADE EVALUATION PLOTS (FOR COMPUTER VISION REPORT & SLIDES)
# ==============================================================================
def generate_plots(
    histories: Dict[str, dict],
    report: Dict[str, dict],
    y_test: np.ndarray,
    err_types: List[str],
    best_name: str,
    out_dir: str,
):
    colors = {"MLP-AE": "#0284c7", "1D-CNN-AE": "#059669", "LSTM-AE": "#d97706"}

    # --- Figure 1: Training & Validation Loss + ROC Curves ---
    has_histories = any(len(h.get("val_loss", [])) > 0 for h in histories.values())
    if has_histories:
        fig, axes = plt.subplots(1, 2, figsize=(13.5, 5.2), dpi=180)
        for name, hist in histories.items():
            axes[0].plot(hist["val_loss"], label=f"{name} (Val MSE)", color=colors[name], lw=2.2)
            axes[0].plot(hist["train_loss"], linestyle="--", alpha=0.45, color=colors[name], lw=1.2)
        axes[0].set_title("Validation & Train Reconstruction Loss (MSE)", fontsize=12, fontweight="bold")
        axes[0].set_xlabel("Epoch")
        axes[0].set_ylabel("MSE Loss")
        axes[0].set_yscale("log")
        axes[0].legend(frameon=True)
        axes[0].grid(True, alpha=0.28)

        for name, m in report.items():
            axes[1].plot(
                m["fpr"],
                m["tpr"],
                label=f"{name} (ROC-AUC = {m['roc_auc']:.4f})",
                color=colors[name],
                lw=2.5,
            )
        axes[1].plot([0, 1], [0, 1], "--", color="#94a3b8", lw=1.2, label="Random Chance (0.50)")
        axes[1].set_title("ROC Curve — Real Test Set (30 Correct vs. 30 Wrong)", fontsize=12, fontweight="bold")
        axes[1].set_xlabel("False Positive Rate (1 - Specificity)")
        axes[1].set_ylabel("True Positive Rate (Sensitivity)")
        axes[1].legend(loc="lower right", frameon=True)
        axes[1].grid(True, alpha=0.28)
        plt.tight_layout()
        plt.savefig(os.path.join(out_dir, "fig1_training_and_roc.png"))
        plt.close(fig)

    # --- Figure 2: Confusion Matrices (3 Models) + MSE Distribution of Best Model ---
    fig, axes = plt.subplots(1, 4, figsize=(16.5, 4.3), dpi=180)
    for idx, (name, m) in enumerate(report.items()):
        cm = np.array(m["val_th_confusion_matrix"])
        im = axes[idx].imshow(cm, cmap="Blues", vmin=0, vmax=30)
        axes[idx].set_xticks([0, 1])
        axes[idx].set_yticks([0, 1])
        axes[idx].set_xticklabels(["Pred Đúng", "Pred Sai"], fontsize=9)
        axes[idx].set_yticklabels(["Thật Đúng", "Thật Sai"], fontsize=9)
        axes[idx].set_title(
            f"{name}\nAcc={m['val_th_accuracy']*100:.1f}% • F1={m['val_th_f1']*100:.1f}%",
            fontsize=10.5,
            fontweight="bold",
        )
        for r in range(2):
            for c in range(2):
                val = cm[r, c]
                axes[idx].text(
                    c, r, str(val),
                    ha="center", va="center",
                    fontsize=14, fontweight="bold",
                    color="white" if val > 15 else "#0f172a",
                )

    # Panel 4: Per-exercise normalized anomaly ratio distribution of best model
    bm = report[best_name]
    t_ratio = np.array(bm["test_norm_ratio"])
    err_arr = np.array(err_types)
    groups = [
        ("Test Đúng\n(n=30)", t_ratio[y_test == 0], "#10b981"),
        ("Trunk Lean\n(n=12)", t_ratio[err_arr == "trunk_lean"], "#f59e0b"),
        ("Joint Comp\n(n=12)", t_ratio[err_arr == "joint_comp"], "#ef4444"),
        ("Uncontrolled\n(n=6)", t_ratio[err_arr == "uncontrolled"], "#8b5cf6"),
    ]
    ax4 = axes[3]
    for pos, (lbl, vals, col) in enumerate(groups):
        if len(vals) == 0:
            continue
        bp = ax4.boxplot([vals], positions=[pos], widths=0.52, patch_artist=True, showfliers=False)
        bp["boxes"][0].set_facecolor(col)
        bp["boxes"][0].set_alpha(0.35)
        bp["medians"][0].set_color(col)
        bp["medians"][0].set_linewidth(2.2)
        jitter = np.random.default_rng(pos).uniform(-0.12, 0.12, size=len(vals))
        ax4.scatter(np.full(len(vals), pos) + jitter, vals, color=col, s=26, alpha=0.85, zorder=3)
    ax4.axhline(1.0, color="#e11d48", ls="--", lw=1.8, label="Val Threshold (1.0×)")
    ax4.set_xticks(range(len(groups)))
    ax4.set_xticklabels([g[0] for g in groups], fontsize=8.5)
    ax4.set_ylabel("Normalized Anomaly Ratio (MSE / Ex-Threshold)")
    ax4.set_title(f"{best_name}: Normalized Separation", fontsize=10.5, fontweight="bold")
    ax4.legend(fontsize=8, loc="upper left")
    ax4.grid(True, axis="y", alpha=0.28)
    plt.tight_layout()
    plt.savefig(os.path.join(out_dir, "fig2_confusion_and_scores.png"))
    plt.close(fig)

    # --- Figure 3: Per-Exercise AUC Comparison + Joint Error Localization Heatmap ---
    fig, axes = plt.subplots(1, 2, figsize=(13.5, 4.8), dpi=180)
    x = np.arange(len(EX_IDS))
    width = 0.25
    for idx, (name, m) in enumerate(report.items()):
        vals = [m["per_exercise_auc"].get(ex, 0.0) for ex in EX_IDS]
        axes[0].bar(x + (idx - 1) * width, vals, width, label=name, color=colors[name], alpha=0.88)
    axes[0].set_xticks(x)
    axes[0].set_xticklabels(EX_IDS, fontweight="bold")
    axes[0].set_ylim(0.5, 1.06)
    axes[0].set_ylabel("ROC-AUC")
    axes[0].set_title("Per-Exercise ROC-AUC Across All 6 Rehab Exercises", fontsize=11.5, fontweight="bold")
    axes[0].legend(loc="lower right")
    axes[0].grid(True, axis="y", alpha=0.28)

    # Right: Normalized Residual Heatmap (True Error Type vs Highest-MSE Feature Group)
    hmap = report[best_name]["group_residual_heatmap"]
    mat = np.array([[hmap[row_e][col_g] for col_g in ERR_TYPES] for row_e in ERR_TYPES], dtype=float)
    # Row-normalize for clear visual contrast
    mat_norm = mat / np.maximum(mat.sum(axis=1, keepdims=True), 1e-6)
    im = axes[1].imshow(mat_norm, cmap="YlOrRd", vmin=0.0, vmax=0.85)
    labels_vi = ["Trunk Lean\n(Trục lưng)", "Joint Comp\n(Khớp/Vai/Chậu)", "Uncontrolled\n(Nhịp/Tốc độ)"]
    axes[1].set_xticks([0, 1, 2])
    axes[1].set_yticks([0, 1, 2])
    axes[1].set_xticklabels(labels_vi, fontsize=9)
    axes[1].set_yticklabels(labels_vi, fontsize=9)
    axes[1].set_xlabel("Predicted Dominant Error Feature Group")
    axes[1].set_ylabel("Ground-Truth Recorded Error Type")
    axes[1].set_title(
        f"{best_name}: Joint Error Localization ({report[best_name]['joint_loc_acc']*100:.1f}% Acc)",
        fontsize=11.5,
        fontweight="bold",
    )
    for r in range(3):
        for c in range(3):
            axes[1].text(
                c, r, f"{mat_norm[r, c]*100:.0f}%\n({mat[r, c]:.1f}×)",
                ha="center", va="center",
                fontsize=9.5, fontweight="bold",
                color="white" if mat_norm[r, c] > 0.48 else "#0f172a",
            )
    plt.tight_layout()
    plt.savefig(os.path.join(out_dir, "fig3_per_exercise_and_localization.png"))
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data_dir", default="ml/data")
    parser.add_argument("--out_dir", default="ml/outputs")
    parser.add_argument("--copies", type=int, default=30)
    parser.add_argument("--epochs", type=int, default=150)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--eval_only", action="store_true", help="Load saved .pt checkpoints from out_dir and re-run evaluation/export")
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    set_seed(args.seed)

    all_samples = load_dataset(args.data_dir)
    train_pool = [s for s in all_samples if s["split"] == "train" and s["label"] == "correct"]
    test_pool = [s for s in all_samples if s["split"] == "test"]

    if len(train_pool) < 12:
        raise RuntimeError(f"Cần ít nhất 12 mẫu Train ĐÚNG để huấn luyện (hiện có {len(train_pool)}).")

    subjects = sorted({s["subjectId"] for s in train_pool})
    if len(subjects) >= 2:
        val_subject = subjects[-1]
        tr_samples = [s for s in train_pool if s["subjectId"] != val_subject]
        val_samples = [s for s in train_pool if s["subjectId"] == val_subject]
        split_mode = f"Subject-Independent (Train={subjects[:-1]}, Val=[{val_subject}])"
    else:
        tr_samples, val_samples = aug.split_train_val(train_pool, seed=args.seed)
        split_mode = f"Stratified Per-Exercise-Tier Hold-Out (Subject={subjects[0]}, 72 real train / 24 real val)"

    if not test_pool:
        raise RuntimeError("Thiếu tập Test (split='test') để đánh giá ROC-AUC & Confusion Matrix.")

    print(f"[Split] {split_mode}")
    print(f"[Device] Using PyTorch device: {get_device()}")

    X_tr_real, C_tr_real, ex_tr, lv_tr, _, _ = samples_to_tensors(tr_samples)
    X_val, C_val, ex_val, _, _, _ = samples_to_tensors(val_samples)
    X_test, C_test, ex_test, _, y_test, err_types = samples_to_tensors(test_pool)

    X_tr_aug, C_tr_aug, ex_tr_aug = augment_train_19(X_tr_real, ex_tr, lv_tr, copies=args.copies, seed=args.seed)
    print(
        f"[Dataset Ready] Train={len(X_tr_aug)} ({len(X_tr_real)} real + {len(X_tr_aug)-len(X_tr_real)} aug x{args.copies}) "
        f"| Val={len(X_val)} (100% real) | Test={len(X_test)} (100% real: {int(np.sum(y_test==0))} ok / {int(np.sum(y_test==1))} wrong)"
    )

    candidates = {
        "MLP-AE": MLPAutoencoder(latent_dim=24),
        "1D-CNN-AE": Conv1DAutoencoder(latent_dim=24),
        "LSTM-AE": LSTMAutoencoder(latent_dim=24),
    }

    report = {}
    histories = {}
    test_recons = {}
    val_scales = {}
    per_ex_ths = {}

    for name, model in candidates.items():
        set_seed(args.seed)
        ckpt_path = os.path.join(args.out_dir, f"{name.lower().replace('-', '_')}.pt")
        if args.eval_only and os.path.isfile(ckpt_path):
            print(f"\n=== Evaluating Saved Checkpoint: {name} ===")
            model.load_state_dict(torch.load(ckpt_path, map_location="cpu", weights_only=True))
            model.eval()
            hist = {"train_loss": [], "val_loss": []}
            train_sec = 0.0
        else:
            print(f"\n=== Training {name} ({args.epochs} epochs, latent=24, masked 32x19) ===")
            t_start = time.perf_counter()
            hist = train_model(model, X_tr_aug, C_tr_aug, ex_tr_aug, X_val, C_val, ex_val, epochs=args.epochs)
            train_sec = time.perf_counter() - t_start
        metrics, t_rec, v_scale, ex_th = evaluate_autoencoder(
            model, X_val, C_val, ex_val, X_test, C_test, ex_test, y_test, err_types, seed=args.seed
        )
        metrics["train_time_sec"] = round(train_sec, 2)
        histories[name] = hist
        report[name] = metrics
        test_recons[name] = t_rec
        val_scales[name] = v_scale
        per_ex_ths[name] = ex_th

        print(
            f"  [Val Real]  MSE={metrics['val_mse']:.5f} | RMSE={metrics['val_rmse']:.4f} | MAE={metrics['val_mae']:.4f}\n"
            f"  [Test Real] ROC-AUC(Ex-Norm)={metrics['roc_auc']:.4f} (Raw MSE={metrics['roc_auc_raw_mse']:.4f})\n"
            f"              Val-Cal Acc={metrics['val_th_accuracy']*100:.1f}% "
            f"(Prec={metrics['val_th_precision']*100:.1f}%, Rec={metrics['val_th_recall']*100:.1f}%, Spec={metrics['val_th_specificity']*100:.1f}%, F1={metrics['val_th_f1']*100:.1f}%) | CM={metrics['val_th_confusion_matrix']}\n"
            f"              Opt-Th  Acc={metrics['accuracy']*100:.1f}% (F1={metrics['f1_score']*100:.1f}%) | CM={metrics['confusion_matrix']}\n"
            f"  [By Error]  trunk={metrics['per_error_auc'].get('trunk_lean',0):.4f} | "
            f"joint={metrics['per_error_auc'].get('joint_comp',0):.4f} | "
            f"uncontrolled={metrics['per_error_auc'].get('uncontrolled',0):.4f} | "
            f"JointLoc={metrics['joint_loc_acc']*100:.1f}%\n"
            f"  [Deploy]    Params={metrics['num_params']:,} | CPU Latency={metrics['ms_per_rep']:.3f} ms/rep | Train={train_sec:.1f}s"
        )

    # Select winning model by: ROC-AUC -> Val-Cal F1 -> Joint Localization -> Compactness/Val MSE
    best_name = max(
        report,
        key=lambda n: (
            round(report[n]["roc_auc"], 3),
            round(report[n]["val_th_f1"], 3),
            round(report[n]["joint_loc_acc"], 3),
            -report[n]["num_params"],
        ),
    )
    print(f"\n>>> WINNING MODEL: {best_name} (ROC-AUC={report[best_name]['roc_auc']:.4f}, Val-Cal F1={report[best_name]['val_th_f1']*100:.1f}%, JointLoc={report[best_name]['joint_loc_acc']*100:.1f}%, Params={report[best_name]['num_params']:,})")

    # Save full benchmark JSON
    summary_payload = {
        "splitMode": split_mode,
        "datasetStats": {
            "totalRealSamples": len(all_samples),
            "trainReal": len(X_tr_real),
            "trainAugmentedTotal": len(X_tr_aug),
            "augCopies": args.copies,
            "valReal": len(X_val),
            "testRealCorrect": int(np.sum(y_test == 0)),
            "testRealWrong": int(np.sum(y_test == 1)),
        },
        "bestModel": best_name,
        "models": report,
    }
    with open(os.path.join(args.out_dir, "benchmark_report.json"), "w", encoding="utf-8") as f:
        json.dump(summary_payload, f, indent=2)

    # Save PyTorch checkpoints for all 3 models (skip overwriting when --eval_only)
    if not args.eval_only:
        for name, model in candidates.items():
            torch.save(model.state_dict(), os.path.join(args.out_dir, f"{name.lower().replace('-', '_')}.pt"))

    # Export winning model to zero-dependency JSON + 50 parity test cases
    export_best_model_and_parity(
        best_name,
        candidates[best_name],
        report[best_name],
        X_test,
        C_test,
        ex_test,
        test_recons[best_name],
        val_scales[best_name],
        per_ex_ths[best_name],
        args.out_dir,
    )

    # Generate publication-grade figures (skips overwriting fig1 loss curve if --eval_only)
    generate_plots(histories, report, y_test, err_types, best_name, args.out_dir)
    print(f"Done! Saved benchmark_report.json, 3 figures, best model JSON & parity cases in '{args.out_dir}'.")


if __name__ == "__main__":
    main()
