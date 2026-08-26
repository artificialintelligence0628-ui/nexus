import { useEffect, useState } from "react";
import { api } from "../api.js";

const statusColor = {
  success: "bg-brand-50 text-brand-700",
  failed: "bg-red-50 text-red-700",
  pending: "bg-amber-50 text-amber-700",
  abandoned: "bg-slate-100 text-slate-500",
};

export default function Transactions() {
  const [rows, setRows] = useState([]);
  const [mode, setMode] = useState("");
  const [refunding, setRefunding] = useState(null);

  function load() {
    api.listTransactions(mode ? { mode } : {}).then(setRows).catch(() => {});
  }

  useEffect(load, [mode]);

  async function handleRefund(txn) {
    if (!confirm(`Refund GH₵ ${(txn.amount_minor / 100).toFixed(2)} for ${txn.reference}?`)) return;
    setRefunding(txn.id);
    try {
      await api.createRefund({ transactionId: txn.id });
      load();
    } catch (err) {
      alert(err.message);
    } finally {
      setRefunding(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Transactions</h1>
        <select value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm">
          <option value="">All modes</option>
          <option value="test">Test</option>
          <option value="live">Live</option>
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-5 py-3 font-medium">Reference</th>
              <th className="px-5 py-3 font-medium">Amount</th>
              <th className="px-5 py-3 font-medium">Channel</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Customer</th>
              <th className="px-5 py-3 font-medium">Date</th>
              <th className="px-5 py-3 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-5 py-8 text-center text-slate-400">No transactions yet.</td></tr>
            )}
            {rows.map((t) => (
              <tr key={t.id} className="border-t border-slate-100">
                <td className="px-5 py-3 font-mono text-xs">{t.reference}</td>
                <td className="px-5 py-3">GH₵ {(t.amount_minor / 100).toFixed(2)}</td>
                <td className="px-5 py-3 capitalize">{t.channel?.replace("_", " ") || "—"}</td>
                <td className="px-5 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[t.status] || ""}`}>{t.status}</span>
                  {t.failure_reason && <div className="text-xs text-slate-400 mt-1">{t.failure_reason}</div>}
                </td>
                <td className="px-5 py-3 text-slate-500">{t.customer_email || "—"}</td>
                <td className="px-5 py-3 text-slate-400">{new Date(t.created_at).toLocaleString()}</td>
                <td className="px-5 py-3">
                  {t.status === "success" && !t.has_active_refund && (
                    <button onClick={() => handleRefund(t)} disabled={refunding === t.id}
                      className="text-xs font-medium text-red-600 hover:underline disabled:opacity-50">
                      {refunding === t.id ? "Refunding…" : "Refund"}
                    </button>
                  )}
                  {t.has_active_refund && <span className="text-xs text-slate-400">Refunded</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
