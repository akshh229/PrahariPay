"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getStoreName } from "../services/storeNames";
import {
  fetchAnomalies,
  fetchLedger,
  fetchProfile,
  fetchMerchantTransactions,
  type AnomalyReport,
  type Transaction,
} from "../services/api";

const FILTERS = ["All", "Valid", "Suspicious", "Likely Fraud"];

function TransactionsPageContent() {
  const searchParams = useSearchParams();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [filterOverride, setFilterOverride] = useState<string | null>(null);
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [merchantId, setMerchantId] = useState(
    () => (typeof window !== "undefined" && localStorage.getItem("user_id")) || "merchant_001"
  );
  const [anomalies, setAnomalies] = useState<AnomalyReport[]>([]);

  useEffect(() => {
    const resolveUser = async () => {
      if (typeof window === "undefined") return;
      const token = localStorage.getItem("access_token");
      const localUserId = localStorage.getItem("user_id");
      if (token) {
        const profile = await fetchProfile();
        if (profile?.id) {
          localStorage.setItem("user_id", profile.id);
          setMerchantId(profile.id);
          return;
        }
      }
      if (localUserId) { setMerchantId(localUserId); return; }
      setMerchantId("merchant_001");
    };
    resolveUser();
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const [merchantTxs, ledger] = await Promise.all([
          fetchMerchantTransactions(merchantId),
          fetchLedger(merchantId),
        ]);
        const merged = [...(merchantTxs || []), ...(ledger?.transactions || [])];
        const unique = Array.from(
          new Map(merged.map((tx) => [tx.transaction_id, tx])).values()
        );
        setTransactions(unique);
      } catch (e) {
        console.error(e);
      }
    };
    load();
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, [merchantId]);

  useEffect(() => {
    const loadAnomalies = async () => {
      const data = await fetchAnomalies(24);
      setAnomalies(data || []);
    };
    loadAnomalies();
  }, []);

  const focus = searchParams.get("focus");
  const focusFilter =
    focus === "anomaly" || focus === "prediction" ? "Suspicious"
    : focus === "positive" ? "Valid"
    : "All";

  const activeFilter = filterOverride || focusFilter;
  const filtered =
    activeFilter === "All"
      ? transactions
      : transactions.filter((tx) => tx.classification === activeFilter);

  const riskColor = (cls?: string) => {
    switch (cls) {
      case "Valid":                 return "risk-valid";
      case "Likely Honest Conflict":return "risk-honest";
      case "Suspicious":            return "risk-suspicious";
      case "Likely Fraud":          return "risk-fraud";
      default:                      return "bg-[#f3f1ea] text-[var(--color-text-muted)]";
    }
  };

  const riskHex = (score: number) => {
    if (score < 0.3) return "#1a7a47";
    if (score < 0.6) return "#9a5b00";
    if (score < 0.8) return "#bc5b00";
    return "#9e2f2f";
  };

  const parseFlags = (flags?: string | string[]): string[] => {
    if (!flags) return [];
    if (Array.isArray(flags)) return flags;
    try { return JSON.parse(flags); } catch { return []; }
  };

  return (
    <div className="flex h-full">

      {/* Main area */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Header */}
        <div className="px-6 py-5 bg-[var(--color-bg-app)]">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-[18px] font-semibold tracking-tight">Transaction monitor</h1>
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                {transactions.length} transactions · {merchantId}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {anomalies.length > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fef8ee] border border-[#f0e0c0] text-xs text-[#9a5b00]">
                  <span className="pp-status-dot bg-[#9a5b00]" />
                  {anomalies.length} anomalies (24h)
                </div>
              )}
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--color-bg-card)] border border-[var(--color-border-subtle)] text-xs text-[var(--color-text-secondary)]">
                <span className="pp-status-dot bg-[#1a7a47]" />
                Live
              </div>
            </div>
          </div>

          {/* Filter tabs */}
          <div className="flex gap-1 mt-4">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setFilterOverride(f)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  activeFilter === f
                    ? "bg-[var(--color-text-primary)] text-[var(--color-bg-card)]"
                    : "text-[var(--color-text-secondary)] hover:bg-[var(--color-border-subtle)] hover:text-[var(--color-text-primary)]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <hr className="pp-divider" />

        {/* Table */}
        <div className="flex-1 overflow-y-auto bg-[var(--color-bg-card)]">
          <table className="w-full">
            <thead className="sticky top-0 bg-[var(--color-bg-card)] border-b border-[var(--color-border-subtle)]">
              <tr>
                {["Tx ID", "Sender", "Amount", "Time", "Risk", "Status"].map((col) => (
                  <th
                    key={col}
                    className="text-left px-5 py-3 pp-label"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => (
                <tr
                  key={tx.transaction_id}
                  onClick={() => setSelected(tx)}
                  className={`cursor-pointer border-b border-[var(--color-border-subtle)] hover:bg-[#faf8f4] transition ${
                    selected?.transaction_id === tx.transaction_id ? "bg-[#faf8f4]" : ""
                  }`}
                >
                  <td className="px-5 py-3.5 font-mono text-xs text-[var(--color-text-muted)]">
                    {tx.transaction_id.slice(0, 8)}…
                  </td>
                  <td className="px-5 py-3.5 text-sm">{getStoreName(tx.sender_id)}</td>
                  <td className="px-5 py-3.5 text-sm font-medium">₹{tx.amount.toLocaleString()}</td>
                  <td className="px-5 py-3.5 text-xs text-[var(--color-text-muted)]">
                    {new Date(tx.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </td>
                  <td className="px-5 py-3.5">
                    <span
                      className="text-xs font-medium"
                      style={{ color: riskHex(tx.risk_score || 0) }}
                    >
                      {((tx.risk_score || 0) * 100).toFixed(0)}%
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${riskColor(tx.classification)}`}>
                      {tx.classification || "Pending"}
                    </span>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-sm text-[var(--color-text-muted)]">
                    No transactions match this filter
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail panel */}
      {selected && (
        <div className="w-80 border-l border-[var(--color-border-subtle)] bg-[var(--color-bg-card)] overflow-y-auto flex-shrink-0 flex flex-col">
          {/* Panel header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--color-border-subtle)]">
            <h3 className="text-sm font-medium">Transaction detail</h3>
            <button
              onClick={() => setSelected(null)}
              className="text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] transition"
            >
              <span className="material-symbols-outlined text-lg">close</span>
            </button>
          </div>

          <div className="p-5 space-y-6 flex-1">

            {/* Risk score — clean number, no gauge */}
            <div className="text-center py-4 bg-[#faf8f4] rounded-xl border border-[var(--color-border-subtle)]">
              <p
                className="text-4xl font-semibold tracking-tight"
                style={{ color: riskHex(selected.risk_score || 0) }}
              >
                {((selected.risk_score || 0) * 100).toFixed(0)}
                <span className="text-xl font-normal ml-0.5">%</span>
              </p>
              <p className="pp-label mt-1">risk score</p>
              <span className={`inline-flex mt-3 px-2.5 py-1 rounded-md text-xs font-medium ${riskColor(selected.classification)}`}>
                {selected.classification ?? "Pending"}
              </span>
            </div>

            {/* Risk flags */}
            {parseFlags(selected.risk_flags).length > 0 && (
              <div>
                <p className="pp-label mb-2">Risk flags</p>
                <div className="space-y-1.5">
                  {parseFlags(selected.risk_flags).map((flag, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[#fef8ee] border border-[#f0e0c0]"
                    >
                      <span className="material-symbols-outlined text-[14px] text-[#9a5b00] mt-0.5">flag</span>
                      <span className="text-xs text-[#9a5b00]">{flag.replace(/_/g, " ")}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {parseFlags(selected.risk_flags).length === 0 && (
              <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-[#edf7f2] border border-[#d0eddd]">
                <span className="material-symbols-outlined text-[14px] text-[#1a7a47] mt-0.5">check_circle</span>
                <span className="text-xs text-[#1a7a47]">No risk flags detected</span>
              </div>
            )}

            {/* Metadata */}
            <div>
              <p className="pp-label mb-3">Details</p>
              <div className="space-y-0 divide-y divide-[var(--color-border-subtle)]">
                {[
                  { label: "TX ID",    value: selected.transaction_id.slice(0, 16) + "…", mono: true },
                  { label: "Sender",   value: getStoreName(selected.sender_id) },
                  { label: "Receiver", value: getStoreName(selected.receiver_id) },
                  { label: "Amount",   value: `₹${selected.amount.toLocaleString()}` },
                  { label: "Time",     value: new Date(selected.timestamp).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) },
                  { label: "Synced",   value: selected.synced ? "Yes" : "Pending",
                    color: selected.synced ? "#1a7a47" : "#9a5b00" },
                ].map((row) => (
                  <div key={row.label} className="flex justify-between items-center py-2.5 gap-4">
                    <span className="pp-label">{row.label}</span>
                    <span
                      className={`text-xs text-right truncate max-w-[130px] ${row.mono ? "font-mono" : ""}`}
                      style={row.color ? { color: row.color } : undefined}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="p-5 border-t border-[var(--color-border-subtle)] flex gap-2">
            <button className="flex-1 py-2 rounded-lg bg-[#edf7f2] text-[#1a7a47] border border-[#d0eddd] text-xs font-medium hover:bg-[#dff2e9] transition">
              Mark safe
            </button>
            <button className="flex-1 py-2 rounded-lg bg-[#fef0f0] text-[#9e2f2f] border border-[#f0cccc] text-xs font-medium hover:bg-[#fce5e5] transition">
              Freeze funds
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="flex h-full bg-[var(--color-bg-card)]" />}>
      <TransactionsPageContent />
    </Suspense>
  );
}
