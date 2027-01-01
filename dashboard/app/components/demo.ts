import type { Transaction, UserProfile } from "../services/api";
export const previewProfile: UserProfile = {
  username: "Aarav Mehta",
  id: "preview",
  is_merchant: true,
  trust_score: 0.96,
  balance: 248650.5,
  offline_credit_limit: 2000,
  public_key: null,
};
const people = [
  "Priya Sharma",
  "Rohan Kapoor",
  "Ananya Rao",
  "Kabir Singh",
  "Neha Gupta",
  "Vikram Joshi",
  "Meera Iyer",
  "Dev Patel",
  "Ishaan Shah",
  "Sara Khan",
];
const daily = [
  11500, 16400, 13750, 21800, 17800, 25600, 22700, 26800, 20500, 29650, 24900,
  36200, 31100, 38600, 34600, 33700, 39500, 32100, 27600, 31400, 29300, 38700,
  36100, 43600, 39800, 45600, 39200, 42800, 38100, 48750,
];
export function examplePayments(): Transaction[] {
  const now = new Date();
  return Array.from({ length: 90 }, (_, d) => {
    const total =
      d < 30 ? daily[29 - d] : Math.round(daily[(89 - d) % 30] * 0.81);
    const amounts =
      d === 0
        ? [2450, 1800, 3250, 850, 5120, 8460, 12020, 14800]
        : [
            Math.floor(total * 0.27),
            Math.ceil(total * 0.32),
            total - Math.floor(total * 0.27) - Math.ceil(total * 0.32),
          ];
    return amounts.map((amount, j) => {
      const i = d * 8 + j;
      const stamp = new Date(now);
      stamp.setDate(now.getDate() - d);
      if (d) stamp.setHours(18 - 3 * j, 12 + j * 13, 0);
      else
        stamp.setMinutes(
          now.getMinutes() -
            Math.min(j * 4 + 1, now.getHours() * 60 + now.getMinutes()),
        );
      const review = i % 19 === 2;
      return {
        transaction_id:
          "pay_" +
          (87362416 - i * 137).toString(16).toUpperCase() +
          "K" +
          (81 + (i % 15)),
        sender_id: people[(i + d) % people.length],
        receiver_id: "preview",
        amount,
        timestamp: stamp.toISOString(),
        synced: i % 27 !== 4,
        risk_score: review ? 0.66 : 0.05,
        classification: review ? "Suspicious" : "Valid",
        risk_flags: review ? ["BURST_DETECTED"] : [],
      };
    });
  }).flat();
}
