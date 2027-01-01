"use client";
import { useEffect, useState, type ReactNode } from "react";
import { read, useAccount, Empty } from "./Workspace";
export function Metrics({ items }: { items: Record<string, ReactNode> }) {
  return (
    <div className="metrics">
      {Object.entries(items).map(([key, val]) => (
        <div className="panel pad" key={key}>
          <p>{key}</p>
          <strong className="big">{val}</strong>
        </div>
      ))}
    </div>
  );
}
export function Breakdown({
  title,
  items,
}: {
  title: string;
  items: [string, number, string][];
}) {
  return (
    <section className="panel pad">
      <h2>{title}</h2>
      {items.length ? (
        items.map(([key, pct, value]) => (
          <div key={key} className="bar">
            <div className="line">
              <span>{key}</span>
              <strong>{value}</strong>
            </div>
            <progress value={pct} max="100" />
          </div>
        ))
      ) : (
        <Empty>No activity for this period</Empty>
      )}
    </section>
  );
}
export function useReport<T>(path: string, demo: T) {
  const { preview, last } = useAccount(),
    [state, set] = useState<{ path: string; data?: T; error?: string }>({
      path: "",
    });
  useEffect(() => {
    if (preview) return;
    let active = true;
    read<T>(path)
      .then((data) => {
        if (active) set({ path, data });
      })
      .catch(() => {
        if (active) set({ path, error: "Couldn’t load this report." });
      });
    return () => {
      active = false;
    };
  }, [path, last, preview]);
  const data = preview ? demo : state.path === path ? state.data : undefined;
  return {
    data,
    notice: data ? null : (
      <Empty>{(state.path === path && state.error) || "Loading…"}</Empty>
    ),
  };
}
