"""
PrahariPay Evaluation — Reconciliation risk classifier.

Drives the REAL engine (`app.services.reconciliation.calculate_risk_score`) over a
labelled adversarial corpus and reports:
  - confusion matrix + precision / recall / F1 / accuracy / FPR
  - ROC-AUC and a threshold sweep (feeds Figure: ROC curve)
  - per-pattern detection rate (which adversaries are caught)
  - double-spend catch rate specifically

Produces §10.1 of the paper. Fills the [PROPOSED EVALUATION] tags with numbers.

Usage:
    cd backend
    python -m evaluation.eval_reconciliation [--n 40] [--seed 1234] [--runs 5]
"""

from __future__ import annotations

import argparse

from app.services.reconciliation import calculate_risk_score, classify_risk

from evaluation.adversary import generate_corpus
from evaluation.harness_common import (
    fresh_session, prf, roc_auc, roc_curve, print_confusion, mean_sd, bar,
)

# A transaction is a "detected fraud" if its classification is not Valid,
# i.e. r >= 0.30. This mirrors how the dashboard surfaces non-Valid tx.
DECISION_THRESHOLD = 0.30


def run_once(n_per_pattern: int, seed: int) -> dict:
    with fresh_session(seed) as db:
        corpus = generate_corpus(db, n_per_pattern=n_per_pattern, seed=seed)

        y_true, scores, patterns = [], [], []
        per_pattern_hits: dict[str, list[int]] = {}

        for item in corpus:
            r, flags = calculate_risk_score(item.tx, db)
            y_true.append(item.is_fraud)
            scores.append(r)
            patterns.append(item.pattern)
            caught = 1 if r >= DECISION_THRESHOLD else 0
            per_pattern_hits.setdefault(item.pattern, []).append(caught)

        y_pred = [1 if s >= DECISION_THRESHOLD else 0 for s in scores]
        metrics = prf(y_true, y_pred)
        auc = roc_auc(y_true, scores)
        curve = roc_curve(y_true, scores)

        per_pattern_rate = {
            p: sum(hits) / len(hits) for p, hits in per_pattern_hits.items()
        }
        return {
            "metrics": metrics, "auc": auc, "curve": curve,
            "per_pattern": per_pattern_rate, "n": len(corpus),
        }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=40, help="transactions per pattern")
    ap.add_argument("--seed", type=int, default=1234)
    ap.add_argument("--runs", type=int, default=5, help="repeat for mean±sd")
    args = ap.parse_args()

    print("=" * 74)
    print(" PrahariPay — Reconciliation Classifier Evaluation")
    print(f" decision threshold r >= {DECISION_THRESHOLD} (non-Valid) · runs={args.runs}")
    print("=" * 74)

    runs = [run_once(args.n, args.seed + k) for k in range(args.runs)]
    last = runs[-1]

    # aggregate across runs
    def agg(key):
        return mean_sd([r["metrics"][key] for r in runs])

    print(f"\nCorpus size (per run): {last['n']} labelled transactions\n")
    print("Confusion matrix (final run):")
    print_confusion(last["metrics"])

    print("\nAggregate metrics over runs (mean ± sd):")
    for k in ("precision", "recall", "f1", "accuracy", "fpr"):
        mu, sd = agg(k)
        print(f"  {k:<10} {mu:6.3f} ± {sd:5.3f}   {bar(mu)}")
    auc_mu, auc_sd = mean_sd([r["auc"] for r in runs])
    print(f"  {'roc_auc':<10} {auc_mu:6.3f} ± {auc_sd:5.3f}   {bar(auc_mu)}")

    print("\nPer-pattern detection rate (final run):")
    # positives (expect high), then negatives (expect low = FPR)
    positives = ["double_spend", "ds_high", "ring", "combo", "forged", "stealth"]
    negatives = ["honest", "weak_high", "weak_velocity", "weak_unprop", "borderline_fp"]
    print("  — fraud patterns (expect -> 1.0) —")
    for p in positives:
        if p in last["per_pattern"]:
            rate = last["per_pattern"][p]
            print(f"    {p:<14} {rate:5.2f}  {bar(rate)}")
    print("  — honest patterns (rate here = false-positive rate, expect -> 0.0) —")
    for p in negatives:
        if p in last["per_pattern"]:
            rate = last["per_pattern"][p]
            print(f"    {p:<14} {rate:5.2f}  {bar(rate)}")

    print("\nROC threshold sweep (final run) — for the ROC figure:")
    print("  thr    TPR    FPR")
    for pt in last["curve"]:
        print(f"  {pt['threshold']:<5} {pt['tpr']:5.3f}  {pt['fpr']:5.3f}")

    # emit machine-readable line for scripting / figure generation
    import json
    print("\nJSON:", json.dumps({
        "roc_auc": auc_mu,
        "precision": agg("precision")[0],
        "recall": agg("recall")[0],
        "f1": agg("f1")[0],
        "fpr": agg("fpr")[0],
        "curve": last["curve"],
    }))


if __name__ == "__main__":
    main()
