import { useEffect, useState } from "react";

import { ApiError, adminApi } from "../../api";
import type { Paginated, PlanPayment } from "../../types";

const STATUS: Record<PlanPayment["status"], { text: string; cls: string }> = {
  paid: { text: "Paid", cls: "bg-accent-soft text-accent" },
  created: { text: "Not paid", cls: "bg-warn-soft text-warn" },
  closed: { text: "Expired", cls: "bg-subtle text-muted" },
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

/** Who paid, how much and when. */
export function PaymentsTable() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(Paginated<PlanPayment> & { month_total_inr: number }) | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    adminApi.payments(page).then((d) => active && setData(d)).catch((err) => active && setError(err instanceof ApiError ? err.message : "Could not load payments"));
    return () => {
      active = false;
    };
  }, [page]);

  return (
    <section className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5">
        <h2 className="font-semibold text-ink">Payments</h2>
        {data && <p className="text-sm text-muted">This month: <b className="tabular-nums text-ink">₹{data.month_total_inr.toLocaleString("en-IN")}</b> (test payments not counted)</p>}
      </div>
      <p className="px-5 pt-1 text-xs text-muted">Refunds are made in the Razorpay dashboard. After a refund, set the person's plan back in Users.</p>
      {error && <p className="px-5 py-4 text-sm text-danger" role="alert">{error}</p>}
      {data && data.results.length === 0 && <p className="px-5 py-6 text-sm text-muted">No payments yet. Add the Razorpay keys under API keys to start selling plans.</p>}
      {data && data.results.length > 0 && (
        <div className="overflow-x-auto p-5 pt-3">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>{["When", "User", "Plan", "Amount", "Status", "Plan until", "Razorpay payment"].map((h) => <th key={h} className="py-2 pr-3 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line text-ink">
              {data.results.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-muted">{when(p.paid_at ?? p.created_at)}</td>
                  <td className="py-2 pr-3">{p.user ?? "Deleted account"}</td>
                  <td className="py-2 pr-3">{p.plan}</td>
                  <td className="py-2 pr-3 tabular-nums">₹{p.amount_inr}</td>
                  <td className="py-2 pr-3">
                    <span className={`chip ${STATUS[p.status].cls}`}>{STATUS[p.status].text}</span>
                    {p.test && <span className="chip ml-1 bg-subtle text-muted">Test</span>}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">{when(p.access_until)}</td>
                  <td className="py-2 font-mono text-xs">{p.payment_id || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (data.previous || data.next) && (
        <div className="flex gap-2 px-5 pb-5">
          <button className="btn-secondary" disabled={!data.previous} onClick={() => setPage((n) => n - 1)}>Newer</button>
          <button className="btn-secondary" disabled={!data.next} onClick={() => setPage((n) => n + 1)}>Older</button>
        </div>
      )}
    </section>
  );
}
