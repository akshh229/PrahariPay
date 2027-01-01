"use client";
import { useState } from "react";
import { RefreshCw, ChevronRight, Radio } from "lucide-react";
import { Metrics, useReport } from "../components/Details";
import {
  useAccount,
  Empty,
  Modal,
  date,
  time,
  money,
  read,
} from "../components/Workspace";
import {
  submitGossip,
  type GossipStats,
  type Transaction,
} from "../services/api";
type RecordInfo = {
  gossip_copies: number;
  sources: string[];
  first_seen: string;
};
export default function Network() {
  const { account, preview, rows, refresh, last } = useAccount(),
    [tx, select] = useState<Transaction | null>(null),
    [info, set] = useState<RecordInfo | null>(null),
    [note, msg] = useState(""),
    [busy, wait] = useState(false),
    [filter, choose] = useState("Recent");
  const { data, notice } = useReport<GossipStats>("/gossip/stats", {
    total_messages: 1294,
    unique_transactions: 827,
    avg_hops: 2.7,
  });
  const list = rows
    .filter((t) =>
      filter === "Pending" ? !t.synced : filter === "Synced" ? t.synced : true,
    )
    .slice(0, 15);
  async function inspect(t: Transaction) {
    select(t);
    set(null);
    msg("");
    wait(true);
    try {
      set(
        preview
          ? {
              gossip_copies: 2,
              sources: ["Peer 01", "Peer 04"],
              first_seen: t.timestamp,
            }
          : await read<RecordInfo>(
              "/gossip/reconstruct/" + encodeURIComponent(t.transaction_id),
            ),
      );
    } catch {
      msg("Couldn’t retrieve a peer copy for this payment.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {notice}
      {data && (
        <Metrics
          items={{
            "Peer messages": data.total_messages,
            "Unique transactions": data.unique_transactions,
            "Average hops": data.avg_hops?.toFixed(1) ?? "—",
          }}
        />
      )}
      <section className="panel pad">
        <div className="line">
          <div>
            <h2>Sync activity</h2>
            <small>Last checked {time(new Date(last).toISOString())}</small>
          </div>
          <div className="group">
            <select
              value={filter}
              aria-label="Sync status"
              onChange={(e) => choose(e.target.value)}
            >
              <option>Recent</option>
              <option>Pending</option>
              <option>Synced</option>
            </select>
            <button className="btn" onClick={refresh}>
              <RefreshCw />
              Refresh
            </button>
          </div>
        </div>
        <p>
          Open one of the last 15 matching payments to check for copies relayed
          by nearby devices.
        </p>
        <div>
          {!list.length && <Empty>No matching activity</Empty>}
          {list.map((t) => (
            <button
              key={t.transaction_id}
              className="item"
              onClick={() => inspect(t)}
            >
              <span>
                {t.transaction_id}
                <small>
                  {date(t.timestamp)} · {money(t.amount)}
                </small>
              </span>
              <span className={"status " + (t.synced ? "" : "pending")}>
                {t.synced ? "Synced" : "Pending"}
                <ChevronRight />
              </span>
            </button>
          ))}
        </div>
      </section>
      {tx && (
        <Modal
          title="Peer activity"
          close={() => {
            if (!busy) select(null);
          }}
        >
          <strong>{tx.transaction_id}</strong>
          {info && (
            <dl>
              <div>
                <dt>Copies</dt>
                <dd>{info.gossip_copies}</dd>
              </div>
              <div>
                <dt>First seen</dt>
                <dd>
                  {date(info.first_seen)} · {time(info.first_seen)}
                </dd>
              </div>
              <div>
                <dt>Peers</dt>
                <dd>{info.sources.join(", ")}</dd>
              </div>
            </dl>
          )}
          <p role="status">{busy ? "Checking network…" : note}</p>
          <p>
            Broadcasting shares this payment reference and your account ID with
            the peer network.
          </p>
          <button
            className="btn"
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                if (!preview)
                  await submitGossip({
                    message_id: crypto.randomUUID(),
                    transaction_id: tx.transaction_id,
                    source_peer_id: account.id,
                    payload: JSON.stringify({
                      source: "dashboard",
                      transaction_id: tx.transaction_id,
                    }),
                    hops: 0,
                  });
                msg(
                  preview
                    ? "Demo broadcast simulated."
                    : "Broadcast submitted.",
                );
                refresh();
              } catch {
                msg("Broadcast failed.");
              } finally {
                wait(false);
              }
            }}
          >
            <Radio />
            {preview ? "Simulate broadcast" : "Broadcast reference"}
          </button>
        </Modal>
      )}
    </>
  );
}
