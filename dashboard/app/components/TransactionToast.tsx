"use client";

/**
 * TransactionToast
 *
 * A glassy notification that slides in from the bottom-right when a new
 * transaction arrives via the SSE stream (useTransactionStream).
 *
 * Features:
 *  - Auto-dismisses after 6 seconds
 *  - Shows risk badge (HIGH / MEDIUM / LOW) with colour coding
 *  - Formats amount in PKR with locale formatting
 *  - Supports queuing: multiple toasts stack upward
 */

import { useEffect, useState } from "react";
import { TransactionEvent } from "../hooks/useTransactionStream";

interface Props {
  event: TransactionEvent | null;
}

interface ToastEntry {
  id: string;
  event: TransactionEvent;
}

function riskColor(classification: string | null): string {
  switch (classification?.toUpperCase()) {
    case "HIGH_RISK":
      return "#f87171"; // red-400
    case "MEDIUM_RISK":
      return "#fb923c"; // orange-400
    case "LOW_RISK":
    default:
      return "#4ade80"; // green-400
  }
}

function formatAmount(amount: number): string {
  return new Intl.NumberFormat("en-PK", {
    style: "currency",
    currency: "PKR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function TransactionToast({ event }: Props) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  // Push a new toast whenever 'event' changes (non-null)
  useEffect(() => {
    if (!event) return;
    const entry: ToastEntry = {
      id: event.transaction_id + "_" + Date.now(),
      event,
    };
    setToasts((prev) => [...prev.slice(-4), entry]); // keep last 5
    const timer = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== entry.id));
    }, 6_000);
    return () => clearTimeout(timer);
  }, [event]);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "1.5rem",
        right: "1.5rem",
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        alignItems: "flex-end",
      }}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="alert"
          style={{
            background: "rgba(15,23,42,0.85)",
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: "1rem",
            padding: "1rem 1.25rem",
            minWidth: "280px",
            maxWidth: "340px",
            boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
            animation: "slideInToast 0.35s cubic-bezier(.22,1,.36,1) both",
            display: "flex",
            flexDirection: "column",
            gap: "0.35rem",
          }}
        >
          {/* Header row */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span
              style={{
                fontSize: "0.75rem",
                fontWeight: 600,
                color: "rgba(255,255,255,0.5)",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
              }}
            >
              New Transaction
            </span>
            {t.event.classification && (
              <span
                style={{
                  fontSize: "0.65rem",
                  fontWeight: 700,
                  color: riskColor(t.event.classification),
                  background: `${riskColor(t.event.classification)}22`,
                  borderRadius: "999px",
                  padding: "0.15rem 0.6rem",
                  letterSpacing: "0.05em",
                }}
              >
                {t.event.classification.replace("_", " ")}
              </span>
            )}
          </div>

          {/* Amount */}
          <div
            style={{
              fontSize: "1.5rem",
              fontWeight: 700,
              color: "#ffffff",
              lineHeight: 1.1,
            }}
          >
            {formatAmount(t.event.amount)}
          </div>

          {/* Meta row */}
          <div
            style={{
              fontSize: "0.75rem",
              color: "rgba(255,255,255,0.45)",
              display: "flex",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <span>TX: {t.event.transaction_id.slice(0, 8)}…</span>
            {t.event.risk_score !== null && (
              <span>Risk: {t.event.risk_score}%</span>
            )}
          </div>
        </div>
      ))}

      {/* Slide-in keyframe */}
      <style>{`
        @keyframes slideInToast {
          from { opacity: 0; transform: translateX(60px) scale(0.95); }
          to   { opacity: 1; transform: translateX(0) scale(1); }
        }
      `}</style>
    </div>
  );
}
