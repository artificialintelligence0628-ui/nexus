import { useEffect, useState } from "react";
import { api } from "../api.js";

const statusColor = {
  scheduled: "bg-slate-100 text-slate-600",
  processing: "bg-amber-50 text-amber-700",
  paid: "bg-brand-50 text-brand-700",
  failed: "bg-red-50 text-red-700",
};

export default function Payouts() {
  const [payouts, setPayouts] = useState([]);
  const [balance, setBalance] = useState(0);

  useEffect(() => {
    api.listPayouts().then((r) => {
      setPayouts(r.payouts);
      setBalance(r.availableBalanceMinor);
    }).catch(() => {});
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Payouts</h1>
      <div className="bg-white border border-slate-200 rounded-xl p-5 max-w-sm">
        <div className="text-sm text-slate-500">Available balance</div>
        <div className="text-2xl font-bold mt-1">GH₵ {(balance / 100).toFixed(2)}</div>
        <p className="text-xs text-slate-400 mt-2">Payouts settle T+1/T+2 to your registered bank or MoMo account and are initiated by the Nexus team during MVP.</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-5 py-3 font-medium">Amount</th>
              <th className="px-5 py-3 font-medium">Destination</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Scheduled for</th>
              <th className="px-5 py-3 font-medium">Requested</th>
            </tr>
          </thead>
          <tbody>
            {payouts.length === 0 && (
              <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-400">No payouts yet.</td></tr>
            )}
            {payouts.map((p) => (
              <tr key={p.id} className="border-t border-slate-100">
                <td className="px-5 py-3">GH₵ {(p.amount_minor / 100).toFixed(2)}</td>
                <td className="px-5 py-3">{p.destination_label}</td>
                <td className="px-5 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[p.status] || ""}`}>{p.status}</span>
                </td>
                <td className="px-5 py-3 text-slate-400">{p.scheduled_for ? new Date(p.scheduled_for).toLocaleDateString() : "—"}</td>
                <td className="px-5 py-3 text-slate-400">{new Date(p.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
