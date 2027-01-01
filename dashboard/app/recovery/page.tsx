"use client";
import { useState } from "react";
import Link from "next/link";
import { useReport } from "../components/Details";
import { useAccount, Modal, Empty } from "../components/Workspace";
import { RecoveryForm, type RequestInfo } from "../components/RecoveryForm";
import { approveRecovery } from "../services/api";
export default function Recovery() {
  const { account, preview, refresh } = useAccount(),
    [active, select] = useState<RequestInfo | null>(null),
    [busy, wait] = useState(false),
    [message, msg] = useState(""),
    [done, hide] = useState<string[]>([]);
  const { data, notice } = useReport<{ pending: RequestInfo[] }>(
    "/pending-recoveries",
    {
      pending: [
        {
          user_id: "Meera Iyer",
          recovery_id: "sample-8042",
          approvals: 1,
          required_approvals: 2,
          status: "pending",
        },
      ],
    },
  );
  const items = data?.pending.filter((r) => !done.includes(r.recovery_id));
  return (
    <div className="split">
      <RecoveryForm user={account.id} demo={preview} />
      <section className="panel pad">
        <h2>Awaiting your approval</h2>
        {notice}
        {items && !items.length && <Empty>No pending requests</Empty>}
        {items?.map((r) => (
          <div className="item" key={r.recovery_id}>
            <span>
              {r.user_id}
              <small>
                {r.approvals} of {r.required_approvals} approvals
              </small>
            </span>
            <button className="btn" onClick={() => select(r)}>
              Review
            </button>
          </div>
        ))}
        {message && <p role="status">{message}</p>}
        <Link className="textlink" href="/guardians">
          Manage guardians
        </Link>
        {preview && (
          <Link className="textlink" href="/login?recover=1">
            Recover your own account
          </Link>
        )}
      </section>
      {active && (
        <Modal
          title="Approve recovery?"
          close={() => {
            if (!busy) select(null);
          }}
        >
          <p>
            Only approve if you’ve verified this request directly with{" "}
            {active.user_id}. Approval may change their wallet key.
          </p>
          <strong>{active.recovery_id}</strong>
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                if (!preview) await approveRecovery(active.recovery_id);
                hide([...done, active.recovery_id]);
                refresh();
                msg("Approval recorded.");
              } catch {
                msg("Approval failed. Please refresh and try again.");
              } finally {
                select(null);
                wait(false);
              }
            }}
          >
            Confirm approval
          </button>
        </Modal>
      )}
    </div>
  );
}
