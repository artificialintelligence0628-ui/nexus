import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck, Clock } from "lucide-react";
import { api } from "../api.js";

export default function AdminQueue() {
  const [merchants, setMerchants] = useState(null);
  const [filter, setFilter] = useState("pending_review");
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    const load = filter === "pending_review" ? api.getReviewQueue() : api.listAllMerchants(filter === "all" ? undefined : filter);
    load.then(setMerchants).catch((err) => setError(err.message));
  }, [filter]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldCheck className="text-brand-600" /> Merchant Review</h1>
        <p className="text-slate-500 text-sm mt-1">Approve or reject merchants before they can accept live payments.</p>
      </div>

      <div className="flex gap-2 text-sm">
        {[
          ["pending_review", "Pending review"],
          ["active", "Active"],
          ["rejected", "Rejected"],
          ["all", "All"],
        ].map(([value, label]) => (
          <button
            key={value}
            onClick={() => setFilter(value)}
            className={`rounded-full px-3 py-1.5 font-medium ${filter === value ? "bg-brand-600 text-white" : "bg-white border border-slate-200 text-slate-600"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-5 py-3 font-medium">Business</th>
              <th className="px-5 py-3 font-medium">Owner</th>
              <th className="px-5 py-3 font-medium">Contact</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 font-medium">Submitted</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {merchants?.length === 0 && (
              <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">Nothing here.</td></tr>
            )}
            {merchants === null && (
              <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-400">Loading…</td></tr>
            )}
            {merchants?.map((m) => (
              <tr key={m.id} className="border-t border-slate-100">
                <td className="px-5 py-3 font-medium">{m.business_name}</td>
                <td className="px-5 py-3">{m.owner_full_name}</td>
                <td className="px-5 py-3 text-slate-500">{m.contact_email}</td>
                <td className="px-5 py-3">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-700 px-2 py-0.5 text-xs font-medium capitalize">
                    {m.status === "pending_review" && <Clock size={12} />}
                    {m.status.replace("_", " ")}
                  </span>
                </td>
                <td className="px-5 py-3 text-slate-400">{new Date(m.created_at).toLocaleDateString()}</td>
                <td className="px-5 py-3">
                  <Link to={`/dashboard/admin/${m.id}`} className="text-brand-600 hover:underline text-xs font-medium">Review →</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
