"""
PrahariPay Evaluation — Graph anomaly detectors.

Drives the REAL detectors (`app.core.ai`) over a graph with PLANTED collusion
pairs, circular cycles, and burst users amid random noise, then reports recall
and false-positive rate for each detector.

Produces the collusion/loop recall metrics in §10.1.

Usage:
    cd backend
    python -m evaluation.eval_anomaly [--seed 99] [--runs 5]
"""

from __future__ import annotations

import argparse

from app.core.ai import (
    detect_collusion_patterns,
    detect_circular_loops,
    detect_burst_abuse,
)

from evaluation.adversary import build_graph_for_anomaly
from evaluation.harness_common import fresh_session, mean_sd, bar


def _recall_fpr(found: set, truth: set, universe_negatives: int) -> tuple[float, float]:
    tp = len(found & truth)
    fn = len(truth - found)
    fp = len(found - truth)
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    # FPR approximated against a nominal negative universe (planted noise groups)
    fpr = fp / (fp + universe_negatives) if (fp + universe_negatives) else 0.0
    return recall, fpr


def run_once(seed: int) -> dict:
    with fresh_session(seed) as db:
        truth = build_graph_for_anomaly(
            db, seed=seed, n_collusion=5, n_cycles=5, n_burst=5, n_noise=60
        )

        # ── collusion ──
        col = detect_collusion_patterns(db, window_hours=24)
        col_found = {frozenset(a["users"]) for a in col}
        col_recall, col_fpr = _recall_fpr(col_found, truth["collusion"], 40)

        # ── circular loops ── (report by node-set to match planted cycles)
        loops = detect_circular_loops(db, window_hours=24)
        loop_found = set()
        for a in loops:
            nodes = frozenset(a["path"][:-1])  # drop the repeated closing node
            loop_found.add(nodes)
        # a planted 3-cycle is detected if its node-set is among found node-sets
        cyc_hits = sum(1 for c in truth["cycles"] if c in loop_found)
        cyc_recall = cyc_hits / len(truth["cycles"]) if truth["cycles"] else 0.0

        # ── burst abuse ──
        burst = detect_burst_abuse(db, window_hours=24)
        burst_found = {a["user_id"] for a in burst}
        burst_recall, burst_fpr = _recall_fpr(burst_found, truth["burst"], 40)

        return {
            "collusion_recall": col_recall, "collusion_fpr": col_fpr,
            "collusion_found": len(col_found), "collusion_truth": len(truth["collusion"]),
            "cycle_recall": cyc_recall,
            "cycle_found": len(loop_found), "cycle_truth": len(truth["cycles"]),
            "burst_recall": burst_recall, "burst_fpr": burst_fpr,
            "burst_found": len(burst_found), "burst_truth": len(truth["burst"]),
        }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=99)
    ap.add_argument("--runs", type=int, default=5)
    args = ap.parse_args()

    print("=" * 74)
    print(" PrahariPay — Graph Anomaly Detector Evaluation")
    print(f" planted: 5 collusion pairs · 5 cycles · 5 burst users + noise · runs={args.runs}")
    print("=" * 74)

    runs = [run_once(args.seed + k) for k in range(args.runs)]
    last = runs[-1]

    def agg(key):
        return mean_sd([r[key] for r in runs])

    print("\nDetector recall (mean ± sd over runs):")
    for label, key in [("collusion", "collusion_recall"),
                       ("circular loops", "cycle_recall"),
                       ("burst abuse", "burst_recall")]:
        mu, sd = agg(key)
        print(f"  {label:<16} {mu:5.2f} ± {sd:4.2f}  {bar(mu)}")

    print("\nFalse-positive rate (mean ± sd):")
    for label, key in [("collusion", "collusion_fpr"), ("burst", "burst_fpr")]:
        mu, sd = agg(key)
        print(f"  {label:<16} {mu:5.2f} ± {sd:4.2f}  {bar(mu)}")

    print("\nFinal-run counts (found / planted):")
    print(f"  collusion : {last['collusion_found']} / {last['collusion_truth']}")
    print(f"  cycles    : {last['cycle_found']} / {last['cycle_truth']}")
    print(f"  burst     : {last['burst_found']} / {last['burst_truth']}")

    import json
    print("\nJSON:", json.dumps({k: agg(k)[0] for k in
          ("collusion_recall", "cycle_recall", "burst_recall",
           "collusion_fpr", "burst_fpr")}))


if __name__ == "__main__":
    main()
