import { useEffect, useState } from "react";
import { Webhook, RefreshCw, Plus } from "lucide-react";
import { api } from "../api.js";
import CopyButton from "../components/CopyButton.jsx";

const statusColor = {
  pending: "bg-amber-50 text-amber-700",
  delivered: "bg-brand-50 text-brand-700",
  failed: "bg-red-50 text-red-700",
  exhausted: "bg-slate-200 text-slate-600",
};

export default function Webhooks() {
  const [endpoints, setEndpoints] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [newUrl, setNewUrl] = useState("");
  const [newSecret, setNewSecret] = useState(null);
  const [saving, setSaving] = useState(false);

  function load() {
    api.listWebhookEndpoints().then(setEndpoints).catch(() => {});
    api.listWebhookDeliveries().then(setDeliveries).catch(() => {});
  }
  useEffect(load, []);

  async function handleAdd(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const endpoint = await api.createWebhookEndpoint(newUrl);
      setNewSecret(endpoint.secret);
      setNewUrl("");
      load();
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleReplay(id) {
    await api.replayWebhookDelivery(id);
    load();
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><Webhook className="text-brand-600" /> Webhooks</h1>
        <p className="text-slate-500 text-sm mt-1">We deliver <code>charge.success</code> and <code>charge.failed</code> events, signed and retried with backoff.</p>
      </div>

      {newSecret && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm">
          <p className="font-semibold text-amber-800">Save this signing secret — it won't be shown again.</p>
          <div className="mt-2 flex items-center gap-2 font-mono bg-white border border-amber-200 rounded-lg px-3 py-2">
            <span className="truncate">{newSecret}</span>
            <CopyButton value={newSecret} />
          </div>
        </div>
      )}

      <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <h2 className="font-semibold text-slate-800">Endpoints</h2>
        {endpoints.map((e) => (
          <div key={e.id} className="text-sm font-mono bg-slate-50 rounded-lg px-3 py-2">{e.url}</div>
        ))}
        <div className="flex gap-2">
          <input required type="url" placeholder="https://your-server.com/webhooks/nexus" value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button disabled={saving} className="rounded-lg bg-brand-600 text-white px-4 py-2 text-sm font-semibold flex items-center gap-1 disabled:opacity-60">
            <Plus size={16} /> Add
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 font-semibold text-sm">Delivery log</div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-5 py-2 font-medium">Event</th>
              <th className="px-5 py-2 font-medium">Status</th>
              <th className="px-5 py-2 font-medium">Attempts</th>
              <th className="px-5 py-2 font-medium">Last attempt</th>
              <th className="px-5 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {deliveries.length === 0 && (
              <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-400">No webhook deliveries yet.</td></tr>
            )}
            {deliveries.map((d) => (
              <tr key={d.id} className="border-t border-slate-100">
                <td className="px-5 py-2">{d.event_type}</td>
                <td className="px-5 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[d.status] || ""}`}>{d.status}</span></td>
                <td className="px-5 py-2">{d.attempt_count}</td>
                <td className="px-5 py-2 text-slate-400">{d.last_attempted_at ? new Date(d.last_attempted_at).toLocaleString() : "—"}</td>
                <td className="px-5 py-2">
                  {(d.status === "failed" || d.status === "exhausted") && (
                    <button onClick={() => handleReplay(d.id)} className="text-brand-600 hover:underline flex items-center gap-1 text-xs">
                      <RefreshCw size={14} /> Replay
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
