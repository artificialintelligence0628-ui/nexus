import { useEffect, useState } from "react";
import { ShieldCheck, UploadCloud, CheckCircle2, Clock, XCircle, Pencil } from "lucide-react";
import { api } from "../api.js";

const statusMeta = {
  pending_review: { label: "Pending review", icon: Clock, color: "text-amber-600 bg-amber-50" },
  active: { label: "Approved — live", icon: CheckCircle2, color: "text-brand-600 bg-brand-50" },
  suspended: { label: "Suspended", icon: XCircle, color: "text-red-600 bg-red-50" },
  rejected: { label: "Rejected", icon: XCircle, color: "text-red-600 bg-red-50" },
};

export default function Onboarding() {
  const [merchant, setMerchant] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [uploadingType, setUploadingType] = useState(null);
  const [banks, setBanks] = useState([]);
  const [momoProviders, setMomoProviders] = useState([]);
  const [editing, setEditing] = useState(true);

  useEffect(() => {
    api.getMyMerchant().then((m) => {
      setMerchant(m);
      // First time filling this out (nothing saved yet) -> start in edit
      // mode. Already has settlement details -> start read-only, so a
      // returning merchant doesn't accidentally re-trigger a Paystack
      // recipient reset by touching a field they didn't mean to change.
      setEditing(!(m.settlement_bank_code || m.settlement_momo_bank_code));
    }).catch(() => {});
    api.getBanks("ghipss").then(setBanks).catch(() => {});
    api.getBanks("mobile_money").then(setMomoProviders).catch(() => {});
  }, []);

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg("");
    try {
      const updated = await api.updateKyc({ ...form, agreementAccepted: true });
      setMerchant(updated);
      setForm({});
      setEditing(false);
      setSavedMsg("Saved.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpload(docType, file) {
    setUploadingType(docType);
    try {
      await api.uploadKycDocument(file, docType);
      setSavedMsg(`${docType.replace(/_/g, " ")} uploaded.`);
    } finally {
      setUploadingType(null);
    }
  }

  if (!merchant) return <p className="text-slate-500">Loading…</p>;

  const meta = statusMeta[merchant.status] || statusMeta.pending_review;
  const StatusIcon = meta.icon;

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldCheck className="text-brand-600" /> Business Profile & KYC</h1>
        <p className="text-slate-500 text-sm mt-1">Complete this once — it's what unlocks live payments AND payouts.</p>
      </div>

      <div className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${meta.color}`}>
        <StatusIcon size={16} /> {meta.label}
        {merchant.status === "pending_review" && (
          <span className="font-normal text-amber-700/80"> — we review new merchants manually, usually within 1–2 business days.</span>
        )}
      </div>
      {merchant.status_note && <p className="text-sm text-slate-500 italic">Reviewer note: {merchant.status_note}</p>}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-800">Settlement details</h2>
          {!editing && (
            <button type="button" onClick={() => setEditing(true)}
              className="flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700">
              <Pencil size={13} /> Edit
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400">Choose ONE payout method — bank OR mobile money. Whichever has a bank/provider selected is what we'll pay out to.</p>

        <fieldset disabled={!editing} className={`grid grid-cols-2 gap-3 transition-opacity duration-200 ${!editing ? "opacity-50" : ""}`}>
          <select defaultValue="" onChange={(e) => {
              const selected = banks.find((b) => b.code === e.target.value);
              setForm((f) => ({ ...f, settlementBankCode: e.target.value, settlementBankName: selected?.name }));
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm col-span-2 disabled:bg-slate-50 disabled:cursor-not-allowed">
            <option value="" disabled>Select settlement bank…</option>
            {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select>
          <input placeholder="Bank account number" defaultValue={merchant.settlement_account_number || ""} onChange={update("settlementAccountNumber")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm col-span-2 disabled:bg-slate-50 disabled:cursor-not-allowed" />
          <input placeholder="Account name (must match the bank account)" defaultValue={merchant.settlement_account_name || ""} onChange={update("settlementAccountName")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm col-span-2 disabled:bg-slate-50 disabled:cursor-not-allowed" />

          <select defaultValue="" onChange={(e) => {
              const selected = momoProviders.find((p) => p.code === e.target.value);
              setForm((f) => ({ ...f, settlementMomoBankCode: e.target.value, settlementMomoProvider: selected?.name }));
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50 disabled:cursor-not-allowed">
            <option value="" disabled>Select MoMo provider…</option>
            {momoProviders.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          </select>
          <input placeholder="MoMo number" defaultValue={merchant.settlement_momo_number || ""} onChange={update("settlementMomoNumber")}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50 disabled:cursor-not-allowed" />
        </fieldset>

        <h2 className="font-semibold text-slate-800 pt-2">Documents</h2>
        <div className="space-y-2">
          {["business_registration", "owner_id", "proof_of_address"].map((docType) => (
            <label key={docType} className="flex items-center justify-between rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50 hover:border-brand-300">
              <span className="capitalize flex items-center gap-2"><UploadCloud size={16} /> {docType.replace(/_/g, " ")}</span>
              <span className="text-xs text-slate-400">{uploadingType === docType ? "Uploading…" : "Choose file"}</span>
              <input type="file" className="hidden" onChange={(e) => e.target.files[0] && handleUpload(docType, e.target.files[0])} />
            </label>
          ))}
        </div>

        {editing && (
          <label className="flex items-start gap-2 text-sm text-slate-600 pt-2">
            <input type="checkbox" required className="mt-1" />
            I accept the Nexus merchant service agreement.
          </label>
        )}

        {savedMsg && <p className="text-sm text-brand-600">{savedMsg}</p>}
        {editing && (
          <div className="flex gap-2">
            <button disabled={saving} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60 shadow-sm">
              {saving ? "Saving…" : "Save details"}
            </button>
            {(merchant.settlement_bank_code || merchant.settlement_momo_bank_code) && (
              <button type="button" onClick={() => { setEditing(false); setForm({}); }}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-50">
                Cancel
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
