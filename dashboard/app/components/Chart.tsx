"use client";
import { useState, useId } from "react";
import {
  CalendarDays,
  ChevronDown,
  TrendingUp,
  TrendingDown,
} from "lucide-react";
import type { Transaction } from "../services/api";
import { money, useAccount } from "./Workspace";

export function Chart({
  rows,
  title = "Payment volume",
}: {
  rows: Transaction[];
  title?: string;
}) {
  const [days, period] = useState(30),
    [point, hover] = useState<number | null>(null),
    id = useId(),
    { last } = useAccount();
  const dates = Array.from({ length: days * 2 }, (_, i) => {
    const d = new Date(last);
    d.setDate(d.getDate() + 1 + i - days * 2);
    return d;
  });
  const sums = new Map<string, number>();
  for (const t of rows) {
    const key = new Date(t.timestamp).toDateString();
    sums.set(key, (sums.get(key) || 0) + Number(t.amount));
  }
  const daily = dates.map((d) => sums.get(d.toDateString()) || 0);
  const current = daily.slice(days),
    total = current.reduce((a, b) => a + b, 0),
    before = daily.slice(0, days).reduce((a, b) => a + b, 0);
  const pct = before ? (total / before - 1) * 100 : null;
  const max = Math.max(1, ...current),
    unit = Math.pow(10, Math.floor(Math.log10(max / 4))),
    step = (Math.ceil(max / unit) * unit) / 4;
  const pos = (i: number) => (100 * i) / (days - 1),
    y = (i: number) => 100 - (current[i] / step) * 25;
  const line = current
    .map((_, i) => {
      if (!i) return "M0 " + y(0);
      const dx = 100 / (days - 1) / 3;
      const a = y(i - 1) + (y(i) - y(Math.max(0, i - 2))) / 6,
        b = y(i) - (y(Math.min(days - 1, i + 1)) - y(i - 1)) / 6;
      const clamp = (v: number) =>
        Math.max(
          Math.min(y(i - 1), y(i)),
          Math.min(v, Math.max(y(i - 1), y(i))),
        );
      return (
        "C" +
        (pos(i - 1) + dx) +
        " " +
        clamp(a) +
        " " +
        (pos(i) - dx) +
        " " +
        clamp(b) +
        " " +
        pos(i) +
        " " +
        y(i)
      );
    })
    .join(" ");
  const short = (i: number) =>
    dates[i + days].toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  const focus = point ?? days - 1;
  return (
    <section className="panel chart pad">
      <div className="line">
        <h2>{title}</h2>
        <label className="select">
          <CalendarDays />
          <select
            aria-label="Chart period"
            value={days}
            onChange={(e) => {
              hover(null);
              period(+e.target.value);
            }}
          >
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      <div className="group">
        <strong className="big">{money(total)}</strong>
        {pct !== null && (
          <span
            title="Change from the previous period"
            className={"status " + (pct < 0 ? "down" : "")}
          >
            {pct < 0 ? <TrendingDown /> : <TrendingUp />}
            {Math.abs(pct).toFixed(1)}%
          </span>
        )}
      </div>
      <div
        className="plot"
        role="slider"
        aria-label={title + " by day"}
        tabIndex={0}
        aria-valuemin={1}
        aria-valuemax={days}
        aria-valuenow={focus + 1}
        aria-valuetext={short(focus) + " " + money(current[focus])}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            hover(
              Math.min(
                days - 1,
                Math.max(0, focus + (e.key === "ArrowLeft" ? -1 : 1)),
              ),
            );
          }
        }}
        onBlur={() => hover(null)}
        onPointerLeave={() => hover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          hover(
            Math.round(
              Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) *
                (days - 1),
            ),
          );
        }}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <div className="rule" key={i} style={{ top: i * 25 + "%" }}>
            <span>
              {new Intl.NumberFormat("en", {
                notation: "compact",
                maximumFractionDigits: 2,
              }).format(step * (4 - i))}
            </span>
          </div>
        ))}
        <svg
          key={days}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#00b57e" stopOpacity=".24" />
              <stop offset="1" stopColor="#00b57e" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <path d={line + "L100 100H0Z"} fill={"url(#" + id + ")"} />
          <path
            d={line}
            vectorEffect="non-scaling-stroke"
            stroke="#009669"
            fill="none"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
        <div
          className="pin"
          key={"pin-" + days}
          style={{ left: pos(focus) + "%", top: y(focus) + "%" }}
        >
          {point !== null && (
            <span style={focus > days / 2 ? { right: 0 } : { left: 0 }}>
              {short(focus)} · {money(current[focus])}
            </span>
          )}
        </div>
        <div className="axis">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{short(Math.round(((days - 1) * i) / 6))}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
