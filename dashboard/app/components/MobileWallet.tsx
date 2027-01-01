"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Home,
  ScanLine,
  QrCode,
  BookOpen,
  RefreshCw,
  ChartNoAxesColumn,
  Settings,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  Clock3,
  CheckCircle2,
} from "lucide-react";

import type { Transaction } from "../services/api";
import { date, time, flagged, Modal } from "./Workspace";
import { ScanRequest } from "./ScanRequest";

function ScanButton() {
  const [open, show] = useState(false);
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        <ScanLine />
        Scan
      </button>
      {open && (
        <Modal title="Scan a payment QR" close={() => show(false)}>
          <ScanRequest />
        </Modal>
      )}
    </>
  );
}
const tabs = [
  ["/transactions", "Ledger", BookOpen],
  ["/network", "Sync", RefreshCw],
  ["/spend-analyzer", "Insights", ChartNoAxesColumn],
  ["/settings", "Settings", Settings],
] as const;
export function AppTabs({ path }: { path: string }) {
  return (
    <div className="app-tabs" role="navigation" aria-label="Wallet tabs">
      <Link
        href="/dashboard"
        aria-current={path === "/dashboard" ? "page" : undefined}
      >
        <Home />
        Home
      </Link>
      <ScanButton />
      {tabs.map(([href, name, Icon]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
        >
          <Icon />
          {name}
        </Link>
      ))}
    </div>
  );
}

export function WalletCounts({ rows }: { rows: Transaction[] }) {
  const pending = rows.filter((t) => !t.synced).length;
  return (
    <div className="app-counts">
      <Link href="/network">
        <Clock3 />
        {pending} pending sync
      </Link>
      <Link href="/transactions">
        {rows.length} transactions <ChevronRight />
      </Link>
    </div>
  );
}

export function QuickActions() {
  return (
    <div className="wallet-actions">
      <ScanButton />
      <Link href="/generate-qr">
        <QrCode />
        Receive
      </Link>
      <Link href="/transactions">
        <BookOpen />
        Ledger
      </Link>
      <Link href="/network">
        <RefreshCw />
        Sync
      </Link>
    </div>
  );
}

export function RiskNote({ rows }: { rows: Transaction[] }) {
  const latest = rows.find((t) => t.classification);
  const review = latest && flagged(latest);
  if (!latest) return null;
  return (
    <Link
      href={review ? "/transactions?focus=risk" : "/transactions"}
      className="panel risk-note"
    >
      <span className={review ? "attention" : ""}>
        {review ? <ShieldAlert /> : <ShieldCheck />}
      </span>
      <div>
        <strong>
          Latest risk signal · {latest.classification?.replaceAll("_", " ")}
        </strong>
        <small>
          {date(latest.timestamp)} · {time(latest.timestamp)}
        </small>
      </div>
      <ChevronRight />
    </Link>
  );
}
export function LedgerSummary({ rows }: { rows: Transaction[] }) {
  return (
    <section className="panel ledger-totals">
      <div>
        <small>Payments received</small>
        <strong>{rows.length}</strong>
      </div>
      <div>
        <small>Pending sync</small>
        <strong>{rows.filter((t) => !t.synced).length}</strong>
      </div>
    </section>
  );
}
export function MobileSync({
  rows,
  busy,
  sync,
  message,
}: {
  rows: Transaction[];
  busy: boolean;
  sync: () => void;
  message: string;
}) {
  const pending = rows.filter((t) => !t.synced).length;
  return (
    <section className="panel pad app-sync">
      {pending ? <Clock3 /> : <CheckCircle2 />}
      <strong>{pending}</strong>
      <p>Pending sync</p>
      <button
        className="btn primary"
        disabled={busy}
        aria-busy={busy}
        onClick={sync}
      >
        <RefreshCw />
        {busy ? "Updating…" : "Sync now"}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
