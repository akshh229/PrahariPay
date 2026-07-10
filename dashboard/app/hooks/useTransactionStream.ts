"use client";

/**
 * useTransactionStream
 *
 * Connects to the backend SSE endpoint (GET /api/v1/events/stream) and
 * returns the latest transaction event received, plus connection state.
 *
 * Usage:
 *   const { lastEvent, connected } = useTransactionStream(token);
 *
 * The hook automatically:
 *  - Opens the SSE connection when mounted (if token is provided)
 *  - Reconnects with exponential back-off if the connection drops
 *  - Cleans up on unmount
 */

import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../lib/apiBaseUrl";

export interface TransactionEvent {
  transaction_id: string;
  amount: number;
  sender_id: string;
  receiver_id: string;
  timestamp: string;
  risk_score: number | null;
  classification: string | null;
}

interface SSEPayload {
  type: string;
  data: TransactionEvent;
}

interface UseTransactionStreamReturn {
  lastEvent: TransactionEvent | null;
  connected: boolean;
}

interface UseTransactionStreamOptions {
  onTransaction?: (event: TransactionEvent) => void;
}

const BASE_URL = API_BASE_URL;

const MAX_BACKOFF_MS = 30_000;

export function useTransactionStream(
  token: string | null,
  options: UseTransactionStreamOptions = {}
): UseTransactionStreamReturn {
  const [lastEvent, setLastEvent] = useState<TransactionEvent | null>(null);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const retryMsRef = useRef(1_000);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTransactionRef = useRef(options.onTransaction);

  useEffect(() => {
    onTransactionRef.current = options.onTransaction;
  }, [options.onTransaction]);

  useEffect(() => {
    if (!token) return;

    function connect() {
      // EventSource doesn't support custom headers natively in browsers.
      // We pass the JWT as a query param so the backend can pick it up.
      // NOTE: The backend's get_current_user dependency reads Bearer tokens
      // from the Authorization header. We extend deps.py's optional path
      // to also accept ?token= for SSE clients.
      const url = `${BASE_URL}/events/stream?token=${encodeURIComponent(token!)}`;
      const es = new EventSource(url);
      esRef.current = es;

      es.onopen = () => {
        setConnected(true);
        retryMsRef.current = 1_000; // reset back-off on success
      };

      es.onmessage = (e) => {
        try {
          const parsed: SSEPayload = JSON.parse(e.data);
          if (parsed.type === "new_transaction") {
            setLastEvent(parsed.data);
            onTransactionRef.current?.(parsed.data);
          }
        } catch {
          // Malformed payload — ignore
        }
      };

      es.onerror = () => {
        setConnected(false);
        es.close();
        esRef.current = null;
        // Exponential back-off
        timerRef.current = setTimeout(() => {
          retryMsRef.current = Math.min(retryMsRef.current * 2, MAX_BACKOFF_MS);
          connect();
        }, retryMsRef.current);
      };
    }

    connect();

    return () => {
      esRef.current?.close();
      if (timerRef.current) clearTimeout(timerRef.current);
      setConnected(false);
    };
  }, [token]);

  return { lastEvent, connected };
}
