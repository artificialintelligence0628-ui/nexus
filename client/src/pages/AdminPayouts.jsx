import { useEffect, useState } from "react";
import { Banknote, Send, ShieldAlert } from "lucide-react";
import { api } from "../api.js";

const statusColor = {
  scheduled: "bg-slate-100 text-slate-600",
  processing: "bg-amber-50 text-amber-700",
  paid: "bg-brand-50 text-brand-700",
  failed: "bg-red-50 text-red-700",
};

export default function AdminPayouts() {
  const [merchants, setMerchants] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [data, setData] = useState(null); // { merchant, payouts, availableBalanceMinor }
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null); // payout id currently being acted on
  const [otpValues, setOtpValues] = useState({}); // { [payoutId]: string } — per-row, so multiple pending OTPs don't collide

  useEffect(() => {
    api.listAllMerchants("active").then(setMerchants).catch(() => {});
  }, []);

  function loadMerchant(id) {
    setSelectedId(id);
    setError("");
    setData(null);
    if (!id) return;
    api.adminGetMerchantPayouts(id).then(setData).catch((err) => setError(err.message));
  }

  async function handleCreatePayout(e) {
    e.preventDefault();
    setError("");
    try {
      const amountMinor = Math.round(parseFloat(amount) * 100);
      if (!amountMinor || amountMinor <= 0) throw new Error("Enter a valid amount.");
      await api.createPayout({ merchantId: selectedId, amountMinor });
      setAmount("");
      loadMerchant(selectedId);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisburse(payoutId) {
    setBusy(payoutId);
    setError("");
    try {
      await api.disbursePayout(payoutId);
      // Always reload — whether Paystack needed an OTP or completed
      // immediately, the payout's true state (otp_required, status) now
      // lives on the server. Reflecting that from `data.payouts` rather
      // than separate local UI state means a page refresh, a remount, or
      // switching merchants and back never loses track of "this one is
      // mid-transfer, waiting on an OTP" — which matters because clicking
      // "Pay now" again would attempt a second real bank transfer.
      loadMerchant(selectedId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function handleFinalizeOtp(payoutId) {
    setBusy(payoutId);
    setError("");
    try {
      await api.finalizePayoutOtp(payoutId, otpValues[payoutId] || "");
      setOtpValues((v) => ({ ...v, [payoutId]: "" }));
      loadMerchant(selectedId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  // Escape hatch for a payout stuck at 'failed' — either retry the normal
  // Paystack flow from scratch, or record that you paid the merchant some
  // other way (wire transfer, cash, etc.) so the ledger stays accurate
  // even when the automated path didn't work.
  async function handleManualOverride(payoutId, status) {
    if (status === "paid" && !confirm("Only confirm this if you've ACTUALLY paid the merchant outside Paystack. This just records it — it doesn't move any money.")) return;
    setBusy(payoutId);
    setError("");
    try {
      await api.updatePayoutStatus(payoutId, { status, notes: status === "paid" ? "Marked paid manually by admin" : "Reset to retry" });
      loadMerchant(selectedId);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><Banknote className="text-brand-600" /> Payouts</h1>
        <p className="text-slate-500 text-sm mt-1">Pay approved merchants out via Paystack Transfers. Only active/approved merchants are listed.</p>
      </div>

      <select
        value={selectedId}
        onChange={(e) => loadMerchant(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
      >
        <option value="">Select a merchant…</option>
        {merchants.map((m) => <option key={m.id} value={m.id}>{m.business_name}</option>)}
      </select>

      {error && (
        <p className="flex items-center gap-2 text-sm text-red-600"><ShieldAlert size={16} /> {error}</p>
      )}

      {data && (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between">
            <div>
              <div className="text-sm text-slate-500">Available balance</div>
              <div className="text-2xl font-bold mt-1">GH₵ {(data.availableBalanceMinor / 100).toFixed(2)}</div>
            </div>
            <form onSubmit={handleCreatePayout} className="flex gap-2">
              <input
                type="number" step="0.01" min="0" placeholder="Amount (GH₵)"
                value={amount} onChange={(e) => setAmount(e.target.value)}
                className="w-36 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button className="rounded-lg bg-brand-600 text-white px-4 py-2 text-sm font-semibold">Schedule</button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-left">
                <tr>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Destination</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Created</th>
                  <th className="px-5 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {data.payouts.length === 0 && (
                  <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-400">No payouts yet for this merchant.</td></tr>
                )}
                {data.payouts.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="px-5 py-3">GH₵ {(p.amount_minor / 100).toFixed(2)}</td>
                    <td className="px-5 py-3">{p.destination_label}</td>
                    <td className="px-5 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[p.status] || ""}`}>{p.status}</span>
                    </td>
                    <td className="px-5 py-3 text-slate-400">{new Date(p.created_at).toLocaleString()}</td>
                    <td className="px-5 py-3">
                      {p.status === "scheduled" && !p.otp_required && (
                        <button onClick={() => handleDisburse(p.id)} disabled={busy === p.id}
                          className="flex items-center gap-1 text-brand-600 hover:underline text-xs font-medium disabled:opacity-50">
                          <Send size={14} /> {busy === p.id ? "Sending…" : "Pay now"}
                        </button>
                      )}
                      {p.otp_required && (
                        <div className="flex items-center gap-1">
                          <input
                            value={otpValues[p.id] || ""} onChange={(e) => setOtpValues((v) => ({ ...v, [p.id]: e.target.value }))}
                            placeholder="Enter OTP" className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button onClick={() => handleFinalizeOtp(p.id)} disabled={busy === p.id}
                            className="text-brand-600 hover:underline text-xs font-medium disabled:opacity-50">
                            {busy === p.id ? "Confirming…" : "Confirm"}
                          </button>
                        </div>
                      )}
                      {p.status === "failed" && (
                        <div className="flex items-center gap-2">
                          <button onClick={() => handleManualOverride(p.id, "scheduled")} disabled={busy === p.id}
                            className="text-brand-600 hover:underline text-xs font-medium disabled:opacity-50">
                            Retry
                          </button>
                          <button onClick={() => handleManualOverride(p.id, "paid")} disabled={busy === p.id}
                            className="text-slate-500 hover:underline text-xs font-medium disabled:opacity-50">
                            Mark paid manually
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
