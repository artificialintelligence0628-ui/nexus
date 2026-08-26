import { useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { api } from "../api.js";
import CopyButton from "../components/CopyButton.jsx";

export default function Developers() {
  const [keys, setKeys] = useState([]);
  const [newKey, setNewKey] = useState(null);
  const [creating, setCreating] = useState(null);

  function load() {
    api.listApiKeys().then(setKeys).catch(() => {});
  }
  useEffect(load, []);

  async function handleCreate(mode) {
    setCreating(mode);
    setNewKey(null);
    try {
      const key = await api.createApiKey(mode);
      setNewKey(key);
      load();
    } catch (err) {
      alert(err.message);
    } finally {
      setCreating(null);
    }
  }

  async function handleRevoke(id) {
    if (!confirm("Revoke this key? Any integration using it will stop working immediately.")) return;
    await api.revokeApiKey(id);
    load();
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><KeyRound className="text-brand-600" /> Developers</h1>
        <p className="text-slate-500 text-sm mt-1">Test and live API keys, and the two endpoints you need to accept a payment.</p>
      </div>

      {newKey && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm">
          <p className="font-semibold text-amber-800">Copy this key now — it won't be shown again.</p>
          <div className="mt-2 flex items-center gap-2 font-mono bg-white border border-amber-200 rounded-lg px-3 py-2">
            <span className="truncate">{newKey.fullKey}</span>
            <CopyButton value={newKey.fullKey} />
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex gap-3">
          <button onClick={() => handleCreate("test")} disabled={creating}
            className="rounded-lg bg-slate-800 text-white px-4 py-2 text-sm font-semibold disabled:opacity-60">
            {creating === "test" ? "Creating…" : "Generate test key"}
          </button>
          <button onClick={() => handleCreate("live")} disabled={creating}
            className="rounded-lg bg-brand-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-60">
            {creating === "live" ? "Creating…" : "Generate live key"}
          </button>
        </div>

        <table className="w-full text-sm mt-2">
          <thead className="text-slate-500 text-left">
            <tr><th className="py-2 font-medium">Key</th><th className="py-2 font-medium">Mode</th><th className="py-2 font-medium">Created</th><th></th></tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id} className="border-t border-slate-100">
                <td className="py-2 font-mono">{k.key_prefix}••••••••</td>
                <td className="py-2 capitalize">{k.mode}</td>
                <td className="py-2 text-slate-400">{new Date(k.created_at).toLocaleDateString()}</td>
                <td className="py-2">
                  {k.is_active && (
                    <button onClick={() => handleRevoke(k.id)} className="text-red-600 hover:underline flex items-center gap-1 text-xs">
                      <Trash2 size={14} /> Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-sm">
        <h2 className="font-semibold text-slate-800">Quick start</h2>
        <div>
          <p className="font-medium mb-1">1. Initialize a transaction</p>
          <pre className="bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto text-xs">{`curl -X POST https://your-domain.com/api/transactions/initialize \\
  -H "Authorization: Bearer nx_test_xxxxxxxx" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"customer@example.com","amount":5000}'`}</pre>
          <p className="text-slate-500 mt-1">Amount is in pesewas (GH₵50.00 = 5000). Redirect the customer to the returned <code>authorizationUrl</code>.</p>
        </div>
        <div>
          <p className="font-medium mb-1">2. Verify a transaction</p>
          <pre className="bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto text-xs">{`curl https://your-domain.com/api/transactions/verify/{reference} \\
  -H "Authorization: Bearer nx_test_xxxxxxxx"`}</pre>
          <p className="text-slate-500 mt-1">Call this from your backend after the customer returns from checkout — never trust the redirect alone.</p>
        </div>
      </div>
    </div>
  );
}
