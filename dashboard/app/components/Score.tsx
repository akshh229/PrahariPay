"use client";
import { useReport } from "./Details";
import { money, useAccount } from "./Workspace";
import type { CreditScoreForLenders } from "../services/api";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
type Score = Pick<
  CreditScoreForLenders,
  | "band"
  | "score"
  | "summary"
  | "is_insufficient_data"
  | "recommended_limit"
  | "factors"
>;
export function ScoreCard({ loans = false }: { loans?: boolean }) {
  const { account } = useAccount(),
    { data, notice } = useReport<{ credit_score: Score }>(
      "/spend/credit-score/" +
        encodeURIComponent(account.id) +
        "?lookback_months=6",
      {
        credit_score: {
          score: 792,
          band: "Good",
          summary:
            "Your monthly income has been consistent across the last six months.",
          is_insufficient_data: false,
          recommended_limit: 75000,
          factors: [
            {
              name: "Payment history",
              impact: "positive",
              score: 92,
              description: "Most payments arrived on time.",
            },
            {
              name: "Income stability",
              score: 82,
              impact: "positive",
              description: "Monthly deposits stayed consistent.",
            },
          ],
        },
      },
    );
  const score = data?.credit_score;
  return (
    <section className="panel pad">
      <div className="line">
        <h2>Confidence score</h2>
        <small>Last 6 months</small>
      </div>
      {notice}
      {score && (
        <>
          {!score.is_insufficient_data && (
            <div className="group">
              <strong className="big">
                {Math.min(
                  100,
                  Math.max(0, Math.round((score.score - 300) / 6)),
                )}{" "}
                / 100
              </strong>
              <span className="status">{score.band}</span>
            </div>
          )}
          <p>{score.summary}</p>
          {!!score.recommended_limit && (
            <p>Estimated limit · {money(score.recommended_limit)}</p>
          )}
          {!!score.factors.length && (
            <details>
              <summary>What affects this score?</summary>
              {score.factors.map((f) => (
                <p key={f.name}>
                  <strong>{f.name}</strong> · {f.description}
                </p>
              ))}
            </details>
          )}
        </>
      )}
      {!loans && (
        <Link href="/loan-applications" className="textlink">
          View loans <ArrowUpRight />
        </Link>
      )}
    </section>
  );
}
