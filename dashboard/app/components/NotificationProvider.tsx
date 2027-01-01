"use client";

/**
 * NotificationProvider
 *
 * Client-side component that:
 *  1. Reads the JWT from localStorage (key: "access_token")
 *  2. Opens the SSE stream via useTransactionStream
 *  3. Renders TransactionToast toasts whenever events arrive
 *
 * Mount this once in the root layout so it lives for the whole session.
 * It renders nothing visible on its own — only the toast portal.
 */

import { useEffect, useRef, useState } from "react";
import { AUTH_STATE_CHANGE_EVENT } from "../services/api";
import {
  TransactionEvent,
  useTransactionStream,
} from "../hooks/useTransactionStream";
import TransactionToast, { type ToastEntry } from "./TransactionToast";

const getStoredToken = () =>
  typeof window === "undefined" ? null : localStorage.getItem("access_token");

export default function NotificationProvider() {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = (toastId: string) => {
    const timerId = timersRef.current.get(toastId);
    if (timerId) {
      window.clearTimeout(timerId);
      timersRef.current.delete(toastId);
    }
    setToasts((prev) => prev.filter((toast) => toast.id !== toastId));
  };

  const handleTransaction = (event: TransactionEvent) => {
    const entry: ToastEntry = {
      id: `${event.transaction_id}_${Date.now()}`,
      event,
    };

    setToasts((prev) => [...prev.slice(-4), entry]);

    const timerId = window.setTimeout(() => {
      dismissToast(entry.id);
    }, 6_000);

    timersRef.current.set(entry.id, timerId);
  };

  useEffect(() => {
    const syncToken = () => setToken(getStoredToken());
    const timers = timersRef.current;

    // Update token whenever it changes (e.g., after login/logout)
    function handleStorage(e: StorageEvent) {
      if (!e.key || e.key === "access_token") {
        syncToken();
      }
    }

    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", syncToken);
    window.addEventListener(AUTH_STATE_CHANGE_EVENT, syncToken);

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", syncToken);
      window.removeEventListener(AUTH_STATE_CHANGE_EVENT, syncToken);

      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  useTransactionStream(token, { onTransaction: handleTransaction });

  return <TransactionToast toasts={toasts} />;
}
