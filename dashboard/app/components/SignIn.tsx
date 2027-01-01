"use client";
import { RecoveryForm } from "./RecoveryForm";
import { ViewPicker } from "./ViewMode";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  ArrowRight,
  CirclePlay,
  LoaderCircle,
} from "lucide-react";
import { Logo, DEMO_SESSION, entryDestination } from "./Workspace";
import { login, register, storeSession } from "../services/api";
export default function Login() {
  const router = useRouter(),
    [newUser, create] = useState(false),
    [visible, reveal] = useState(false),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [recover, show] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    sessionStorage.removeItem(DEMO_SESSION);
    const check = () =>
      setHasSession(Boolean(localStorage.getItem("access_token")));
    const timer = setTimeout(() => {
      check();
      show(new URLSearchParams(location.search).get("recover") === "1");
    });
    window.addEventListener("storage", check);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", check);
    };
  }, []);
  return (
    <div className="auth">
      <ViewPicker />
      <section className="wallet">
        <Logo href="/" />
        <div aria-hidden="true" className="silk" />
        <h2>
          Payments,
          <br />
          online and offline.
        </h2>
        <p>
          Manage transactions, track spending and review your account in one
          place.
        </p>
      </section>
      {recover ? (
        <div className="stack recover">
          <RecoveryForm />
          <button className="textlink" onClick={() => show(false)}>
            Back to sign in
          </button>
        </div>
      ) : (
        <form
          key={newUser ? "register" : "login"}
          className="stack"
          aria-busy={busy}
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget),
              u = String(data.get("username")).trim(),
              p = String(data.get("password"));
            if (!u) return fail("Enter your username.");
            wait(true);
            fail("");
            try {
              storeSession(
                await (newUser
                  ? register(u, p, data.get("role") === "Merchant")
                  : login(u, p)),
              );
              sessionStorage.removeItem(DEMO_SESSION);
              router.replace(entryDestination());
            } catch (err) {
              const message = err instanceof Error ? err.message.trim() : "";
              fail(
                message && message !== "Login failed" && message !== "Registration failed" && message !== "Failed to fetch"
                  ? message
                  : newUser
                    ? "Couldn’t register. Check your details and try again."
                    : "Couldn’t sign in. Check your details and connection.",
              );
              wait(false);
            }
          }}
        >
          <div>
            <h1>{newUser ? "Create an account" : "Welcome back"}</h1>
            <p>
              {newUser
                ? "Choose how you’ll use PrahariPay."
                : "Sign in to manage your payments."}
            </p>
          </div>
          {newUser && (
            <label>
              Account type
              <select name="role">
                <option>Merchant</option>
                <option>Personal</option>
              </select>
            </label>
          )}
          <label>
            Username
            <input
              name="username"
              autoCapitalize="none"
              spellCheck={false}
              minLength={newUser ? 3 : 1}
              maxLength={newUser ? 50 : undefined}
              autoComplete="username"
              required
              placeholder="Enter your username"
            />
          </label>
          <div className="password-field">
            <div className="line">
              <label htmlFor="password">Password</label>
              {!newUser && (
                <button
                  type="button"
                  disabled={busy}
                  className="textlink"
                  onClick={() => show(true)}
                >
                  Recover wallet
                </button>
              )}
            </div>
            <span className="password">
              <input
                id="password"
                type={visible ? "text" : "password"}
                name="password"
                minLength={newUser ? 6 : 1}
                autoComplete={newUser ? "new-password" : "current-password"}
                required
                placeholder={
                  newUser ? "At least 6 characters" : "Enter your password"
                }
              />
              <button
                className="icon"
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </span>
          </div>
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? "Please wait…" : newUser ? "Create account" : "Sign in"}{" "}
            {busy ? <LoaderCircle className="spinner" /> : <ArrowRight />}
          </button>
          <div className="account-switch">
            {newUser ? "Already have an account?" : "New to PrahariPay?"}
            <button
              className="textlink"
              type="button"
              disabled={busy}
              onClick={() => {
                fail("");
                create(!newUser);
                reveal(false);
              }}
            >
              {newUser ? "Back to sign in" : "Create account"}
            </button>
          </div>
          {!newUser &&
            (hasSession ? (
              <Link href="/dashboard" className="btn explore">
                Continue to dashboard <ArrowRight />
              </Link>
            ) : (
              <button
                type="button"
                className="btn explore"
                disabled={busy}
                onClick={() => {
                  sessionStorage.setItem(DEMO_SESSION, "yes");
                  router.push(entryDestination());
                }}
              >
                <CirclePlay /> Explore demo
              </button>
            ))}
        </form>
      )}
    </div>
  );
}
