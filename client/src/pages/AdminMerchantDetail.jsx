import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { ArrowLeft, FileText, CheckCircle2, XCircle } from "lucide-react";
import { api } from "../api.js";

export default function AdminMerchantDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [merchant, setMerchant] = useState(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [acting, setActing] = useState(null);

  useEffect(() => {
    api.getMerchantDetail(id).then(setMerchant).catch((err) => setError(err.message));
  }, [id]);

  async function handleDecision(decision) {
    setActing(decision);
    setError("");
    try {
      await api.reviewMerchant(id, { decision, note: note || undefined });
      navigate("/dashboard/admin");
    } catch (err) {
      setError(err.message);
    } finally {
      setActing(null);
    }
  }

  if (error && !merchant) return <p className="text-red-600 text-sm">{error}</p>;
  if (!merchant) return <p className="text-slate-500">Loading…</p>;

  return (
    <div className="max-w-2xl space-y-6">
      <Link to="/dashboard/admin" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
        <ArrowLeft size={16} /> Back to queue
      </Link>

      <div>
        <h1 className="text-2xl font-bold">{merchant.business_name}</h1>
        <p className="text-slate-500 text-sm mt-1 capitalize">{merchant.business_type || "—"} · Status: {merchant.status.replace("_", " ")}</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Owner name" value={merchant.owner_full_name} />
          <Field label="Contact email" value={merchant.contact_email} />
          <Field label="Contact phone" value={merchant.contact_phone} />
          <Field label="Agreement accepted" value={merchant.agreement_accepted_at ? new Date(merchant.agreement_accepted_at).toLocaleString() : "Not yet"} />
          <Field label="Settlement bank" value={merchant.settlement_bank_name} />
          <Field label="Bank account" value={merchant.settlement_account_number} />
          <Field label="Account name" value={merchant.settlement_account_name} />
          <Field label="MoMo" value={merchant.settlement_momo_provider ? `${merchant.settlement_momo_provider} ${merchant.settlement_momo_number}` : "—"} />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="font-semibold text-slate-800 text-sm">KYC documents</h2>
        {merchant.documents.length === 0 && <p className="text-sm text-slate-400">No documents uploaded yet.</p>}
        {merchant.documents.map((doc) => (
          <a key={doc.id} href={doc.file_url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2 text-sm text-brand-600 hover:underline">
            <FileText size={16} /> {doc.doc_type.replace(/_/g, " ")}
          </a>
        ))}
      </div>

      {merchant.status === "pending_review" && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="font-semibold text-slate-800 text-sm">Decision</h2>
          <textarea
            placeholder="Optional note (visible to the merchant, e.g. reason for rejection)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            rows={3}
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button
              onClick={() => handleDecision("active")}
              disabled={acting}
              className="flex items-center gap-2 rounded-lg bg-brand-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              <CheckCircle2 size={16} /> {acting === "active" ? "Approving…" : "Approve"}
            </button>
            <button
              onClick={() => handleDecision("rejected")}
              disabled={acting}
              className="flex items-center gap-2 rounded-lg bg-red-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-60"
            >
              <XCircle size={16} /> {acting === "rejected" ? "Rejecting…" : "Reject"}
            </button>
          </div>
        </div>
      )}

      {merchant.status_note && (
        <p className="text-sm text-slate-500 italic">Previous reviewer note: {merchant.status_note}</p>
      )}
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div>
      <div className="text-xs text-slate-400 uppercase tracking-wide">{label}</div>
      <div className="text-slate-800">{value || "—"}</div>
    </div>
  );
}
