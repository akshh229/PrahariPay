"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  fetchAnomalies,
  fetchMerchantSummary,
  fetchMerchantTransactions,
  fetchTrustScore,
  syncTransactions,
  type SyncTransactionPayload,
} from "./services/api";
import { getStoreName } from "./services/storeNames";

interface MerchantSummary {
  total_transactions: number;
  total_amount: number;
  flagged_transactions: number;
}

interface RecentTx {
  transaction_id: string;
  sender_id: string;
  amount: number;
  timestamp: string;
  classification?: string;
  risk_score?: number;
}

export default function DashboardHome() {
  const [summary, setSummary] = useState<MerchantSummary | null>(null);
  const [recentTxs, setRecentTxs] = useState<RecentTx[]>([]);
  const [merchantId, setMerchantId] = useState("merchant_001");
  const [trustScore, setTrustScore] = useState(98);
  const [anomalyCount, setAnomalyCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");

  useEffect(() => {
    const storedId = localStorage.getItem("user_id");
    if (storedId) setMerchantId(storedId);
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const [summaryData, transactionsData, trustAdjustment, anomalies] = await Promise.all([
          fetchMerchantSummary(merchantId),
          fetchMerchantTransactions(merchantId),
          fetchTrustScore(merchantId),
          fetchAnomalies(24),
        ]);
        setSummary(summaryData);
        setRecentTxs((transactionsData || []).slice(0, 5));
        setAnomalyCount((anomalies || []).length);
        const computedTrust = Math.max(0, Math.min(100, Math.round(98 + (trustAdjustment ?? 0) * 100)));
        setTrustScore(computedTrust);
      } catch (e) {
        console.error(e);
      }
    };
    load();
    const interval = setInterval(load, 10000);
    return () => clearInterval(interval);
  }, [merchantId]);

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncMessage("");
    try {
      const pendingRaw = localStorage.getItem("pending_transactions");
      const pending = pendingRaw ? (JSON.parse(pendingRaw) as SyncTransactionPayload[]) : [];
      const result = await syncTransactions(pending);
      setSyncMessage(`Synced ${result.results?.length || 0} transaction(s)`);
      localStorage.removeItem("pending_transactions");
    } catch {
      setSyncMessage("Sync failed. Check payload format or backend status.");
    } finally {
      setSyncing(false);
    }
  };

  const riskBadge = (cls?: string) => {
    const map: Record<string, string> = {
      Valid: "risk-valid",
      "Likely Honest Conflict": "risk-honest",
      Suspicious: "risk-suspicious",
      "Likely Fraud": "risk-fraud",
    };
    return map[cls || ""] || "bg-[#f3f1ea] text-[var(--color-text-muted)]";
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">

      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Merchant Hub</h1>
          <p className="text-sm text-[var(--color-text-secondary)] mt-0.5">{merchantId}</p>
        </div>
        <div className="flex items-center gap-2.5">
          {/* Status pills — calm, not shouty */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--color-bg-card)] border border-[var(--color-border-subtle)] text-xs text-[var(--color-text-secondary)]">
            <span className="pp-status-dot bg-[#1a7a47]" />
            AI Guard on
          </div>
          {anomalyCount > 0 && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#fef8ee] border border-[#f0e0c0] text-xs text-[#9a5b00]">
              <span className="pp-status-dot bg-[#9a5b00]" />
              {anomalyCount} alerts
            </div>
          )}
          <button
            onClick={handleSyncNow}
            disabled={syncing}
            className="px-4 py-1.5 rounded-full pp-btn-primary text-xs font-medium disabled:opacity-50"
          >
            {syncing ? "Syncing…" : "Sync now"}
          </button>
        </div>
      </div>

      {syncMessage && (
        <p className="text-xs text-[var(--color-text-muted)] -mt-4">{syncMessage}</p>
      )}

      {/* Stats — editorial layout, not dashboard-card pattern */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[var(--color-border-subtle)] rounded-2xl overflow-hidden border border-[var(--color-border-subtle)]">
        {[
          {
            label: "Total volume",
            value: `₹${summary?.total_amount?.toLocaleString() ?? "0"}`,
            sub: "all time",
          },
          {
            label: "Transactions",
            value: summary?.total_transactions ?? 0,
            sub: "processed",
          },
          {
            label: "Flagged",
            value: summary?.flagged_transactions ?? 0,
            sub: "need review",
            warn: (summary?.flagged_transactions ?? 0) > 0,
          },
          {
            label: "Trust score",
            value: `${trustScore}%`,
            sub: trustScore >= 90 ? "Excellent" : trustScore >= 70 ? "Good" : "Needs attention",
            good: trustScore >= 90,
          },
        ].map((stat) => (
          <div key={stat.label} className="bg-[var(--color-bg-card)] px-5 py-5">
            <p className="pp-label mb-3">{stat.label}</p>
            <p
              className={`text-2xl font-semibold tracking-tight ${
                stat.warn ? "text-[#9a5b00]" : stat.good ? "text-[#1a7a47]" : ""
              }`}
            >
              {stat.value}
            </p>
            <p className="text-xs text-[var(--color-text-muted)] mt-1">{stat.sub}</p>
          </div>
        ))}
      </div>

      {/* Main two-col */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Recent transactions */}
        <div className="lg:col-span-2 pp-card rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <h2 className="text-sm font-medium">Recent transactions</h2>
            <Link
              href="/transactions"
              className="text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text-secondary)] transition"
            >
              See all →
            </Link>
          </div>
          <hr className="pp-divider" />

          {recentTxs.length === 0 ? (
            <p className="px-5 py-8 text-sm text-[var(--color-text-muted)] text-center">
              No transactions yet
            </p>
          ) : (
            <div>
              {recentTxs.map((tx, i) => (
                <div key={tx.transaction_id}>
                  <div className="flex items-center gap-4 px-5 py-3.5 hover:bg-[#faf8f4] transition">
                    {/* Sender avatar — initial, warmer style */}
                    <div className="h-8 w-8 rounded-lg bg-[#f7ede0] flex items-center justify-center text-[11px] font-semibold text-[var(--color-primary)] flex-shrink-0">
                        {getStoreName(tx.sender_id).slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-[var(--color-text-primary)] truncate">
                          {getStoreName(tx.sender_id)}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                        {new Date(tx.timestamp).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <span className="text-sm font-medium">₹{tx.amount.toLocaleString()}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${riskBadge(tx.classification)}`}
                    >
                      {tx.classification ?? "Pending"}
                    </span>
                  </div>
                  {i < recentTxs.length - 1 && <hr className="pp-divider mx-5" />}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right column */}
        <div className="space-y-4">

          {/* Quick actions */}
          <div className="pp-card rounded-2xl overflow-hidden">
            <div className="px-5 py-4">
              <h3 className="text-sm font-medium">Quick actions</h3>
            </div>
            <hr className="pp-divider" />
            <div className="p-2">
              {[
                { href: "/spend-analyzer", icon: "analytics", label: "AI Spend Analyzer", color: "#9a5b00" },
                { href: "/network",        icon: "hub",       label: "Gossip Network",    color: "#1a7a47" },
                { href: "/recovery",       icon: "shield",    label: "Recovery Center",   color: "#9e2f2f" },
                { href: "/guardians",      icon: "group",     label: "Manage Guardians",  color: "#e56a00" },
                { href: "/generate-qr",   icon: "qr_code_2", label: "Receive Payment",   color: "#6f6b62" },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[#f8f4ec] transition group"
                >
                  <span
                    className="material-symbols-outlined text-[20px]"
                    style={{ color: item.color }}
                  >
                    {item.icon}
                  </span>
                  <span className="text-sm text-[var(--color-text-primary)] flex-1">{item.label}</span>
                  <span className="material-symbols-outlined text-[16px] text-[var(--color-text-muted)] opacity-0 group-hover:opacity-100 transition">
                    chevron_right
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Trust score — clean, no gradient */}
          <div className="pp-card rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-medium">Trust score</h3>
              <span className="text-xs text-[var(--color-text-muted)]">
                {trustScore >= 90 ? "Excellent" : trustScore >= 70 ? "Good" : "Fair"}
              </span>
            </div>
            <div className="flex items-end gap-1.5 mb-3">
              <span className="text-3xl font-semibold tracking-tight" style={{ color: trustScore >= 90 ? "#1a7a47" : trustScore >= 70 ? "#9a5b00" : "#9e2f2f" }}>
                {trustScore}
              </span>
              <span className="text-sm text-[var(--color-text-muted)] mb-0.5">/ 100</span>
            </div>
            {/* Flat progress track — no gradient */}
            <div className="w-full h-1.5 bg-[#ece7db] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{
                  width: `${trustScore}%`,
                  background: trustScore >= 90 ? "#1a7a47" : trustScore >= 70 ? "#9a5b00" : "#9e2f2f",
                }}
              />
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
