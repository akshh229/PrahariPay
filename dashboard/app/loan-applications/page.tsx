"use client";
import { useState } from "react";
import { Plus, RefreshCw, Download, ChevronRight } from "lucide-react";
import {
  money,
  useAccount,
  Modal,
  date,
  CopyText,
  Empty,
} from "../components/Workspace";
import { useReport } from "../components/Details";
import { ScoreCard } from "../components/Score";
import {
  applyLoanApnaRashi,
  type LoanApplicationListItem as Loan,
  type LoanApplicationListResponse,
} from "../services/api";

const statusLabels = {
  PENDING_BANK: "In review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

function exportLoan(loan: Loan) {
  const a = document.createElement("a");
  a.download = "PrahariPay-application.txt";
  a.href = URL.createObjectURL(
    new Blob(
      [
        Object.entries(loan)
          .map(([key, value]) => key.replaceAll("_", " ") + " · " + value)
          .join("\n"),
      ],
      { type: "text/plain" },
    ),
  );
  a.click();
  URL.revokeObjectURL(a.href);
}
export default function Loans() {
  const { preview, refresh, last } = useAccount(),
    [samples, set] = useState<Loan[]>([
      {
        application_id: "demo-8124",
        partner: "Apna Rashi Bank",
        requested_amount: 50000,
        requested_tenor_months: 6,
        status: "PENDING_BANK",
        created_at: new Date(last - 3 * 86400000).toISOString(),
        confidence_band: "HIGH",
        confidence_score: 82,
      },
    ]);
  const { data, notice } = useReport<LoanApplicationListResponse>(
    "/loans/applications",
    { applications: samples, total: samples.length },
  );
  const [selected, select] = useState<Loan | null>(null),
    [open, show] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  return (
    <>
      <div className="split">
        <ScoreCard loans />
        <section className="panel pad">
          <h2>Working capital</h2>
          <p>
            Apply through Apna Rashi Bank for a term of 3 to 12 months. The bank
            reviews each request.
          </p>
          {preview && <p>Demo applications stay on this page.</p>}
          <button
            className="btn primary"
            onClick={() => {
              fail("");
              show(true);
            }}
          >
            <Plus />
            New application
          </button>
        </section>
      </div>
      <section className="panel pad">
        <div className="line">
          <h2>Applications</h2>
          <button className="btn" onClick={refresh}>
            <RefreshCw />
            Refresh
          </button>
        </div>
        {notice}
        {data && !data.total && <Empty>No applications yet</Empty>}
        {data?.applications.map((l) => (
          <button
            className="item"
            key={l.application_id}
            onClick={() => select(l)}
          >
            <span>
              {money(l.requested_amount)}
              <small>
                {date(l.created_at)} · {l.requested_tenor_months} months
              </small>
            </span>
            <span className="group">
              <span
                className={
                  "status " +
                  (l.status === "APPROVED"
                    ? ""
                    : l.status === "PENDING_BANK"
                      ? "review"
                      : "pending")
                }
              >
                {statusLabels[l.status]}
              </span>
              <ChevronRight />
            </span>
          </button>
        ))}
      </section>
      {open && (
        <Modal
          title="Apply for working capital"
          close={() => {
            if (!busy) show(false);
          }}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                request = {
                  requested_amount: Number(f.get("amount")),
                  requested_tenor_months: Number(f.get("term")),
                  consent: f.has("consent"),
                };
              wait(true);
              fail("");
              try {
                const res = preview
                  ? {
                      application_id: "demo-" + Date.now(),
                      confidence_score: 82,
                      confidence_band: "HIGH" as const,
                      status: "PENDING_BANK" as const,
                    }
                  : await applyLoanApnaRashi(request);
                const loan = {
                  ...res,
                  partner: "Apna Rashi Bank",
                  created_at: new Date().toISOString(),
                  requested_amount: request.requested_amount,
                  requested_tenor_months: request.requested_tenor_months,
                };
                if (preview) set([loan, ...samples]);
                else refresh();
                show(false);
                select(loan);
              } catch {
                fail(
                  "Couldn’t confirm submission. Check your applications before retrying.",
                );
              } finally {
                wait(false);
              }
            }}
          >
            <label>
              Requested amount (₹)
              <input name="amount" required min="1" type="number" />
            </label>
            <label>
              Repayment term
              <select name="term">
                {[3, 6, 9, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} months
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input name="consent" type="checkbox" required />I agree to share
              my application, confidence score, band and assessment period with
              Apna Rashi Bank.
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="btn primary" disabled={busy}>
              {busy
                ? "Submitting…"
                : preview
                  ? "Create demo application"
                  : "Submit application"}
            </button>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal title="Application details" close={() => select(null)}>
          <strong className="big">{money(selected.requested_amount)}</strong>
          <dl>
            <div>
              <dt>Reference</dt>
              <dd>
                {selected.application_id}{" "}
                <CopyText value={selected.application_id} />
              </dd>
            </div>
            <div>
              <dt>Partner</dt>
              <dd>{selected.partner}</dd>
            </div>
            <div>
              <dt>Requested</dt>
              <dd>{date(selected.created_at)}</dd>
            </div>
            <div>
              <dt>Term</dt>
              <dd>{selected.requested_tenor_months} months</dd>
            </div>
            <div>
              <dt>Confidence</dt>
              <dd>
                {selected.confidence_score}/100 · {selected.confidence_band}
              </dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{statusLabels[selected.status]}</dd>
            </div>
          </dl>
          {preview && (
            <label>
              Simulate a decision
              <select
                value={selected.status}
                onChange={(e) => {
                  const updated = {
                    ...selected,
                    status: e.target.value as Loan["status"],
                  };
                  set(
                    samples.map((l) =>
                      l.application_id === selected.application_id
                        ? updated
                        : l,
                    ),
                  );
                  select(updated);
                }}
              >
                <option value="PENDING_BANK">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </label>
          )}
          <button className="btn" onClick={() => exportLoan(selected)}>
            <Download />
            Export summary
          </button>
        </Modal>
      )}
    </>
  );
}
