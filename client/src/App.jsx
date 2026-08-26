import { Routes, Route, Navigate } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Layout from "./components/Layout.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import CheckoutCallback from "./pages/CheckoutCallback.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Transactions from "./pages/Transactions.jsx";
import Payouts from "./pages/Payouts.jsx";
import Developers from "./pages/Developers.jsx";
import Webhooks from "./pages/Webhooks.jsx";
import Onboarding from "./pages/Onboarding.jsx";
import AdminQueue from "./pages/AdminQueue.jsx";
import AdminMerchantDetail from "./pages/AdminMerchantDetail.jsx";
import AdminPayouts from "./pages/AdminPayouts.jsx";

function DashboardShell({ children }) {
  return (
    <ProtectedRoute>
      <Layout>{children}</Layout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/checkout/callback" element={<CheckoutCallback />} />

      <Route path="/dashboard" element={<DashboardShell><Dashboard /></DashboardShell>} />
      <Route path="/dashboard/transactions" element={<DashboardShell><Transactions /></DashboardShell>} />
      <Route path="/dashboard/payouts" element={<DashboardShell><Payouts /></DashboardShell>} />
      <Route path="/dashboard/developers" element={<DashboardShell><Developers /></DashboardShell>} />
      <Route path="/dashboard/webhooks" element={<DashboardShell><Webhooks /></DashboardShell>} />
      <Route path="/dashboard/onboarding" element={<DashboardShell><Onboarding /></DashboardShell>} />
      <Route path="/dashboard/admin" element={<DashboardShell><AdminQueue /></DashboardShell>} />
      <Route path="/dashboard/admin/payouts" element={<DashboardShell><AdminPayouts /></DashboardShell>} />
      <Route path="/dashboard/admin/:id" element={<DashboardShell><AdminMerchantDetail /></DashboardShell>} />

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
