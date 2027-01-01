"use client";
import { useState } from "react";
import Link from "next/link";
import { UserPlus, Trash2, ArrowUpRight, ShieldCheck } from "lucide-react";
import { useAccount, Modal, Empty } from "../components/Workspace";
import { useReport } from "../components/Details";
import { registerGuardians, type GuardianInfo } from "../services/api";
export default function Guardians() {
  const { account, preview, refresh } = useAccount(),
    [samples, update] = useState<GuardianInfo[]>(
      ["Meera Iyer", "Dev Patel"].map((guardian_name, i) => ({
        guardian_name,
        guardian_id: "sample-" + i,
        status: "active",
      })),
    );
  const { data, notice } = useReport<{ guardians: GuardianInfo[] }>(
      "/guardians",
      { guardians: samples },
    ),
    list = data?.guardians || [];
  const [id, change] = useState(""),
    [pending, confirm] = useState<GuardianInfo[] | null>(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function save() {
    if (!pending) return;
    wait(true);
    fail("");
    try {
      if (preview) update(pending);
      else {
        await registerGuardians(pending.map((g) => g.guardian_id));
        await refresh();
      }
      confirm(null);
      change("");
    } catch {
      fail("Unable to save. Verify the guardian’s username or account ID.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="split">
      <section className="panel pad">
        <div className="line">
          <h2>Trusted guardians</h2>
          <span className="status">{list.length} / 5</span>
        </div>
        <p>
          Guardians approve wallet recovery requests. Choose people who can
          verify your identity directly.
        </p>
        {notice}
        {data && list.length < 3 && <p>Recovery activates once you have three distinct guardians.</p>}
        {data && !list.length && <Empty>No guardians yet</Empty>}
        {list.map((g) => (
          <div className="item" key={g.guardian_id}>
            <ShieldCheck />
            <span>
              {g.guardian_name || g.guardian_id}
              <small>
                {g.guardian_name && g.guardian_id} · {g.status}
              </small>
            </span>
            {list.length > 1 && (
              <button
                className="icon"
                aria-label={"Remove " + g.guardian_id}
                onClick={() => {
                  fail("");
                  confirm(list.filter((item) => item !== g));
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        <Link className="textlink" href="/recovery">
          Review recovery requests <ArrowUpRight />
        </Link>
      </section>
      <form
        className="panel pad"
        onSubmit={(e) => {
          e.preventDefault();
          const v = id.trim();
          if (
            !v ||
            [
              account.username,
              account.id,
              ...list.flatMap((g) => [g.guardian_name, g.guardian_id]),
            ].some((x) => x?.toLowerCase() === v.toLowerCase())
          )
            return fail("Enter a different account.");
          fail("");
          confirm([...list, { guardian_id: v, status: "active" }]);
        }}
      >
        <h2>Add a guardian</h2>
        <label>
          Username or account ID
          <input
            value={id}
            required
            onChange={(e) => change(e.target.value)}
            placeholder="Enter their PrahariPay details"
          />
        </label>
        {error && !pending && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={!data || list.length >= 5}>
          <UserPlus />
          {list.length >= 5 ? "Guardian limit reached" : "Add guardian"}
        </button>
      </form>
      {pending && (
        <Modal
          title="Confirm guardians"
          close={() => {
            if (!busy) confirm(null);
          }}
        >
          <p>
            This will replace your current list with the following guardians.
          </p>
          {pending.map((g) => (
            <strong key={g.guardian_id}>
              {g.guardian_name || g.guardian_id}
            </strong>
          ))}
          {error && <p role="alert">{error}</p>}
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? "Saving…" : preview ? "Update demo list" : "Save guardians"}
          </button>
        </Modal>
      )}
    </div>
  );
}
