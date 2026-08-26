import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle, Clock } from "lucide-react";
import { api } from "../api.js";

// This is where Paystack redirects the CUSTOMER (not a merchant, not
// logged in) after they complete — or abandon — a hosted checkout
// payment. See routes/transactions.js: callbackUrl is built as
// `${APP_BASE_URL}/checkout/callback?reference=...`. Without this page,
// a customer who just successfully paid would hit the SPA's catch-all
// route and get bounced to a login screen with zero confirmation their
// payment worked — which is exactly what was happening before this page
// existed.
//
// This intentionally does NOT use the merchant dashboard Layout — the
// person looking at this page is a customer, not a logged-in merchant.

const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 15; // ~30 seconds — covers the case where the webhook/verify hasn't landed yet

export default function CheckoutCallback() {
  const [searchParams] = useSearchParams();
  const reference = searchParams.get("reference");
  const [status, setStatus] = useState("checking"); // 'checking' | 'success' | 'failed' | 'pending' | 'error'

  useEffect(() => {
    if (!reference) {
      setStatus("error");
      return;
    }

    let cancelled = false;
    let pollCount = 0;

    async function poll() {
      try {
        const result = await api.verifyTransactionPublic(reference);
        if (cancelled) return;

        if (result.status === "success" || result.status === "failed" || result.status === "abandoned") {
          setStatus(result.status === "success" ? "success" : "failed");
          return;
        }

        // Still pending — Paystack's own verify call inside our backend
        // may just need another moment. Poll a few times before settling
        // on "pending" so we don't flash a wrong status.
        pollCount += 1;
        if (pollCount < MAX_POLLS) {
          setTimeout(poll, POLL_INTERVAL_MS);
        } else {
          setStatus("pending");
        }
      } catch {
        if (!cancelled) setStatus("error");
      }
    }

    poll();
    return () => { cancelled = true; };
  }, [reference]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center">
        {status === "checking" && (
          <>
            <Clock className="mx-auto text-slate-400 animate-pulse" size={32} />
            <p className="text-sm text-slate-500 mt-3">Confirming your payment…</p>
          </>
        )}
        {status === "success" && (
          <>
            <CheckCircle2 className="mx-auto text-brand-600" size={32} />
            <p className="text-base font-semibold text-slate-800 mt-3">Payment successful</p>
            <p className="text-sm text-slate-500 mt-1">You can safely close this page now.</p>
          </>
        )}
        {status === "failed" && (
          <>
            <XCircle className="mx-auto text-red-600" size={32} />
            <p className="text-base font-semibold text-slate-800 mt-3">Payment didn't go through</p>
            <p className="text-sm text-slate-500 mt-1">Please try again, or contact the merchant if you were charged.</p>
          </>
        )}
        {status === "pending" && (
          <>
            <Clock className="mx-auto text-amber-500" size={32} />
            <p className="text-base font-semibold text-slate-800 mt-3">Still confirming…</p>
            <p className="text-sm text-slate-500 mt-1">This is taking longer than usual. If you completed the payment, it should confirm shortly — you don't need to try again.</p>
          </>
        )}
        {status === "error" && (
          <>
            <XCircle className="mx-auto text-red-600" size={32} />
            <p className="text-base font-semibold text-slate-800 mt-3">Couldn't confirm payment status</p>
            <p className="text-sm text-slate-500 mt-1">If you were charged, contact the merchant with your payment reference.</p>
          </>
        )}
        {reference && (
          <p className="text-xs text-slate-400 mt-4 font-mono">Reference: {reference}</p>
        )}
      </div>
    </div>
  );
}
