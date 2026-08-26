import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, setToken } from "../api.js";

export default function Register() {
  const [form, setForm] = useState({
    businessName: "", businessType: "", contactEmail: "", contactPhone: "", ownerFullName: "", password: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { token } = await api.register(form);
      setToken(token);
      navigate("/dashboard/onboarding");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-brand-gradient px-4 py-10">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl shadow-brand-900/20 border border-white/50 p-8">
        <img src="/logo.png" alt="Nexus" className="w-12 h-12 rounded-xl shadow-md mb-3" />
        <h1 className="text-xl font-bold text-slate-900 mb-1">Create your account</h1>
        <p className="text-sm text-slate-500 mb-6">Start accepting payments in Ghana in minutes.</p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input required placeholder="Business name" value={form.businessName} onChange={update("businessName")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Business type (e.g. E-commerce)" value={form.businessType} onChange={update("businessType")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input required type="email" placeholder="Contact email" value={form.contactEmail} onChange={update("contactEmail")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Contact phone" value={form.contactPhone} onChange={update("contactPhone")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input required placeholder="Owner full name" value={form.ownerFullName} onChange={update("ownerFullName")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input required type="password" placeholder="Password (min 8 characters)" value={form.password} onChange={update("password")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button disabled={loading}
            className="w-full rounded-lg bg-brand-gradient-soft py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-500/30 hover:shadow-lg hover:shadow-brand-500/40 disabled:opacity-60">
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="mt-4 text-sm text-slate-500">
          Already have an account? <Link to="/login" className="text-brand-600 font-medium hover:text-brand-700">Log in</Link>
        </p>
      </div>
    </div>
  );
}
