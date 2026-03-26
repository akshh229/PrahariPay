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

import { useEffect, useState } from "react";
import { useTransactionStream } from "../hooks/useTransactionStream";
import TransactionToast from "./TransactionToast";

export default function NotificationProvider() {
  const [token, setToken] = useState<string | null>(null);

  // Read token from localStorage once on mount (client-only)
  useEffect(() => {
    const stored = localStorage.getItem("access_token");
    setToken(stored);

    // Update token whenever it changes (e.g., after login/logout)
    function handleStorage(e: StorageEvent) {
      if (e.key === "access_token") {
        setToken(e.newValue);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const { lastEvent } = useTransactionStream(token);

  return <TransactionToast event={lastEvent} />;
}
