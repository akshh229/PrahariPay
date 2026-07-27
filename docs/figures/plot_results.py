"""
PrahariPay — Figure plotter for evaluation results.

Turns the JSON emitted by the evaluation harness into publication figures
(matplotlib). This is the ONLY file here that needs matplotlib; the Mermaid/
Graphviz sources render without Python.

Two ways to use it:

1) Pipe a harness JSON line in:
     cd backend
     python -m evaluation.eval_reconciliation --n 40 --runs 5 | \
         tail -1 | sed 's/^JSON: //' > ../docs/figures/recon.json
     cd ../docs/figures
     python plot_results.py --roc recon.json

2) Or just run with the built-in DEMO data to preview the figure style:
     python plot_results.py --demo

Outputs SVG + PNG next to this script.
"""

from __future__ import annotations

import argparse
import json
import os

try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
except ImportError:
    raise SystemExit("Install matplotlib:  pip install matplotlib")

HERE = os.path.dirname(os.path.abspath(__file__))

# Brand palette (matches the warm/blue theme used across the figures)
BLUE, GREEN, ORANGE, RED = "#3b82f6", "#22a06b", "#d9822b", "#e5484d"

DEMO_ROC = {
    "roc_auc": 0.94,
    "curve": [
        {"threshold": t / 20, "tpr": tpr, "fpr": fpr}
        for t, (tpr, fpr) in enumerate([
            (1.00, 1.00), (1.00, 0.62), (1.00, 0.40), (0.98, 0.22), (0.97, 0.14),
            (0.95, 0.08), (0.93, 0.05), (0.90, 0.03), (0.86, 0.02), (0.82, 0.01),
            (0.78, 0.01), (0.71, 0.00), (0.64, 0.00), (0.55, 0.00), (0.47, 0.00),
            (0.38, 0.00), (0.30, 0.00), (0.20, 0.00), (0.12, 0.00), (0.05, 0.00),
            (0.00, 0.00),
        ])
    ],
}

# Risk factors (weights from core/config.py / reconciliation.py) — static figure
RISK_FACTORS = [
    ("Duplicate token", 0.50),
    ("Invalid signature", 0.30),
    ("Burst", 0.25),
    ("High amount", 0.20),
    ("Velocity", 0.20),
    ("Circular (2-cycle)", 0.20),
    ("No propagation", 0.10),
]


def plot_roc(data: dict, out: str):
    curve = sorted(data["curve"], key=lambda p: p["fpr"])
    fpr = [p["fpr"] for p in curve]
    tpr = [p["tpr"] for p in curve]
    auc = data.get("roc_auc", float("nan"))

    fig, ax = plt.subplots(figsize=(5.2, 5))
    ax.plot(fpr, tpr, color=BLUE, lw=2.4, marker="o", ms=3,
            label=f"Reconciliation engine (AUC = {auc:.3f})")
    ax.plot([0, 1], [0, 1], color="#999", ls="--", lw=1, label="Random")
    ax.set_xlabel("False Positive Rate")
    ax.set_ylabel("True Positive Rate (Recall)")
    ax.set_title("PrahariPay — Fraud Classifier ROC")
    ax.set_xlim(-0.02, 1.02); ax.set_ylim(-0.02, 1.02)
    ax.legend(loc="lower right", fontsize=9)
    ax.grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(os.path.join(HERE, out + ".svg"))
    fig.savefig(os.path.join(HERE, out + ".png"), dpi=160)
    print(f"wrote {out}.svg / .png")


def plot_factor_weights(out: str = "08_risk_weights"):
    labels = [f for f, _ in RISK_FACTORS][::-1]
    weights = [w for _, w in RISK_FACTORS][::-1]
    colors = [RED if w >= 0.3 else ORANGE if w >= 0.2 else GREEN for w in weights]

    fig, ax = plt.subplots(figsize=(6, 3.6))
    ax.barh(labels, weights, color=colors)
    for i, w in enumerate(weights):
        ax.text(w + 0.008, i, f"+{w:.2f}", va="center", fontsize=9)
    ax.set_xlabel("Additive risk weight  wᵢ")
    ax.set_title("PrahariPay — Reconciliation risk factors")
    ax.axvline(0.30, color="#999", ls=":", lw=1)
    ax.text(0.305, -0.4, "Valid/Conflict boundary", fontsize=7, color="#666")
    ax.set_xlim(0, 0.58)
    fig.tight_layout()
    fig.savefig(os.path.join(HERE, out + ".svg"))
    fig.savefig(os.path.join(HERE, out + ".png"), dpi=160)
    print(f"wrote {out}.svg / .png")


def plot_confidence_bands(out: str = "09_confidence_bands"):
    bands = [("Poor", 300, 620, RED, 0.7), ("Fair", 620, 700, ORANGE, 1.2),
             ("Good", 700, 780, "#8bc34a", 2.0), ("Excellent", 780, 900, GREEN, 2.5)]
    fig, ax = plt.subplots(figsize=(7, 1.9))
    for name, lo, hi, color, mult in bands:
        ax.barh(0, hi - lo, left=lo, color=color, edgecolor="white")
        ax.text((lo + hi) / 2, 0, f"{name}\n{mult}×", ha="center", va="center",
                fontsize=8, color="white", fontweight="bold")
    ax.set_xlim(300, 900); ax.set_yticks([])
    ax.set_xlabel("Confidence score  s ∈ [300, 900]   (label = recommended limit × avg income)")
    ax.set_title("PrahariPay — Credit confidence bands")
    fig.tight_layout()
    fig.savefig(os.path.join(HERE, out + ".svg"))
    fig.savefig(os.path.join(HERE, out + ".png"), dpi=160)
    print(f"wrote {out}.svg / .png")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--roc", help="path to harness JSON with a 'curve' field")
    ap.add_argument("--demo", action="store_true", help="use built-in demo ROC data")
    ap.add_argument("--static", action="store_true",
                    help="also emit the static weight/band figures")
    args = ap.parse_args()

    if args.demo:
        plot_roc(DEMO_ROC, "10_roc_demo")
    elif args.roc:
        with open(args.roc) as f:
            plot_roc(json.load(f), "10_roc")

    if args.static or (not args.roc and not args.demo):
        plot_factor_weights()
        plot_confidence_bands()


if __name__ == "__main__":
    main()
