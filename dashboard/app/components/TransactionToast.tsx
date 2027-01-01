import type { TransactionEvent } from "../hooks/useTransactionStream";
import { money } from "./Workspace";
export interface ToastEntry {
  id: string;
  event: TransactionEvent;
}
export default function TransactionToast({ toasts }: { toasts: ToastEntry[] }) {
  return (
    <div className="toasts" role="status">
      {toasts.map(({ id, event }) => (
        <section className="panel pad" key={id}>
          <strong>Payment update · {money(event.amount)}</strong>
          <p>
            {event.transaction_id} · {event.classification}
          </p>
        </section>
      ))}
    </div>
  );
}
