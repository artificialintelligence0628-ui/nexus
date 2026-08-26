import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, setToken } from "../api.js";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { token } = await api.login({ email, password });
      setToken(token);
      const me = await api.me();
      navigate(me.role === "super_admin" ? "/dashboard/admin" : "/dashboard");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-brand-gradient px-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow-2xl shadow-brand-900/20 border border-white/50 p-8">
        <img src="/logo.png" alt="Nexus" className="w-12 h-12 rounded-xl shadow-md mb-3" />
        <h1 className="text-xl font-bold text-slate-900 mb-1">Welcome back</h1>
        <p className="text-sm text-slate-500 mb-6">Log in to your merchant dashboard</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="email" required placeholder="Email" value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
          />
          <input
            type="password" required placeholder="Password" value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
          />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="text-right -mt-2">
            <Link to="/forgot-password" className="text-xs text-slate-400 hover:text-brand-600">Forgot password?</Link>
          </div>
          <button
            disabled={loading}
            className="w-full rounded-lg bg-brand-gradient-soft py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-500/30 hover:shadow-lg hover:shadow-brand-500/40 disabled:opacity-60"
          >
            {loading ? "Logging in…" : "Log in"}
          </button>
        </form>
        <p className="mt-4 text-sm text-slate-500">
          New here? <Link to="/register" className="text-brand-600 font-medium hover:text-brand-700">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
