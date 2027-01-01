"use client";
import {
  useState,
  useEffect,
  useRef,
  createContext,
  useContext,
  useCallback,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  ArrowLeftRight,
  QrCode,
  ChartNoAxesCombined,
  ChartPie,
  Landmark,
  Network,
  ShieldCheck,
  Users,
  Settings,
  Search,
  Bell,
  ChevronDown,
  Menu,
  X,
  LogOut,
  LogIn,
  RefreshCw,
  HelpCircle,
  ArrowUpRight,
  ChevronRight,
  Copy,
  Check,
  Wallet,
  Eye,
  EyeOff,
  CalendarDays,
  Download,
  SlidersHorizontal,
  ArrowUpDown,
} from "lucide-react";
import {
  AUTH_STATE_CHANGE_EVENT,
  clearStoredSession,
  authFetch,
  API_URL,
  syncTransactions,
  type UserProfile,
  type Transaction,
} from "../services/api";
import { examplePayments, previewProfile } from "./demo";
import { Chart } from "./Chart";
import { ViewPicker, useMobileLayout } from "./ViewMode";
import {
  AppTabs,
  WalletCounts,
  QuickActions,
  RiskNote,
  LedgerSummary,
  MobileSync,
} from "./MobileWallet";

const routes = [
  ["/dashboard", "Overview", LayoutGrid],
  ["/transactions", "Transactions", ArrowLeftRight],
  ["/generate-qr", "Receive payment", QrCode],
  ["/analytics", "Analytics", ChartNoAxesCombined],
  ["/spend-analyzer", "Spend insights", ChartPie],
  ["/loan-applications", "Loans", Landmark],
  ["/network", "Network & sync", Network],
  ["/guardians", "Guardians", Users],
  ["/recovery", "Recovery", ShieldCheck],
  ["/settings", "Settings", Settings],
] as const;
export const DEMO_SESSION = "praharipay.demo";

export function entryDestination() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next === "/transactions?focus=risk") return next;
  return routes.find(([path]) => path === next)?.[0] ?? "/dashboard";
}

export function Logo({ href = "/dashboard" }: { href?: string }) {
  return (
    <Link href={href} className="logo">
      <span />
      PrahariPay
    </Link>
  );
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={wide ? "wide" : ""}
      aria-label={title}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="inside">
        <div className="line">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
type Data = {
  account: UserProfile;
  rows: Transaction[];
  preview: boolean;
  refresh: () => void;
  last: number;
  limited?: boolean;
};
const Context = createContext<Data | null>(null);
export function useAccount() {
  return useContext(Context)!;
}
export const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    n,
  );
export const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const time = (iso: string) =>
  new Date(iso)
    .toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
export const flagged = (t: Transaction) =>
  !!t.classification &&
  !["Valid", "normal", "low_risk"].includes(t.classification);
function initials(name: string) {
  return name
    .split(/[ _-]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
export function CopyText({ value }: { value: string }) {
  const [state, set] = useState("");
  return (
    <button
      className="copy"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Copy unavailable");
        }
        setTimeout(() => set(""), 1600);
      }}
      aria-label={"Copy " + value}
    >
      {state === "Copied" ? <Check /> : <Copy />}
      {state}
    </button>
  );
}
export function LoginLink() {
  return (
    <Link className="btn primary" href="/login">
      Sign in to continue <ArrowUpRight />
    </Link>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export async function read<T>(path: string): Promise<T> {
  const res = await authFetch(API_URL + path);
  if (!res.ok)
    throw new Error(
      res.status === 401
        ? "Please sign in again."
        : res.status === 403
          ? "Your account does not have access."
          : "Could not load data (" + res.status + ").",
    );
  return res.json();
}
export default function Workspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  return path === "/" || path === "/login" ? (
    children
  ) : (
    <Dashboard>{children}</Dashboard>
  );
}

function Dashboard({ children }: { children: ReactNode }) {
  const mobile = useMobileLayout();
  const path = usePathname(),
    router = useRouter();
  const [state, set] = useState<Omit<Data, "refresh"> | null>(null),
    [error, fail] = useState(""),
    [popup, show] = useState(""),
    [q, search] = useState(""),
    [busy, wait] = useState(false),
    [syncMsg, msg] = useState("");
  const generation = useRef(0);
  const invalidate = useCallback(() => {
    generation.current += 1;
  }, []);
  const refresh = useCallback(async () => {
    const seq = ++generation.current;
    if (!localStorage.getItem("access_token")) {
      if (sessionStorage.getItem(DEMO_SESSION) !== "yes") {
        set(null);
        const target =
          location.pathname +
          (location.pathname === "/transactions" &&
          new URLSearchParams(location.search).get("focus") === "risk"
            ? "?focus=risk"
            : "");
        router.replace("/login?next=" + encodeURIComponent(target));
        return;
      }
      set({
        account: previewProfile,
        rows: examplePayments(),
        preview: true,
        last: Date.now(),
      });
      fail("");
      return;
    }
    sessionStorage.removeItem(DEMO_SESSION);
    try {
      const account = await read<UserProfile>("/auth/profile");
      const result = await read<{ transactions: Transaction[]; has_more?: boolean }>(
        "/merchant/" + encodeURIComponent(account.id) + "/transactions",
      );
      if (seq === generation.current) {
        set({
          account,
          rows: result.transactions,
          limited: result.has_more,
          preview: false,
          last: Date.now(),
        });
        fail("");
      }
    } catch (e) {
      if (seq === generation.current)
        fail(e instanceof Error ? e.message : "Unable to connect.");
    }
  }, [router]);
  useEffect(() => {
    function reset() {
      invalidate();
      set(null);
      show("");
      fail("");
      if (localStorage.getItem("access_token")) void refresh();
      else router.replace("/login");
    }
    function storage(e: StorageEvent) {
      if (
        !e.key ||
        e.key === "user_id" ||
        (e.key === "access_token" && !e.newValue)
      )
        reset();
    }
    function key(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        search("");
        show("Search");
      }
    }
    const start = setTimeout(refresh, 0);
    const interval = setInterval(() => {
      if (!document.hidden && localStorage.getItem("access_token"))
        void refresh();
    }, 30000);
    window.addEventListener("keydown", key);
    window.addEventListener("storage", storage);
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, reset);
    return () => {
      invalidate();
      clearTimeout(start);
      clearInterval(interval);
      window.removeEventListener("keydown", key);
      window.removeEventListener("storage", storage);
      window.removeEventListener(AUTH_STATE_CHANGE_EVENT, reset);
    };
  }, [router, refresh, invalidate]);
  if (!state) {
    return (
      <div className="entry-loading">
        <Logo href="/" />
        {error ? (
          <div role="alert" className="stack">
            <p>{error}</p>
            <button className="btn primary" onClick={refresh}>
              Retry
            </button>
            <Link className="btn" href="/login">
              Sign in
            </Link>
          </div>
        ) : (
          <p role="status">Opening your workspace…</p>
        )}
      </div>
    );
  }
  const close = () => show("");
  const account = state?.account;
  const navigate = (href: string) => {
    close();
    router.push(href);
  };
  const logout = () => {
    clearStoredSession();
    router.replace("/login");
  };
  const title = routes.find(([href]) => href === path)?.[1] ?? "PrahariPay";
  const alerts = state?.rows.filter((r) => flagged(r) || !r.synced) ?? [];
  const nav = (
    <>
      <Logo />
      <nav>
        {routes.map(([href, name, Icon], i) => (
          <div key={href}>
            {[0, 3, 6].includes(i) && (
              <p>{i === 0 ? "Payments" : i === 3 ? "Business" : "Account"}</p>
            )}
            <Link
              href={href}
              onClick={close}
              aria-current={path === href ? "page" : undefined}
            >
              <Icon />
              {name}
            </Link>
          </div>
        ))}
      </nav>
      <div className="foot">
        <button onClick={() => show("Help")}>
          <HelpCircle />
          Help & support
        </button>
        {state?.preview ? (
          <Link href="/login" onClick={close}>
            <LogIn />
            Sign in
          </Link>
        ) : (
          <button onClick={logout}>
            <LogOut />
            Sign out
          </button>
        )}
      </div>
    </>
  );
  async function sync() {
    wait(true);
    msg("");
    try {
      if (!state?.preview) {
        const raw = localStorage.getItem("pending_transactions");
        if (raw) {
          const pending = JSON.parse(raw);
          if (pending.length) {
            const res = await syncTransactions(pending);
            if (
              res.results?.length !== pending.length ||
              !res.results.every((r: { synced: boolean }) => r.synced)
            )
              throw Error();
            if (localStorage.getItem("pending_transactions") === raw)
              localStorage.removeItem("pending_transactions");
          }
        }
      }
      await refresh();
      msg(state?.preview ? "Demo refreshed" : "Refresh requested");
    } catch {
      msg("Sync failed. Please retry.");
    } finally {
      wait(false);
    }
  }
  const finder = (
    <button
      className="finder"
      aria-label="Search"
      onClick={() => {
        search("");
        show("Search");
      }}
    >
      <Search />
      <span>Search payments</span>
      <kbd>Ctrl K</kbd>
    </button>
  );
  const pageTitle = mobile
    ? ((
        {
          "/transactions": "Ledger",
          "/network": "Network sync",
          "/spend-analyzer": "Insights",
        } as Record<string, string>
      )[path] ?? title)
    : title;
  return (
    <div className="app">
      <aside>{nav}</aside>
      <header>
        <button
          className="icon hamburger"
          onClick={() => show("Navigation")}
          aria-label="Navigation"
        >
          <Menu />
        </button>
        {mobile && <Logo />}
        <div className="page-heading">
          <h1>{pageTitle}</h1>
          {state?.preview && (
            <Link
              className="demo"
              href="/login"
              title="Sample data. Sign in for your account."
            >
              Demo
            </Link>
          )}
          {mobile && finder}
        </div>
        <div className="tools">
          {!mobile && finder}
          <ViewPicker />
          <button
            className="icon bell"
            aria-label="Notifications"
            onClick={() => show("Notifications")}
          >
            <Bell />
            {!!alerts.length && <i />}
          </button>
          <button
            className="profile"
            aria-label="Account menu"
            onClick={() => show("Account")}
          >
            <b className="avatar">{initials(account?.username || "PP")}</b>
            <span>
              {account?.username || "Account"}
              <small>{account?.is_merchant ? "Merchant" : "Personal"}</small>
            </span>
            <ChevronDown />
          </button>
        </div>
      </header>
      <main key={path}>
        {state.limited && <p className="warning">Showing the latest 500 payments. Reports and exports based on this list cover those payments.</p>}
        {error && (
          <div role="alert" className="warning">
            {error} {state && "Showing the last update."}{" "}
            <button onClick={refresh}>Retry</button> ·{" "}
            <Link href="/login">Sign in</Link>
          </div>
        )}
        <Context.Provider key={state.account.id} value={{ ...state, refresh }}>
          {mobile && path === "/transactions" && (
            <LedgerSummary rows={state.rows} />
          )}
          {mobile && path === "/network" && (
            <MobileSync
              rows={state.rows}
              busy={busy}
              sync={sync}
              message={syncMsg}
            />
          )}
          {children}
          {popup && (
            <Modal key={popup} title={popup} close={close}>
              {popup === "Navigation" ? (
                <div className="mobile-nav">
                  <button
                    className="btn"
                    onClick={() => {
                      search("");
                      show("Search");
                    }}
                  >
                    <Search />
                    Search payments
                  </button>
                  {nav}
                </div>
              ) : popup === "Help" ? (
                <div className="stack">
                  <p>
                    Use Receive payment to generate a QR code. Open any
                    transaction to check its reference, risk flags and sync
                    status.
                  </p>
                  <p>
                    Synced means recorded by PrahariPay. Confirm settlement
                    separately before releasing goods.
                  </p>
                  <button className="btn" onClick={() => navigate("/network")}>
                    Check network & sync
                  </button>
                  <button className="btn" onClick={() => navigate("/recovery")}>
                    Account recovery
                  </button>
                </div>
              ) : popup === "Account" ? (
                <div className="stack">
                  <p>
                    {state.preview
                      ? "You’re exploring a demo with sample activity."
                      : state.account.username}
                  </p>
                  <button className="btn" onClick={() => navigate("/settings")}>
                    Account settings
                  </button>
                  {state.preview ? (
                    <LoginLink />
                  ) : (
                    <button className="btn" onClick={logout}>
                      Sign out
                    </button>
                  )}
                </div>
              ) : popup === "Search" ? (
                <div className="stack">
                  <input
                    placeholder="Name, amount or payment ID"
                    type="search"
                    aria-label="Search payments"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                  {routes
                    .filter(([, name]) =>
                      name.toLowerCase().includes(q.trim().toLowerCase()),
                    )
                    .slice(0, 3)
                    .map(([href, name, Icon]) => (
                      <button
                        key={href}
                        className="result"
                        onClick={() => navigate(href)}
                      >
                        <Icon />
                        {name}
                        <ChevronRight />
                      </button>
                    ))}
                  <PaymentList
                    rows={matches(state.rows, q).slice(0, 6)}
                    compact
                  />
                </div>
              ) : (
                <PaymentList rows={alerts.slice(0, 8)} compact />
              )}
            </Modal>
          )}
          {!mobile && path === "/dashboard" && (
            <div className="syncbar">
              <span role="status">
                {syncMsg ||
                  (state.preview
                    ? "Sample activity · Demo account"
                    : "Last updated " +
                      time(new Date(state.last).toISOString()))}
              </span>
              <button aria-busy={busy} disabled={busy} onClick={sync}>
                <RefreshCw />
                {busy ? "Updating…" : "Sync now"}
              </button>
            </div>
          )}
          {mobile && <AppTabs path={path} />}
        </Context.Provider>
      </main>
    </div>
  );
}
export function matches(rows: Transaction[], q: string) {
  return rows.filter((t) =>
    [t.sender_id, t.receiver_id, t.transaction_id, t.amount, t.classification]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
}
function Status({ tx }: { tx: Transaction }) {
  const risk = flagged(tx);
  return (
    <span
      className={"status " + (risk ? "review" : tx.synced ? "" : "pending")}
    >
      <i />
      {risk ? "Review" : tx.synced ? "Synced" : "Pending"}
    </span>
  );
}
export function PaymentList({
  rows,
  compact = false,
}: {
  rows: Transaction[];
  compact?: boolean;
}) {
  const [selected, select] = useState<Transaction | null>(null);
  return (
    <>
      {!rows.length ? (
        <Empty>No matching payments</Empty>
      ) : (
        <div className={"payments " + (compact ? "compact" : "")}>
          <div className="tr labels">
            <span>Customer</span>
            <span>Payment ID</span>
            <span>Date & time</span>
            <span>Status</span>
            <span>Amount</span>
            <span />
          </div>
          {rows.map((t, i) => (
            <div className="tr payment" key={t.transaction_id}>
              <button className="customer" onClick={() => select(t)}>
                <b className={"avatar tone" + (i % 6)}>
                  {initials(t.sender_id)}
                </b>
                <span>
                  {t.sender_id}
                  <small>
                    {date(t.timestamp)} · {time(t.timestamp)}
                  </small>
                </span>
              </button>
              <span className="ref">
                <span>{t.transaction_id}</span>
                <CopyText value={t.transaction_id} />
              </span>
              <span>
                {date(t.timestamp)}
                <small>{time(t.timestamp)}</small>
              </span>
              <span>
                <Status tx={t} />
              </span>
              <strong>{money(t.amount)}</strong>
              <ChevronRight />
            </div>
          ))}
        </div>
      )}
      {selected && (
        <Modal title="Payment details" close={() => select(null)}>
          <div className="stack">
            <h2 className="big">{money(selected.amount)}</h2>
            <Status tx={selected} />
            <dl>
              {Object.entries({
                "Payment ID": selected.transaction_id,
                Sender: selected.sender_id,
                Receiver: selected.receiver_id || selected.merchant_id,
                Recorded:
                  date(selected.timestamp) + " · " + time(selected.timestamp),
                Sync: selected.synced ? "Synced" : "Pending",
                Classification: selected.classification || "Unclassified",
                "Risk score": selected.risk_score ?? "—",
                Flags: selected.risk_flags?.join(", ") || "None",
              }).map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>
                    {value}{" "}
                    {key === "Payment ID" && <CopyText value={String(value)} />}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Modal>
      )}
    </>
  );
}
export function WalletCard() {
  const mobile = useMobileLayout();
  const { account, preview, rows } = useAccount(),
    [hide, toggle] = useState(
      () => localStorage.getItem("hideBalance") === "yes",
    );
  return (
    <section className="wallet">
      <div className="balanceLabel">
        <Wallet />
        Account balance
        <button
          aria-label={hide ? "Show balance" : "Hide balance"}
          onClick={() => toggle(!hide)}
        >
          {hide ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <div className="amount">
        {hide ? "••••••" : money(account.balance).slice(0, -3)}
        {!hide && <span>{money(account.balance).slice(-3)}</span>}
      </div>
      <div className="handle">
        {preview ? "aarav@ppay" : account.id}{" "}
        <CopyText value={preview ? "aarav@ppay" : account.id} />
      </div>
      {mobile ? (
        <>
          <p className="offline-limit">
            Offline credit limit · {money(account.offline_credit_limit)}
          </p>
          <WalletCounts rows={rows} />
        </>
      ) : (
        <div className="walletActions">
          <Link href="/generate-qr">
            <QrCode />
            Receive payment
          </Link>
          <Link href="/transactions">
            <ArrowLeftRight />
            History
          </Link>
        </div>
      )}
    </section>
  );
}
export function download(rows: Transaction[]) {
  const csv = [
    [
      "Payment ID",
      "Sender",
      "Receiver",
      "INR",
      "Timestamp",
      "Classification",
      "Synced",
    ],
    ...rows.map((t) => [
      t.transaction_id,
      t.sender_id,
      t.receiver_id || t.merchant_id,
      t.amount,
      t.timestamp,
      t.classification,
      t.synced,
    ]),
  ]
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            String(v ?? "")
              .replace(/^[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "PrahariPay-payments.csv";
  a.click();
  URL.revokeObjectURL(url);
}
export function History({ full = false }: { full?: boolean }) {
  const { rows } = useAccount();
  const [q, set] = useState(""),
    [filter, choose] = useState("All statuses"),
    [days, period] = useState(0),
    [sort, order] = useState(false),
    [page, go] = useState(0);
  useEffect(() => {
    if (full && location.search.includes("focus=risk")) {
      const id = setTimeout(() => choose("Review"));
      return () => clearTimeout(id);
    }
  }, [full]);
  const end = useAccount().last;
  const data = matches(rows, q).filter(
    (t) =>
      (!days || new Date(t.timestamp).getTime() > end - days * 86400000) &&
      (filter === "All statuses" ||
        (flagged(t) ? "Review" : t.synced ? "Synced" : "Pending") === filter),
  );
  if (sort) data.sort((a, b) => b.amount - a.amount);
  const start =
    Math.min(page, Math.max(0, Math.ceil(data.length / 10) - 1)) * 10;
  return (
    <section className="panel history">
      <div className="line">
        <h2>{full ? "All payments" : "Recent transactions"}</h2>
        {full ? (
          <button
            className="btn"
            disabled={!data.length}
            onClick={() => download(data)}
          >
            <Download />
            Export CSV
          </button>
        ) : (
          <Link className="textlink" href="/transactions">
            View all <ArrowUpRight />
          </Link>
        )}
      </div>
      {full && (
        <div className="filters">
          <input
            type="search"
            placeholder="Search payments"
            aria-label="Search payments"
            value={q}
            onChange={(e) => {
              set(e.target.value);
              go(0);
            }}
          />
          <label className="select">
            <SlidersHorizontal />
            <select
              aria-label="Filter by status"
              value={filter}
              onChange={(e) => {
                choose(e.target.value);
                go(0);
              }}
            >
              {["All statuses", "Synced", "Pending", "Review"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="select">
            <CalendarDays />
            <select
              aria-label="Date range"
              value={days}
              onChange={(e) => {
                period(+e.target.value);
                go(0);
              }}
            >
              <option value="0">All dates</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </label>
          <button
            className="btn"
            onClick={() => {
              order(!sort);
              go(0);
            }}
          >
            <ArrowUpDown />
            {sort ? "Highest first" : "Newest first"}
          </button>
        </div>
      )}
      <PaymentList rows={data.slice(start, start + (full ? 10 : 5))} />
      {full && !!data.length && (
        <div className="line">
          <p>
            {start + 1}–{Math.min(data.length, start + 10)} of {data.length}
          </p>
          <div className="group">
            <button
              className="btn"
              disabled={!start}
              onClick={() => go(start / 10 - 1)}
            >
              Previous
            </button>
            <button
              className="btn"
              disabled={start + 10 >= data.length}
              onClick={() => go(start / 10 + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
export function Overview() {
  const { rows } = useAccount();
  const mobile = useMobileLayout();
  return (
    <>
      <div className="overview">
        <WalletCard />
        {mobile && <QuickActions />}
        <Chart rows={rows} />
      </div>
      {mobile && <RiskNote rows={rows} />}
      <History />
    </>
  );
}
