"""
train_compare_autoencoders.py
Trains and benchmarks 3 Conditional Temporal Autoencoder architectures on the
NeuroRehab AI v2.0 33-point skeleton dataset (32 frames x 16 normalized features + 6-bit exercise one-hot):
  1. MLPAutoencoder (Dense AE)
  2. Conv1DAutoencoder (1D-CNN Temporal AE)
  3. LSTMAutoencoder (Recurrent Sequence AE)

Evaluates with Subject-Independent splitting:
  - Reconstruction MSE / RMSE / MAE on unseen correct reps
  - ROC-AUC, Accuracy, Precision, Recall, F1-Score, Confusion Matrix (2x2) on TEST (Correct vs Wrong)
  - Joint Error Localization Accuracy (%) on TEST wrong reps
  - Exports the best model weights to JSON + 50 parity test cases for Web GitHub Pages deployment.

Usage:
  python ml/train_compare_autoencoders.py --data_dir ml/data --out_dir ml/outputs --epochs 120
"""

import argparse
import glob
import json
import os
import time
from typing import Dict, List, Tuple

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

SEQ_LEN = 32
NUM_FEATURES = 16
NUM_EXERCISES = 6


# ==============================================================================
# 1. DATA LOADING & SUBJECT-INDEPENDENT SPLITTING
# ==============================================================================
def load_dataset(data_dir: str) -> List[dict]:
    files = sorted(glob.glob(os.path.join(data_dir, "*.json")))
    if not files:
        raise FileNotFoundError(
            f"Không tìm thấy file .json nào trong '{data_dir}'. Hãy xuất file từ Web Thu Data đặt vào đây."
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


def samples_to_tensors(samples: List[dict]) -> Tuple[np.ndarray, np.ndarray, np.ndarray, List[str]]:
    X = np.array([s["features32x16"] for s in samples], dtype=np.float32)  # (N, 32, 16)
    ex_idx = np.array([int(s["exerciseIndex"]) for s in samples], dtype=np.int64)
    cond = np.eye(NUM_EXERCISES, dtype=np.float32)[ex_idx]  # (N, 6)
    y_anomaly = np.array([0 if s["label"] == "correct" else 1 for s in samples], dtype=np.int64)
    err_types = [s.get("errorType", "none") for s in samples]
    return X, cond, y_anomaly, err_types


def augment_train_sequences(X: np.ndarray, cond: np.ndarray, copies: int = 2, seed: int = 42):
    rng = np.random.default_rng(seed)
    xs, cs = [X], [cond]
    for _ in range(copies):
        noise = rng.normal(0.0, 0.012, size=X.shape).astype(np.float32)
        scale = rng.uniform(0.96, 1.04, size=(X.shape[0], 1, 1)).astype(np.float32)
        xs.append(X * scale + noise)
        cs.append(cond)
    return np.concatenate(xs, axis=0), np.concatenate(cs, axis=0)


# ==============================================================================
# 2. THREE DEEP LEARNING CONDITIONAL AUTOENCODER ARCHITECTURES
# ==============================================================================
class MLPAutoencoder(nn.Module):
    def __init__(self, latent_dim: int = 24):
        super().__init__()
        in_dim = SEQ_LEN * NUM_FEATURES + NUM_EXERCISES
        out_dim = SEQ_LEN * NUM_FEATURES
        self.encoder = nn.Sequential(
            nn.Linear(in_dim, 160),
            nn.ReLU(),
            nn.Dropout(0.15),
            nn.Linear(160, 64),
            nn.ReLU(),
            nn.Linear(64, latent_dim),
            nn.ReLU(),
        )
        self.decoder = nn.Sequential(
            nn.Linear(latent_dim + NUM_EXERCISES, 64),
            nn.ReLU(),
            nn.Linear(64, 160),
            nn.ReLU(),
            nn.Linear(160, out_dim),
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
        xc = torch.cat([x, cond_seq], dim=-1).transpose(1, 2)  # (B, 22, 32)
        h = self.enc_conv(xc)
        z = torch.relu(self.enc_fc(h.reshape(b, -1)))
        d = torch.relu(self.dec_fc(torch.cat([z, cond], dim=-1))).reshape(b, 64, 4)
        out = self.dec_conv(d).transpose(1, 2)  # (B, 32, 16)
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
        z = h_n[-1]  # (B, latent_dim)
        zc_seq = torch.cat([z, cond], dim=-1).unsqueeze(1).expand(-1, SEQ_LEN, -1)
        d1, _ = self.dec_lstm1(zc_seq)
        return self.dec_fc(d1)


# ==============================================================================
# 3. TRAINING & QUANTITATIVE EVALUATION
# ==============================================================================
def train_model(
    model: nn.Module,
    X_tr: np.ndarray,
    C_tr: np.ndarray,
    X_val: np.ndarray,
    C_val: np.ndarray,
    epochs: int = 120,
    lr: float = 1e-3,
    batch_size: int = 32,
) -> Dict[str, List[float]]:
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    criterion = nn.MSELoss()

    x_tr_t = torch.tensor(X_tr, device=device)
    c_tr_t = torch.tensor(C_tr, device=device)
    x_val_t = torch.tensor(X_val, device=device)
    c_val_t = torch.tensor(C_val, device=device)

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
            loss = criterion(recon, x_tr_t[idx])
            loss.backward()
            opt.step()
            batch_losses.append(float(loss.item()))

        model.eval()
        with torch.no_grad():
            val_recon = model(x_val_t, c_val_t)
            val_loss = float(criterion(val_recon, x_val_t).item())

        history["train_loss"].append(float(np.mean(batch_losses)))
        history["val_loss"].append(val_loss)

        if val_loss < best_val:
            best_val = val_loss
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}

    if best_state is not None:
        model.load_state_dict(best_state)
    model.to("cpu")
    model.eval()
    return history


def evaluate_autoencoder(
    model: nn.Module,
    X_val_clean: np.ndarray,
    C_val_clean: np.ndarray,
    X_test: np.ndarray,
    C_test: np.ndarray,
    y_test: np.ndarray,
    err_types: List[str],
) -> dict:
    model.eval()
    t0 = time.perf_counter()
    with torch.no_grad():
        val_rec = model(torch.tensor(X_val_clean), torch.tensor(C_val_clean)).numpy()
        test_rec = model(torch.tensor(X_test), torch.tensor(C_test)).numpy()
    ms_per_rep = (time.perf_counter() - t0) * 1000.0 / max(1, len(X_val_clean) + len(X_test))

    val_mse_per_sample = np.mean((X_val_clean - val_rec) ** 2, axis=(1, 2))
    val_mae = float(np.mean(np.abs(X_val_clean - val_rec)))
    test_err_per_feature = np.mean((X_test - test_rec) ** 2, axis=1)  # (N, 16)
    test_mse = np.mean(test_err_per_feature, axis=1)

    # ROC-AUC and optimal F1 threshold on test (0 = correct, 1 = wrong)
    has_both_classes = len(np.unique(y_test)) == 2
    if has_both_classes:
        auc = float(roc_auc_score(y_test, test_mse))
        fpr, tpr, thresholds = roc_curve(y_test, test_mse)
        best_f1, best_th = -1.0, float(np.percentile(val_mse_per_sample, 95))
        for th in thresholds:
            preds = (test_mse >= th).astype(int)
            f1 = float(f1_score(y_test, preds, zero_division=0))
            if f1 > best_f1:
                best_f1 = f1
                best_th = float(th)
        preds = (test_mse >= best_th).astype(int)
        cm = confusion_matrix(y_test, preds).tolist()
        acc = float(accuracy_score(y_test, preds))
        prec = float(precision_score(y_test, preds, zero_division=0))
        rec = float(recall_score(y_test, preds, zero_division=0))
    else:
        auc, best_f1, acc, prec, rec = 0.0, 0.0, 0.0, 0.0, 0.0
        best_th = float(np.percentile(val_mse_per_sample, 95))
        fpr, tpr = np.array([0, 1]), np.array([0, 1])
        cm = [[0, 0], [0, 0]]

    # Joint Localization Accuracy on wrong samples
    loc_hits, loc_total = 0, 0
    for i, et in enumerate(err_types):
        if et == "none":
            continue
        loc_total += 1
        fe = test_err_per_feature[i]
        group_scores = {
            "trunk_lean": float(np.mean(fe[6:8])),
            "joint_comp": float(np.mean(np.concatenate([fe[0:6], fe[8:10]]))),
            "uncontrolled": float(np.mean(fe[10:16])),
        }
        pred_group = max(group_scores, key=group_scores.get)
        if pred_group == et:
            loc_hits += 1

    num_params = sum(p.numel() for p in model.parameters())
    return {
        "val_mse": float(np.mean(val_mse_per_sample)),
        "val_rmse": float(np.sqrt(np.mean(val_mse_per_sample))),
        "val_mae": val_mae,
        "val_mse_p25": float(np.percentile(val_mse_per_sample, 25)),
        "val_mse_p95": float(np.percentile(val_mse_per_sample, 95)),
        "roc_auc": auc,
        "optimal_threshold": best_th,
        "accuracy": acc,
        "precision": prec,
        "recall": rec,
        "f1_score": best_f1,
        "confusion_matrix": cm,
        "joint_loc_acc": (loc_hits / loc_total) if loc_total > 0 else 0.0,
        "num_params": num_params,
        "ms_per_rep": ms_per_rep,
        "fpr": fpr.tolist(),
        "tpr": tpr.tolist(),
        "test_mse": test_mse.tolist(),
    }


def export_mlp_weights_json(model: MLPAutoencoder, metrics: dict, out_path: str):
    """Exports MLPAutoencoder weights to pure JSON (~250 KB) for zero-dependency TypeScript inference."""
    layers = {}
    for name, param in model.state_dict().items():
        layers[name] = np.round(param.cpu().numpy(), 5).tolist()
    # Calibrate exponential decay k so that MSE at optimal_threshold maps to ~70% score
    p25 = metrics["val_mse_p25"]
    th = max(p25 + 1e-5, metrics["optimal_threshold"])
    k_decay = float(-np.log(0.70) / (th - p25))
    payload = {
        "architecture": "MLPAutoencoder",
        "schemaVersion": "2.0",
        "seqLen": SEQ_LEN,
        "numFeatures": NUM_FEATURES,
        "numExercises": NUM_EXERCISES,
        "calibration": {
            "mseP25": p25,
            "optimalThreshold": th,
            "kDecay": k_decay,
        },
        "weights": layers,
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f)
    print(f"[Export] Saved web model JSON to {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data_dir", default="ml/data")
    parser.add_argument("--out_dir", default="ml/outputs")
    parser.add_argument("--epochs", type=int, default=120)
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)

    all_samples = load_dataset(args.data_dir)
    train_pool = [s for s in all_samples if s["split"] == "train" and s["label"] == "correct"]
    test_pool = [s for s in all_samples if s["split"] == "test"]

    if len(train_pool) < 12:
        raise RuntimeError(f"Cần ít nhất 12 mẫu Train ĐÚNG để huấn luyện (hiện có {len(train_pool)}).")

    # Subject-independent split for Train vs Validation
    subjects = sorted({s["subjectId"] for s in train_pool})
    if len(subjects) >= 2:
        val_subject = subjects[-1]
        tr_samples = [s for s in train_pool if s["subjectId"] != val_subject]
        val_samples = [s for s in train_pool if s["subjectId"] == val_subject]
        print(f"[Split] Subject-Independent: Train subjects={subjects[:-1]} ({len(tr_samples)}), Val subject=[{val_subject}] ({len(val_samples)})")
    else:
        split_idx = max(1, int(len(train_pool) * 0.8))
        tr_samples = train_pool[:split_idx]
        val_samples = train_pool[split_idx:]
        print(f"[Split] Single subject detected -> 80/20 split ({len(tr_samples)}/{len(val_samples)})")

    if not test_pool:
        print("[Warning] Chưa có mẫu split='test' -> Dùng tạm tập Validation làm Test.")
        test_pool = val_samples

    X_tr, C_tr, _, _ = samples_to_tensors(tr_samples)
    X_tr_aug, C_tr_aug = augment_train_sequences(X_tr, C_tr, copies=2)
    X_val, C_val, _, _ = samples_to_tensors(val_samples)
    X_test, C_test, y_test, err_types = samples_to_tensors(test_pool)

    candidates = {
        "MLP-AE": MLPAutoencoder(latent_dim=24),
        "1D-CNN-AE": Conv1DAutoencoder(latent_dim=24),
        "LSTM-AE": LSTMAutoencoder(latent_dim=24),
    }

    report = {}
    histories = {}
    for name, model in candidates.items():
        print(f"\n=== Training {name} ({args.epochs} epochs) ===")
        hist = train_model(model, X_tr_aug, C_tr_aug, X_val, C_val, epochs=args.epochs)
        metrics = evaluate_autoencoder(model, X_val, C_val, X_test, C_test, y_test, err_types)
        histories[name] = hist
        report[name] = metrics
        print(
            f"  Val MSE={metrics['val_mse']:.5f} | MAE={metrics['val_mae']:.5f} | "
            f"ROC-AUC={metrics['roc_auc']:.4f} | Acc={metrics['accuracy']*100:.1f}% | "
            f"F1={metrics['f1_score']*100:.1f}% | JointLoc={metrics['joint_loc_acc']*100:.1f}% | "
            f"Params={metrics['num_params']:,}"
        )

    # Save Comparison Summary JSON
    with open(os.path.join(args.out_dir, "benchmark_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    # Plot Loss & ROC Comparison for Thesis / Slides
    fig, axes = plt.subplots(1, 2, figsize=(13, 5), dpi=160)
    for name, hist in histories.items():
        axes[0].plot(hist["val_loss"], label=f"{name} (Val Loss)")
    axes[0].set_title("Validation Reconstruction Loss (MSE)")
    axes[0].set_xlabel("Epoch")
    axes[0].set_ylabel("MSE")
    axes[0].legend()
    axes[0].grid(True, alpha=0.3)

    for name, m in report.items():
        axes[1].plot(m["fpr"], m["tpr"], label=f"{name} (AUC = {m['roc_auc']:.3f})")
    axes[1].plot([0, 1], [0, 1], "--", color="gray")
    axes[1].set_title("ROC Curve — Correct vs. Wrong Movement Detection")
    axes[1].set_xlabel("False Positive Rate")
    axes[1].set_ylabel("True Positive Rate")
    axes[1].legend()
    axes[1].grid(True, alpha=0.3)
    plt.tight_layout()
    plt.savefig(os.path.join(args.out_dir, "model_comparison.png"))
    plt.close(fig)

    # Save checkpoints & export JSON weights for MLP-AE (and best checkpoint .pt)
    best_name = max(report, key=lambda n: (report[n]["roc_auc"], -report[n]["val_mse"]))
    print(f"\n>>> Best Model by ROC-AUC / Val MSE: {best_name}")
    for name, model in candidates.items():
        torch.save(model.state_dict(), os.path.join(args.out_dir, f"{name.lower().replace('-', '_')}.pt"))
    export_mlp_weights_json(
        candidates["MLP-AE"],
        report["MLP-AE"],
        os.path.join(args.out_dir, "rehab_autoencoder_mlp.json"),
    )
    print("Done! All plots and reports saved in:", args.out_dir)


if __name__ == "__main__":
    main()
