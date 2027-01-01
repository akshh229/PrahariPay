"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { API_URL, requestRecovery, fetchRecoveryStatus, storeSession } from "../services/api";
import { CopyText, Modal } from "./Workspace";
export type RequestInfo = {
  recovery_id: string;
  user_id: string;
  status: string;
  approvals: number;
  required_approvals: number;
};
export function RecoveryForm({
  user = "",
  demo = false,
}: {
  user?: string;
  demo?: boolean;
}) {
  const router = useRouter();
  const [claim, setClaim] = useState("");
  const [reference, setReference] = useState("");
  const [finish, showFinish] = useState(false);
  const [id, set] = useState(user),
    [key, edit] = useState(""),
    [info, result] = useState<RequestInfo | null>(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [open, confirm] = useState(false);
  async function send(check = false) {
    wait(true);
    fail("");
    try {
      const res = demo
        ? {
            user_id: id,
            recovery_id: "sample-3942",
            approvals: 0,
            required_approvals: 2,
            status: "pending",
          }
        : check && info
          ? await fetchRecoveryStatus(encodeURIComponent(info.recovery_id))
          : await requestRecovery(id.trim(), key.trim() || undefined);
      if (!res) throw Error();
      result(res);
      setReference(res.recovery_id);
      if (!check && res.claim_code) setClaim(res.claim_code);
      edit("");
    } catch {
      fail(
        "Couldn’t confirm recovery. Check your account ID, guardians and connection.",
      );
    } finally {
      confirm(false);
      wait(false);
    }
  }
  return (
    <section className="panel pad">
      <h2>Recover a wallet</h2>
      <p>Ask your registered guardians to approve access to your wallet.</p>
      {!demo && <button className="textlink" onClick={() => {fail(""); showFinish(true)}}>Complete an approved recovery</button>}
      <label>
        Account ID
        <input
          value={id}
          onChange={(e) => set(e.target.value)}
          placeholder="Your PrahariPay account ID"
        />
      </label>
      <label>
        New public key (optional)
        <textarea
          rows={3}
          value={key}
          onChange={(e) => edit(e.target.value)}
          placeholder="Public key only"
        />
      </label>
      <button
        className="btn primary"
        disabled={busy || !id.trim()}
        onClick={() => confirm(true)}
      >
        {demo ? "Try demo recovery" : "Start recovery"}
      </button>
      {error && !finish && <p role="alert">{error}</p>}
      {info && (
        <div className="stack" role="status">
          <strong>
            {info.status} · {info.approvals} of {info.required_approvals}{" "}
            approvals
          </strong>
          <p>
            {info.recovery_id}
            <CopyText value={info.recovery_id} />
          </p>
          {claim && <div className="warning"><strong>Save your private recovery code</strong><p>Share only the request ID with your guardians. You need the code to set a new password.</p><input readOnly aria-label="Private recovery code" value={claim} /><CopyText value={claim} /></div>}
          <button className="btn" disabled={busy} onClick={() => send(true)}>
            Check status
          </button>
        </div>
      )}
      {finish && <Modal title="Complete recovery" close={() => {if (!busy) showFinish(false)}}>
        <form className="stack" onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          wait(true);
          fail("");
          try {
            const response = await fetch(API_URL + "/complete-recovery", {
              method: "POST", headers: {"Content-Type": "application/json"},
              body: JSON.stringify({
                recovery_id: reference.trim(),
                claim_code: claim.trim(),
                password: data.get("password"),
              }),
            });
            if (!response.ok) throw new Error();
            storeSession(await response.json());
            setClaim("");
            router.replace("/dashboard");
          } catch {
            fail("Check the request ID, recovery code, and guardian approvals.");
          } finally {
            wait(false);
          }
        }}>
          <label>Request ID<input value={reference} onChange={e=>setReference(e.target.value)} required /></label>
          <label>Private recovery code<input value={claim} onChange={e=>setClaim(e.target.value)} type="password" required /></label>
          <label>New password<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={72} required /></label>
          {error && <p role="alert">{error}</p>}
          <button className="btn primary" disabled={busy}>Set password and sign in</button>
        </form>
      </Modal>}
      {open && (
        <Modal
          title="Start wallet recovery?"
          close={() => {
            if (!busy) confirm(false);
          }}
        >
          <p>
            Start a recovery request for {id} and ask your guardians to approve it.
            {key.trim() && "  Completing recovery will replace your existing public key."}
          </p>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => send()}
          >
            {busy
              ? "Requesting…"
              : demo
                ? "Simulate request"
                : "Request approval"}
          </button>
        </Modal>
      )}
    </section>
  );
}
