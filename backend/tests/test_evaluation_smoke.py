"""
Smoke tests for the evaluation harness (backend/evaluation/).

Purpose: guarantee the harness runs end-to-end and its metrics are well-formed —
NOT to pin exact numbers (those depend on corpus size/seed). Runs with the normal
suite:  pytest tests/ -v

These tests exercise the harness's own in-memory DB fixture, so they do not use
the shared `db_session`/`client` fixtures and never touch praharipay.db.
"""

import math

import pytest

from evaluation import adversary, harness_common
from evaluation.eval_reconciliation import run_once as recon_run_once, DECISION_THRESHOLD
from evaluation.eval_anomaly import run_once as anomaly_run_once
from evaluation.eval_confidence import _seed_borrower


# ─────────────────────────────────────────────────────────────────────────────
# Metric primitives — deterministic, known inputs
# ─────────────────────────────────────────────────────────────────────────────

def test_confusion_and_prf_known_values():
    y_true = [1, 1, 0, 0]
    y_pred = [1, 0, 0, 0]
    c = harness_common.confusion(y_true, y_pred)
    assert (c["tp"], c["fn"], c["tn"], c["fp"]) == (1, 1, 2, 0)

    m = harness_common.prf(y_true, y_pred)
    assert m["precision"] == pytest.approx(1.0)
    assert m["recall"] == pytest.approx(0.5)
    assert m["f1"] == pytest.approx(2 / 3, rel=1e-3)
    assert m["fpr"] == pytest.approx(0.0)


def test_roc_auc_perfect_and_inverted():
    y_true = [0, 0, 1, 1]
    assert harness_common.roc_auc(y_true, [0.1, 0.2, 0.3, 0.4]) == pytest.approx(1.0)
    assert harness_common.roc_auc(y_true, [0.4, 0.3, 0.2, 0.1]) == pytest.approx(0.0)
    # all-tie scores → 0.5 (no discrimination)
    assert harness_common.roc_auc(y_true, [0.5, 0.5, 0.5, 0.5]) == pytest.approx(0.5)


def test_roc_curve_monotone_endpoints():
    y_true = [0, 0, 1, 1]
    scores = [0.1, 0.2, 0.8, 0.9]
    curve = harness_common.roc_curve(y_true, scores, steps=11)
    assert curve[0]["threshold"] == 0.0 and curve[-1]["threshold"] == 1.0
    # at threshold 0 everything predicted positive → TPR=FPR=1
    assert curve[0]["tpr"] == pytest.approx(1.0)
    assert curve[0]["fpr"] == pytest.approx(1.0)


# ─────────────────────────────────────────────────────────────────────────────
# Corpus generator
# ─────────────────────────────────────────────────────────────────────────────

def test_generate_corpus_has_both_classes():
    with harness_common.fresh_session(seed=1) as db:
        corpus = adversary.generate_corpus(db, n_per_pattern=3, seed=1)
    assert len(corpus) == 3 * len(adversary.PATTERNS)
    labels = {c.is_fraud for c in corpus}
    assert labels == {0, 1}
    patterns = {c.pattern for c in corpus}
    assert {"honest", "double_spend", "combo", "borderline_fp", "stealth"} <= patterns


# ─────────────────────────────────────────────────────────────────────────────
# Reconciliation evaluator — end to end
# ─────────────────────────────────────────────────────────────────────────────

def test_eval_reconciliation_runs_and_is_wellformed():
    res = recon_run_once(n_per_pattern=8, seed=1)
    m = res["metrics"]

    # all rates in [0,1]
    for k in ("precision", "recall", "f1", "accuracy", "fpr"):
        assert 0.0 <= m[k] <= 1.0
    assert 0.0 <= res["auc"] <= 1.0
    assert not math.isnan(res["auc"])
    assert res["curve"] and all(0.0 <= p["tpr"] <= 1.0 for p in res["curve"])

    # the engine cleanly separates fraud from honest ⇒ AUC well above chance
    assert res["auc"] >= 0.7

    pp = res["per_pattern"]
    # strong multi-factor fraud is always caught; pure honest never is
    assert pp["double_spend"] >= 0.9          # score 0.50 ≥ threshold
    assert pp["combo"] >= 0.9                  # score 1.00
    assert pp["honest"] <= 0.05                # score 0.00


def test_eval_reconciliation_threshold_is_valid_boundary():
    # sanity: the decision threshold matches the Valid/Conflict boundary in the engine
    assert DECISION_THRESHOLD == pytest.approx(0.30)


# ─────────────────────────────────────────────────────────────────────────────
# Anomaly evaluator — planted patterns must be recalled
# ─────────────────────────────────────────────────────────────────────────────

def test_eval_anomaly_recalls_planted_patterns():
    res = anomaly_run_once(seed=1)
    # planted 5 collusion pairs, 5 cycles, 5 burst users — detectors should find them
    assert res["collusion_recall"] >= 0.8
    assert res["cycle_recall"] >= 0.8
    assert res["burst_recall"] >= 0.8
    # counts are self-consistent
    assert res["collusion_found"] >= res["collusion_truth"] * 0.8


# ─────────────────────────────────────────────────────────────────────────────
# Confidence evaluator — band ordering / separation
# ─────────────────────────────────────────────────────────────────────────────

def test_eval_confidence_separates_prime_from_distressed():
    from app.services.spend_analyzer import compute_confidence_score

    with harness_common.fresh_session(seed=1) as db:
        _seed_borrower(db, "prime", 6000, 1900, 0.0)
        _seed_borrower(db, "distressed", [400, 0, 1400, 100, 0, 600], 1400, 0.5)
        prime = compute_confidence_score(db, "prime", lookback_months=6)
        distressed = compute_confidence_score(db, "distressed", lookback_months=6)

    assert not prime.is_insufficient_data
    assert 300 <= prime.score <= 900
    assert prime.score > distressed.score
    assert prime.band in ("Excellent", "Good")
    assert distressed.band in ("Poor", "Fair")


def test_eval_confidence_cold_start_guard():
    from datetime import timedelta
    from app.core.time import utcnow
    from app.db.models import TransactionRecord
    from app.services.spend_analyzer import compute_confidence_score

    with harness_common.fresh_session(seed=2) as db:
        now = utcnow()
        for i in range(3):  # < 5 outgoing tx ⇒ insufficient data
            db.add(TransactionRecord(
                transaction_id=f"tf_{i}", sender_id="thin", receiver_id="m",
                amount=200, timestamp=now - timedelta(days=i),
                token_id=f"tft_{i}", signature="s", category="FOOD", synced=True))
        db.commit()
        cs = compute_confidence_score(db, "thin", lookback_months=6)

    assert cs.is_insufficient_data is True
