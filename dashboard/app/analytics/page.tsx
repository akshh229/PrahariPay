"use client";
import {
  useAccount,
  flagged,
  money,
  PaymentList,
  download,
  Empty,
} from "../components/Workspace";
import { Metrics, Breakdown, useReport } from "../components/Details";
import { Chart } from "../components/Chart";
import type { AnomalyReport } from "../services/api";
import { Download } from "lucide-react";
export default function Analytics() {
  const { rows } = useAccount(),
    total = rows.reduce((n, t) => n + t.amount, 0),
    review = rows.filter(flagged),
    pending = rows.filter((t) => !t.synced && !flagged(t));
  const { data, notice } = useReport<{ anomalies: AnomalyReport[] }>(
    "/ai/anomalies?window_hours=24",
    { anomalies: [{ type: "Burst activity", severity: "medium" }] },
  );
  return (
    <>
      <Metrics
        items={{
          "Payments received": rows.length,
          "Average amount": rows.length ? money(total / rows.length) : "—",
          "For review": review.length,
        }}
      />
      <div className="overview">
        <Breakdown
          title="All payments"
          items={["Synced", "Pending", "Review"].map((label, i) => {
            const n = [
              rows.length - review.length - pending.length,
              pending.length,
              review.length,
            ][i];
            return [label, (n * 100) / (rows.length || 1), String(n)];
          })}
        />
        <Chart rows={rows} />
      </div>
      <section className="panel pad">
        <h2>Network alerts · Last 24 hours</h2>
        {notice ||
          (!data?.anomalies.length ? (
            <p>No alerts in the last day.</p>
          ) : (
            data.anomalies.map((a, i) => (
              <div className="line" key={i}>
                <span>{a.type.replaceAll("_", " ")}</span>
                <span className="status review">{a.severity}</span>
              </div>
            ))
          ))}
      </section>
      <section className="history panel">
        <div className="line">
          <h2>Payments for review</h2>
          <button
            className="btn"
            disabled={!review.length}
            onClick={() => download(review)}
          >
            <Download />
            Export CSV
          </button>
        </div>
        {review.length ? (
          <PaymentList rows={review} />
        ) : (
          <Empty>No flagged payments</Empty>
        )}
      </section>
    </>
  );
}
