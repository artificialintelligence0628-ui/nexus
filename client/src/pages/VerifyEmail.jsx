import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle } from "lucide-react";
import { api } from "../api.js";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const uid = searchParams.get("uid");
  const token = searchParams.get("token");
  const [status, setStatus] = useState("verifying"); // 'verifying' | 'success' | 'error'
  const [error, setError] = useState("");

  useEffect(() => {
    if (!uid || !token) {
      setStatus("error");
      setError("This verification link is missing required information.");
      return;
    }
    api.verifyEmail({ userId: uid, token })
      .then(() => setStatus("success"))
      .catch((err) => {
        setStatus("error");
        setError(err.message);
      });
  }, [uid, token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center">
        <h1 className="text-xl font-bold text-brand-600 mb-4">Nexus</h1>
        {status === "verifying" && <p className="text-sm text-slate-500">Verifying your email…</p>}
        {status === "success" && (
          <div className="space-y-2">
            <CheckCircle2 className="mx-auto text-brand-600" size={32} />
            <p className="text-sm text-slate-700">Your email is verified.</p>
          </div>
        )}
        {status === "error" && (
          <div className="space-y-2">
            <XCircle className="mx-auto text-red-600" size={32} />
            <p className="text-sm text-red-600">{error}</p>
          </div>
        )}
        <Link to="/dashboard" className="text-brand-600 font-medium text-sm mt-4 inline-block">Go to dashboard</Link>
      </div>
    </div>
  );
}
