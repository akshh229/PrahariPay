# PrahariPay Evaluation Harness

Runnable experiments that produce the quantitative results referenced as
**[PROPOSED EVALUATION]** in `docs/PrahariPay_Research_Paper.md` (§10).

> **These scripts are read-only w.r.t. your application.** They `import` from
> `app.*` and drive the *real* engines, but build a throwaway **in-memory
> SQLite** database each run — your `praharipay.db` is never touched. No file
> under `app/`, `mobile/`, or `dashboard/` is modified.

## Prerequisites

```bash
cd backend
pip install -r requirements.txt        # already needed for the app
# (optional, only for figures)  pip install matplotlib
```

## Run

Always run **from the `backend/` directory** so `import app...` resolves:

```bash
cd backend

# 1. Reconciliation risk classifier — precision/recall/F1, ROC-AUC, per-pattern rate
python -m evaluation.eval_reconciliation --n 40 --runs 5

# 2. Graph anomaly detectors — collusion / circular-loop / burst recall + FPR
python -m evaluation.eval_anomaly --runs 5

# 3. Confidence / credit score — band separation, monotonicity, cold-start, stability
python -m evaluation.eval_confidence
```

Each script prints a human-readable report **and** a final `JSON:` line for
scripting and figure generation.

## What each script measures (maps to paper §10)

| Script | Drives (real code) | Paper metric |
|--------|--------------------|--------------|
| `eval_reconciliation.py` | `services.reconciliation.calculate_risk_score` | §10.1 classifier P/R/F1, ROC-AUC, double-spend catch rate |
| `eval_anomaly.py` | `core.ai.detect_{collusion,circular_loops,burst_abuse}` | §10.1 collusion/loop recall, FPR |
| `eval_confidence.py` | `services.spend_analyzer.compute_confidence_score` | §10.3 band accuracy, monotonicity, stability |

Supporting modules:
- `harness_common.py` — in-memory DB fixture + pure-Python metrics (confusion,
  P/R/F1, ROC-AUC via Mann–Whitney U, threshold sweep). No numpy/sklearn needed.
- `adversary.py` — labelled synthetic corpus + planted collusion/cycle/burst graph.

## Turning results into figures

```bash
# capture the ROC curve JSON, then plot it
cd backend
python -m evaluation.eval_reconciliation --n 40 --runs 5 \
    | grep '^JSON:' | sed 's/^JSON: //' > ../docs/figures/recon.json

cd ../docs/figures
python plot_results.py --roc recon.json      # → 10_roc.svg / .png
python plot_results.py --static              # → risk-weight + confidence-band figures
```

## Not covered here (needs hardware / external labels)

- **BLE mesh delivery ratio, hop latency, reconstruction rate** — require ≥3
  physical Android dev-client devices (BLE peripheral is unavailable in Expo Go
  and simulators). The protocol to follow is in `../docs/figures/README.md` and
  paper §10.2/§10.4.
- **Confidence-score vs real default outcomes** — requires a labelled repayment
  dataset you don't yet have (paper §10.3, `[ASSUMPTION]`).

## Smoke test (runs with the normal suite)

`backend/tests/test_evaluation_smoke.py` drives each evaluator end-to-end with
tiny inputs and asserts the output is well-formed (metric ranges, AUC ≥ 0.7,
planted-pattern recall, band separation, cold-start guard). It is picked up by:

```bash
cd backend
pytest tests/test_evaluation_smoke.py -v      # just the harness smoke tests
pytest tests/ -v                              # full suite (93 existing + smoke)
```

It uses the harness's own in-memory DB, so it never touches `praharipay.db`.

## Reproducibility

All randomness is seeded (`--seed`). Re-running with the same seed reproduces
the same corpus and numbers; `--runs N` reports mean ± sd across `N` seeds.
