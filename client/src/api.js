const BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

function getToken() {
  return localStorage.getItem("nexus_token");
}

export function setToken(token) {
  if (token) localStorage.setItem("nexus_token", token);
  else localStorage.removeItem("nexus_token");
}

async function request(path, { method = "GET", body, isFormData = false, auth = true } = {}) {
  const headers = {};
  if (!isFormData) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json().catch(() => ({})) : null;

  if (!res.ok) {
    const message = data?.error?.message || `Request failed (${res.status})`;
    const error = new Error(message);
    error.code = data?.error?.code;
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  // Auth
  register: (payload) => request("/auth/register", { method: "POST", body: payload, auth: false }),
  login: (payload) => request("/auth/login", { method: "POST", body: payload, auth: false }),
  me: () => request("/auth/me"),
  requestPasswordReset: (email) => request("/auth/request-password-reset", { method: "POST", body: { email }, auth: false }),
  resetPassword: (payload) => request("/auth/reset-password", { method: "POST", body: payload, auth: false }),
  requestEmailVerification: () => request("/auth/request-email-verification", { method: "POST" }),
  verifyEmail: (payload) => request("/auth/verify-email", { method: "POST", body: payload, auth: false }),

  // Merchant / KYC
  getMyMerchant: () => request("/merchants/me"),
  updateKyc: (payload) => request("/merchants/me/kyc", { method: "PATCH", body: payload }),
  uploadKycDocument: (file, docType) => {
    const form = new FormData();
    form.append("file", file);
    form.append("docType", docType);
    return request("/merchants/me/kyc/documents", { method: "POST", body: form, isFormData: true });
  },
  getReviewQueue: () => request("/merchants/review-queue"),
  listAllMerchants: (status) => request(`/merchants/all${status ? `?status=${status}` : ""}`),
  getMerchantDetail: (id) => request(`/merchants/${id}`),
  reviewMerchant: (id, payload) => request(`/merchants/${id}/review`, { method: "POST", body: payload }),

  // Transactions (dashboard)
  listTransactions: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/transactions${qs ? `?${qs}` : ""}`);
  },
  verifyTransactionPublic: (reference) => request(`/transactions/verify-public/${reference}`, { auth: false }),

  // Refunds
  listRefunds: () => request("/refunds"),
  createRefund: (payload) => request("/refunds", { method: "POST", body: payload }),

  // Payouts
  listPayouts: () => request("/payouts"),
  createPayout: (payload) => request("/payouts", { method: "POST", body: payload }),
  updatePayoutStatus: (id, payload) => request(`/payouts/${id}/status`, { method: "PATCH", body: payload }),
  adminGetMerchantPayouts: (merchantId) => request(`/payouts/admin/${merchantId}`),
  disbursePayout: (id) => request(`/payouts/${id}/disburse`, { method: "POST" }),
  finalizePayoutOtp: (id, otp) => request(`/payouts/${id}/finalize`, { method: "POST", body: { otp } }),

  // Meta
  getBanks: (type) => request(`/meta/banks?type=${type}`),

  // API keys
  listApiKeys: () => request("/api-keys"),
  createApiKey: (mode) => request("/api-keys", { method: "POST", body: { mode } }),
  revokeApiKey: (id) => request(`/api-keys/${id}`, { method: "DELETE" }),

  // Webhooks
  listWebhookEndpoints: () => request("/webhooks/endpoints"),
  createWebhookEndpoint: (url) => request("/webhooks/endpoints", { method: "POST", body: { url } }),
  listWebhookDeliveries: () => request("/webhooks/deliveries"),
  replayWebhookDelivery: (id) => request(`/webhooks/deliveries/${id}/replay`, { method: "POST" }),

  // Health
  health: () => request("/health", { auth: false }),
};
