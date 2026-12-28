"""
augment_dataset.py — Physically-motivated augmentation for the NeuroRehab Conditional Temporal Autoencoder.

Operates on the 32x16 normalized feature matrices (already side-canonicalized & body-frame aligned).
Rules that keep the result realistic:
  * Only TRAIN-CORRECT reps are augmented, and ONLY AFTER the real reps are split (no leakage).
  * Real TEST reps (correct + wrong) are never augmented or used to build the training set.
  * Every transform mimics a real source of between-person / between-session variation:
      - time_warp        : different tempo / different timing of the peak
      - amplitude_mix    : interpolate two real reps of the same exercise (neighbouring tiers)
                           -> fills the continuum between the 4 tiers
      - anthropometry    : limb-length / torso ratio of another person (coords features 10..15)
      - posture_offset   : small natural trunk/shoulder/pelvis offsets (std measured from real data)
      - sensor_noise     : landmark jitter
  * Synthetic WRONG reps are provided ONLY for stress tests / threshold sanity checks (never as the final test).

Usage:
  python ml/augment_dataset.py --data_dir ml/data --out_dir ml/outputs --copies 20
"""

import argparse
import glob
import json
import os
from typing import Dict, List, Tuple

import numpy as np

SEQ_LEN, NUM_FEAT, NUM_EX = 32, 16, 6
EX_IDS = ["UE-01", "UE-02", "UE-03", "LE-01", "LE-02", "LE-03"]
ERR_TYPES = ["trunk_lean", "joint_comp", "uncontrolled"]
# feature indices
F_SH, F_EL, F_HIP, F_KN, F_OEL, F_OKN = 0, 1, 2, 3, 4, 5
F_LAT, F_SAG, F_HIKE, F_PELV = 6, 7, 8, 9
F_COORDS = [10, 11, 12, 13, 14, 15]


# --------------------------------------------------------------------------- loading
def load_samples(data_dir: str) -> List[dict]:
    seen, out = set(), []
    for fp in sorted(glob.glob(os.path.join(data_dir, "*.json"))):
        with open(fp, encoding="utf-8") as f:
            for s in json.load(f).get("samples", []):
                if s["sampleUuid"] not in seen:
                    seen.add(s["sampleUuid"])
                    out.append(s)
    return out


def to_arrays(samples: List[dict]) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    X = np.array([s["features32x16"] for s in samples], dtype=np.float32)
    ex = np.array([int(s["exerciseIndex"]) for s in samples])
    lv = np.array([int(s["amplitudeLevel"]) for s in samples])
    return X, ex, lv


def split_train_val(samples: List[dict], seed: int = 0):
    """Hold out 1 rep per (subject, exercise, tier) as validation BEFORE augmenting anything."""
    rng = np.random.default_rng(seed)
    groups: Dict[tuple, List[int]] = {}
    for i, s in enumerate(samples):
        groups.setdefault((s["subjectId"], s["exerciseId"], s["amplitudeLevel"]), []).append(i)
    tr, va = [], []
    for idx in groups.values():
        idx = list(idx)
        rng.shuffle(idx)
        va.append(idx[0])
        tr.extend(idx[1:])
    return [samples[i] for i in tr], [samples[i] for i in va]


# --------------------------------------------------------------------------- transforms
def _interp_time(x: np.ndarray, t_new: np.ndarray) -> np.ndarray:
    t_old = np.linspace(0, 1, SEQ_LEN)
    return np.stack([np.interp(t_new, t_old, x[:, d]) for d in range(x.shape[1])], axis=1)


def time_warp(x: np.ndarray, rng) -> np.ndarray:
    a = rng.uniform(-0.6, 0.6)  # |a| < 1 keeps the warp monotone
    t = np.linspace(0, 1, SEQ_LEN)
    t_new = np.clip(t + a * np.sin(2 * np.pi * t) / (2 * np.pi), 0, 1)
    return _interp_time(x, t_new)


def amplitude_mix(x: np.ndarray, partners: List[np.ndarray], rng) -> np.ndarray:
    xb = partners[rng.integers(len(partners))]
    alpha = rng.uniform(0.0, 1.0)
    return (1 - alpha) * x + alpha * xb


def anthropometry(x: np.ndarray, rng, yaw_deg: float = 4.0) -> np.ndarray:
    y = x.copy()
    s = rng.uniform(0.92, 1.08)  # limb / torso length ratio of another person
    y[:, F_COORDS] *= s
    phi = np.deg2rad(rng.uniform(-yaw_deg, yaw_deg))  # residual yaw-calibration error
    c, sn = np.cos(phi), np.sin(phi)
    for xi, zi in [(10, 12), (13, 15)]:
        xx, zz = y[:, xi].copy(), y[:, zi].copy()
        y[:, xi], y[:, zi] = xx * c - zz * sn, xx * sn + zz * c
    return y


def posture_offset(x: np.ndarray, sigma: np.ndarray, rng) -> np.ndarray:
    y = x.copy()
    y[:, [F_LAT, F_SAG, F_HIKE, F_PELV]] += rng.normal(0, 0.8 * sigma, size=4)
    return y


def sensor_noise(x: np.ndarray, noise_std: np.ndarray, rng) -> np.ndarray:
    return x + rng.normal(0, 1, size=x.shape) * noise_std


def clip_feats(x: np.ndarray) -> np.ndarray:
    x = x.copy()
    x[:, F_LAT:F_PELV + 1] = np.clip(x[:, F_LAT:F_PELV + 1], -1.5, 1.5)
    x[:, F_COORDS] = np.clip(x[:, F_COORDS], -2, 2)
    x[:, :6] = np.clip(x[:, :6], 0, 1)
    return x


# --------------------------------------------------------------------------- statistics from REAL correct reps
class RealStats:
    def __init__(self, X: np.ndarray, ex: np.ndarray, lv: np.ndarray):
        self.X, self.ex, self.lv = X, ex, lv
        self.sigma_posture: Dict[int, np.ndarray] = {}
        self.noise_std: Dict[int, np.ndarray] = {}
        self.lo: Dict[int, np.ndarray] = {}
        self.hi: Dict[int, np.ndarray] = {}
        for e in range(NUM_EX):
            m = ex == e
            if not m.any():
                continue
            Xe = X[m]
            # between-rep spread of the per-rep mean of trunk features (natural posture variation)
            per_rep_mean = Xe[:, :, [F_LAT, F_SAG, F_HIKE, F_PELV]].mean(1)
            self.sigma_posture[e] = np.maximum(per_rep_mean.std(0), 0.01)
            # within-rep frame-to-frame jitter (second difference residual)
            d2 = np.diff(Xe, n=2, axis=1)
            self.noise_std[e] = np.maximum(d2.std((0, 1)) / np.sqrt(6.0), 0.002)
            self.lo[e], self.hi[e] = Xe.min((0, 1)), Xe.max((0, 1))

    def partners(self, e: int, level: int) -> List[np.ndarray]:
        m = (self.ex == e) & (np.abs(self.lv - level) <= 1)
        return list(self.X[m])


def augment_correct(X, ex, lv, copies: int, seed: int = 0):
    rng = np.random.default_rng(seed)
    st = RealStats(X, ex, lv)
    out_x, out_e, out_l = [], [], []
    for i in range(len(X)):
        e, l = int(ex[i]), int(lv[i])
        partners = st.partners(e, l)
        for _ in range(copies):
            y = X[i]
            if rng.random() < 0.7:
                y = amplitude_mix(y, partners, rng)
            if rng.random() < 0.8:
                y = time_warp(y, rng)
            y = anthropometry(y, rng)
            y = posture_offset(y, st.sigma_posture[e], rng)
            y = sensor_noise(y, st.noise_std[e], rng)
            out_x.append(clip_feats(y))
            out_e.append(e)
            out_l.append(l)
    return np.array(out_x, dtype=np.float32), np.array(out_e), np.array(out_l), st


# --------------------------------------------------------------------------- synthetic WRONG (stress tests only)
def _bump(p: float = 1.5) -> np.ndarray:
    return np.sin(np.pi * np.linspace(0, 1, SEQ_LEN)) ** p


def synth_wrong(Xc: np.ndarray, ex: np.ndarray, err: str, rng) -> np.ndarray:
    out = []
    env = _bump()
    for x, e in zip(Xc, ex):
        y = x.copy()
        if err == "trunk_lean":
            lateral_dom = e in (1, 5)  # UE-02, LE-03 lean sideways, others fold/lean sagittally
            amp = rng.uniform(12, 30) / 45.0 * rng.choice([-1, 1] if not lateral_dom else [1])
            y[:, F_LAT if lateral_dom else F_SAG] += amp * env
            if lateral_dom:
                y[:, F_PELV] += rng.uniform(5, 15) / 30.0 * env
        elif err == "joint_comp":
            y[:, F_HIKE] += rng.uniform(0.35, 0.9) * env
            if e in (0, 1):    # shoulder exercises -> bent elbow
                y[:, F_EL] -= rng.uniform(40, 80) / 180.0 * env
            elif e == 2:       # elbow curl -> shoulder swings forward
                y[:, F_SH] += rng.uniform(25, 40) / 180.0 * env
            else:              # leg exercises -> pelvis hitch
                y[:, F_PELV] += rng.uniform(8, 18) / 30.0 * env
        else:  # uncontrolled: fast ballistic motion, no plateau, jerky
            gamma = rng.uniform(0.45, 0.6)
            t = np.linspace(0, 1, SEQ_LEN)
            y = _interp_time(y, t ** gamma)
            y[:, :6] += rng.normal(0, 0.035, size=(SEQ_LEN, 6))
        out.append(clip_feats(y))
    return np.array(out, dtype=np.float32)


# --------------------------------------------------------------------------- fidelity & ablation
def fidelity_report(real: np.ndarray, synth: np.ndarray, ex_r, ex_s) -> dict:
    rep = {"per_exercise": {}}
    for e in range(NUM_EX):
        r, s = real[ex_r == e], synth[ex_s == e]
        if len(r) == 0 or len(s) == 0:
            continue
        lo, hi = r.min((0, 1)), r.max((0, 1))
        span = np.maximum(hi - lo, 1e-3)
        inside = ((s >= lo - 0.1 * span) & (s <= hi + 0.1 * span)).mean()
        mean_gap = np.abs(s.mean((0, 1)) - r.mean((0, 1))) / np.maximum(r.std((0, 1)), 1e-3)
        std_ratio = s.std((0, 1)) / np.maximum(r.std((0, 1)), 1e-3)
        rep["per_exercise"][EX_IDS[e]] = {
            "pct_values_inside_real_range(+10%)": round(float(inside) * 100, 1),
            "mean_shift_in_real_std(avg over feats)": round(float(mean_gap.mean()), 3),
            "std_ratio_synth_over_real(median)": round(float(np.median(std_ratio)), 2),
        }
    return rep


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data_dir", default="ml/data")
    ap.add_argument("--out_dir", default="ml/outputs")
    ap.add_argument("--copies", type=int, default=20)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    samples = load_samples(args.data_dir)
    train_pool = [s for s in samples if s["split"] == "train" and s["label"] == "correct"]
    tr, va = split_train_val(train_pool, args.seed)
    Xtr, etr, ltr = to_arrays(tr)
    Xva, eva, _ = to_arrays(va)
    Xs, es, ls, st = augment_correct(Xtr, etr, ltr, args.copies, args.seed)
    print(f"Real train reps: {len(tr)} | held-out val reps: {len(va)} | synthetic train reps: {len(Xs)}")

    rep = fidelity_report(Xva, Xs, eva, es)
    with open(os.path.join(args.out_dir, "augmentation_fidelity.json"), "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=2, ensure_ascii=False)
    np.savez_compressed(
        os.path.join(args.out_dir, "augmented_train.npz"),
        X_real=Xtr, ex_real=etr, lv_real=ltr, X_synth=Xs, ex_synth=es, lv_synth=ls,
        X_val=Xva, ex_val=eva,
    )
    print(json.dumps(rep, indent=2, ensure_ascii=False))
    print(f"Saved {args.out_dir}/augmented_train.npz and augmentation_fidelity.json")


if __name__ == "__main__":
    main()
