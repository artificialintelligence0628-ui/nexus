import { useEffect, useState } from "react";
import { ArrowUpRight, Wallet, Receipt, AlertTriangle, MailWarning } from "lucide-react";
import { api } from "../api.js";

export default function Dashboard() {
  const [merchant, setMerchant] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [balance, setBalance] = useState(0);
  const [me, setMe] = useState(null);
  const [resendState, setResendState] = useState("idle"); // idle | sending | sent

  useEffect(() => {
    api.getMyMerchant().then(setMerchant).catch(() => {});
    api.listTransactions({ limit: 5 }).then(setTransactions).catch(() => {});
    api.listPayouts().then((r) => setBalance(r.availableBalanceMinor)).catch(() => {});
    api.me().then(setMe).catch(() => {});
  }, []);

  async function handleResendVerification() {
    setResendState("sending");
    try {
      await api.requestEmailVerification();
      setResendState("sent");
    } catch {
      setResendState("idle");
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Overview</h1>

      {merchant?.status === "pending_review" && (
        <div className="flex items-center gap-2 rounded-lg bg-amber-50 text-amber-700 px-4 py-3 text-sm">
          <AlertTriangle size={18} />
          Your account is pending manual review — you can integrate and test now, live payments unlock once approved.
        </div>
      )}

      {me && !me.emailVerified && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-100 text-slate-700 px-4 py-3 text-sm">
          <span className="flex items-center gap-2"><MailWarning size={18} /> Please verify your email address.</span>
          {resendState === "sent" ? (
            <span className="text-brand-600 font-medium">Sent — check your inbox</span>
          ) : (
            <button onClick={handleResendVerification} disabled={resendState === "sending"}
              className="text-brand-600 font-medium hover:underline disabled:opacity-60">
              {resendState === "sending" ? "Sending…" : "Resend verification email"}
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm"><Wallet size={16} /> Available balance</div>
          <div className="text-2xl font-bold mt-2">GH₵ {(balance / 100).toFixed(2)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm"><Receipt size={16} /> Recent transactions</div>
          <div className="text-2xl font-bold mt-2">{transactions.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm"><ArrowUpRight size={16} /> Account status</div>
          <div className="text-2xl font-bold mt-2 capitalize">{merchant?.status?.replace("_", " ") || "…"}</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl">
        <div className="px-5 py-3 border-b border-slate-100 font-semibold text-sm">Latest transactions</div>
        <table className="w-full text-sm">
          <tbody>
            {transactions.length === 0 && (
              <tr><td className="px-5 py-6 text-slate-400" colSpan={4}>No transactions yet.</td></tr>
            )}
            {transactions.map((t) => (
              <tr key={t.id} className="border-b border-slate-50 last:border-0">
                <td className="px-5 py-3">{t.reference}</td>
                <td className="px-5 py-3">GH₵ {(t.amount_minor / 100).toFixed(2)}</td>
                <td className="px-5 py-3 capitalize">{t.status}</td>
                <td className="px-5 py-3 text-slate-400">{new Date(t.created_at).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
