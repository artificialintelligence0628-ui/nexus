import { useState } from "react";
import { Copy, Check } from "lucide-react";

// Small reusable "copy to clipboard" button with visible confirmation —
// used anywhere we show a one-time secret (API key, webhook signing
// secret) so it's obvious the copy actually worked.
export default function CopyButton({ value, className = "" }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API can fail (e.g. insecure context) — fail quietly,
      // the value is still visible on screen to select manually.
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${copied ? "text-brand-600" : "text-slate-500 hover:text-slate-700"} ${className}`}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}
