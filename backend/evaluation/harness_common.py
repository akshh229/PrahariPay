"""
PrahariPay Evaluation Harness — shared utilities.

READ-ONLY w.r.t. application code: this module imports from `app.*` but never
mutates it. It builds a throwaway in-memory SQLite database (identical schema to
production via `Base.metadata.create_all`) so evaluation runs never touch your
real `praharipay.db`.

Run everything from the `backend/` directory so that `import app...` resolves:

    cd backend
    python -m evaluation.eval_reconciliation
    python -m evaluation.eval_anomaly
    python -m evaluation.eval_confidence
"""

from __future__ import annotations

import math
import random
import sys
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base
import app.db.models  # noqa: F401 — register ORM tables on Base.metadata


def _configure_console_streams() -> None:
    """Avoid UnicodeEncodeError for decorative report glyphs on Windows shells."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure:
            reconfigure(errors="replace")


def _stdout_supports(text: str) -> bool:
    encoding = getattr(sys.stdout, "encoding", None) or "utf-8"
    try:
        text.encode(encoding)
    except UnicodeEncodeError:
        return False
    return True


_configure_console_streams()
_UNICODE_BARS = _stdout_supports("█·")


@contextmanager
def fresh_session(seed: int | None = None):
    """Yield a session bound to a fresh in-memory SQLite DB with the full schema.

    Mirrors backend/tests/conftest.py::db_session but in-memory and dependency-free.
    """
    engine = create_engine(
        "sqlite://",  # in-memory
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = Session()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


# ─────────────────────────────────────────────────────────────────────────────
# Metric primitives (pure Python — no sklearn/numpy dependency required)
# ─────────────────────────────────────────────────────────────────────────────


def confusion(y_true: list[int], y_pred: list[int]) -> dict:
    """Binary confusion matrix. 1 = positive (fraud), 0 = negative (honest)."""
    tp = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 1)
    tn = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 0)
    fp = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 1)
    fn = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 0)
    return {"tp": tp, "tn": tn, "fp": fp, "fn": fn}


def prf(y_true: list[int], y_pred: list[int]) -> dict:
    """Precision, recall, F1, accuracy, FPR from binary labels."""
    c = confusion(y_true, y_pred)
    tp, tn, fp, fn = c["tp"], c["tn"], c["fp"], c["fn"]
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    accuracy = (tp + tn) / max(1, len(y_true))
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    return {
        **c,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "accuracy": accuracy,
        "fpr": fpr,
    }


def roc_auc(y_true: list[int], scores: list[float]) -> float:
    """ROC-AUC via the Mann–Whitney U rank statistic (handles ties)."""
    pos = [s for t, s in zip(y_true, scores) if t == 1]
    neg = [s for t, s in zip(y_true, scores) if t == 0]
    if not pos or not neg:
        return float("nan")

    # Rank all scores (average ranks for ties)
    paired = sorted(zip(scores, range(len(scores))), key=lambda x: x[0])
    ranks = [0.0] * len(scores)
    i = 0
    while i < len(paired):
        j = i
        while j + 1 < len(paired) and paired[j + 1][0] == paired[i][0]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0  # 1-based average rank
        for k in range(i, j + 1):
            ranks[paired[k][1]] = avg_rank
        i = j + 1

    sum_ranks_pos = sum(r for t, r in zip(y_true, ranks) if t == 1)
    n_pos, n_neg = len(pos), len(neg)
    u_pos = sum_ranks_pos - n_pos * (n_pos + 1) / 2.0
    return u_pos / (n_pos * n_neg)


def roc_curve(y_true: list[int], scores: list[float], steps: int = 21) -> list[dict]:
    """Sweep decision thresholds across [0,1] and report TPR/FPR at each."""
    out = []
    for k in range(steps):
        thr = k / (steps - 1)
        y_pred = [1 if s >= thr else 0 for s in scores]
        m = prf(y_true, y_pred)
        out.append({"threshold": round(thr, 3), "tpr": m["recall"], "fpr": m["fpr"]})
    return out


def mean_sd(xs: list[float]) -> tuple[float, float]:
    if not xs:
        return 0.0, 0.0
    mu = sum(xs) / len(xs)
    var = sum((x - mu) ** 2 for x in xs) / len(xs)
    return mu, math.sqrt(var)


def bar(value: float, width: int = 40, vmax: float = 1.0) -> str:
    """Tiny ASCII bar for terminal reports."""
    filled = int(round((value / vmax) * width)) if vmax else 0
    filled = max(0, min(width, filled))
    if _UNICODE_BARS:
        return "█" * filled + "·" * (width - filled)
    return "#" * filled + "." * (width - filled)


def print_confusion(c: dict) -> None:
    print("                 pred=honest   pred=fraud")
    print(f"  true=honest        {c['tn']:>6}       {c['fp']:>6}")
    print(f"  true=fraud         {c['fn']:>6}       {c['tp']:>6}")


def seeded_rng(seed: int) -> random.Random:
    return random.Random(seed)
