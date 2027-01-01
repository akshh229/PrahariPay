"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, KeyRound } from "lucide-react";
import {
  useAccount,
  money,
  Modal,
  CopyText,
  LoginLink,
} from "../components/Workspace";
import { generateKeys, clearStoredSession } from "../services/api";
export default function Settings() {
  const { account, preview, refresh } = useAccount(),
    router = useRouter(),
    [open, confirm] = useState(false),
    [secret, key] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [hidden, change] = useState(
    () => localStorage.getItem("hideBalance") === "yes",
  );
  return (
    <div className="split">
      <section className="panel pad">
        <h2>Account details</h2>
        <dl>
          {Object.entries({
            Username: account.username,
            "Account ID": account.id,
            Type: account.is_merchant ? "Merchant" : "Personal",
            Currency: "INR",
            "Offline credit limit": money(account.offline_credit_limit),
            "Trust score": Math.round(account.trust_score * 100) + "%",
          }).map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {value}
                {name === "Account ID" && <CopyText value={value} />}
              </dd>
            </div>
          ))}
        </dl>
        <label className="check">
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => {
              localStorage.setItem(
                "hideBalance",
                e.target.checked ? "yes" : "no",
              );
              change(e.target.checked);
            }}
          />
          Hide my balance by default on this device
        </label>
        {preview ? (
          <LoginLink />
        ) : (
          <button
            className="btn"
            onClick={() => {
              clearStoredSession();
              router.replace("/login");
            }}
          >
            <LogOut />
            Sign out
          </button>
        )}
      </section>
      <section className="panel pad">
        <h2>Wallet keys</h2>
        {account.public_key ? (
          <details>
            <summary>View public key</summary>
            <p>
              {account.public_key}
              <CopyText value={account.public_key} />
            </p>
          </details>
        ) : (
          <p>No public key on file.</p>
        )}
        <p>
          Your private key is shown once after generation. Keep it in a secure
          place.
        </p>
        {preview ? (
          <p>Sign in to manage wallet keys.</p>
        ) : (
          <button
            className="btn"
            onClick={() => {
              fail("");
              confirm(true);
            }}
          >
            <KeyRound />
            {account.public_key ? "Replace keys" : "Generate keys"}
          </button>
        )}
      </section>
      {open && (
        <Modal
          title={secret ? "Save your private key" : "Generate wallet keys?"}
          close={() => {
            if (!busy && !secret) confirm(false);
          }}
        >
          {secret ? (
            <>
              <p>Save this key now. It won’t be shown again.</p>
              <textarea rows={8} readOnly value={secret} />
              <button
                className="btn primary"
                onClick={() => {
                  key("");
                  confirm(false);
                }}
              >
                I’ve saved my key
              </button>
            </>
          ) : (
            <>
              <p>
                This replaces any existing wallet key. Devices using the old key
                may lose signing access.
              </p>
              {error && <p role="alert">{error}</p>}
              <button
                className="btn primary"
                disabled={busy}
                onClick={async () => {
                  wait(true);
                  try {
                    key((await generateKeys()).private_key);
                    refresh();
                  } catch {
                    fail(
                      "Couldn’t confirm key generation. Check your public key before retrying.",
                    );
                  } finally {
                    wait(false);
                  }
                }}
              >
                Confirm generation
              </button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
