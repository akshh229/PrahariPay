"use client";
import { useState } from "react";
import { money, useAccount } from "../components/Workspace";
import { useReport, Breakdown } from "../components/Details";
import { Chart } from "../components/Chart";
import { ScoreCard } from "../components/Score";
import type {
  LedgerResponse,
  SpendSummary,
  SpendAlert,
  AIInsightsResponse,
} from "../services/api";
export default function Spend() {
  const { account, rows, preview, last } = useAccount(),
    user = encodeURIComponent(account.id),
    [period, set] = useState("monthly"),
    days = period === "daily" ? 1 : period === "weekly" ? 7 : 30;
  const outgoing = preview
    ? rows.map((t) => ({
        ...t,
        sender_id: account.id,
        amount: Math.round(t.amount * 0.14),
      }))
    : [];
  const current = new Date(last);
  current.setHours(0, 0, 0, 0);
  current.setDate(current.getDate() + 1 - days);
  const previous = new Date(current);
  previous.setDate(previous.getDate() - days);
  let total = 0,
    before = 0;
  for (const payment of outgoing) {
    const stamp = new Date(payment.timestamp);
    if (stamp >= current) total += payment.amount;
    else if (stamp >= previous) before += payment.amount;
  }
  const summary = useReport<SpendSummary>(
    "/spend/summary/" + user + "?period=" + period,
    {
      period,
      currency: "INR",
      total_amount: total,
      trend_pct: before ? (total / before - 1) * 100 : 0,
      trend_direction:
        total === before ? "flat" : total > before ? "up" : "down",
      breakdown: ["Supplies", "Rent", "Travel", "Utilities"].map(
        (category, i) => {
          const percentage = [46, 25, 18, 11][i];
          return {
            category,
            percentage,
            amount: (total * percentage) / 100,
            budget_limit: [70000, 40000, 30000, 20000][i],
          };
        },
      ),
    },
  );
  const ledger = useReport<LedgerResponse>("/ledger/" + user, {
    user_id: account.id,
    transactions: outgoing,
  });
  const insights = useReport<Pick<AIInsightsResponse, "insights">>(
    "/spend/insights/" + user + "?period=" + period,
    { insights: [] },
  );
  const alerts = useReport<SpendAlert[]>("/spend/alerts/" + user, [
    {
      id: "1",
      type: "Budget",
      severity: "info",
      message: "Supplies account for 46% of your spending this month.",
      created_at: "",
    },
  ]);
  const s = summary.data;
  return (
    <>
      <div className="overview">
        <section className="panel pad">
          <div className="line">
            <h2>Money out</h2>
            <select
              value={period}
              aria-label="Spending period"
              onChange={(e) => set(e.target.value)}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          {summary.notice}
          {s && (
            <>
              <strong className="big">{money(s.total_amount)}</strong>
              <p>
                {s.trend_direction === "flat"
                  ? "Unchanged"
                  : (s.trend_direction === "up" ? "Up" : "Down") +
                    " " +
                    Math.abs(s.trend_pct).toFixed(1) +
                    "%"}{" "}
                from the previous period
              </p>
              <dl>
                {s.breakdown.map((b) => (
                  <div key={b.category}>
                    <dt>{b.category}</dt>
                    <dd>
                      {money(b.amount)}
                      {period === "monthly" && !!b.budget_limit && (
                        <small>Budget {money(b.budget_limit)}</small>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
        <div className="stack">
          {ledger.data ? (
            <Chart
              rows={ledger.data.transactions.filter(
                (t) => t.sender_id === account.id,
              )}
              title="Spending trend"
            />
          ) : (
            ledger.notice
          )}
          {s && (
            <Breakdown
              title="Spending by category"
              items={s.breakdown.map((b) => [
                b.category,
                b.percentage,
                b.percentage + "%",
              ])}
            />
          )}
        </div>
      </div>
      <div className="split">
        <section className="panel pad">
          <h2>Insights & alerts</h2>
          {insights.notice}
          {insights.data?.insights.map((a) => (
            <details key={a.id}>
              <summary>{a.title}</summary>
              <p>{a.message}</p>
            </details>
          ))}
          {alerts.notice}
          {alerts.data?.map((a) => (
            <p key={a.id}>{a.message}</p>
          ))}
          {!alerts.data?.length &&
            !insights.data?.insights.length &&
            alerts.data &&
            insights.data && <p>No recent alerts.</p>}
        </section>
        <ScoreCard />
      </div>
    </>
  );
}
