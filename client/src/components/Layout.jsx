import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { LayoutDashboard, Receipt, Banknote, KeyRound, Webhook, LogOut, ShieldCheck, Users } from "lucide-react";
import { api, setToken } from "../api.js";

const merchantNavItems = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/dashboard/transactions", label: "Transactions", icon: Receipt },
  { to: "/dashboard/payouts", label: "Payouts", icon: Banknote },
  { to: "/dashboard/developers", label: "Developers", icon: KeyRound },
  { to: "/dashboard/webhooks", label: "Webhooks", icon: Webhook },
  { to: "/dashboard/onboarding", label: "Business Profile", icon: ShieldCheck },
];

const adminNavItems = [
  { to: "/dashboard/admin", label: "Merchant Review", icon: Users },
  { to: "/dashboard/admin/payouts", label: "Payouts", icon: Banknote },
];

export default function Layout({ children }) {
  const navigate = useNavigate();
  const [role, setRole] = useState(null);

  useEffect(() => {
    api.me().then((u) => setRole(u.role)).catch(() => {});
  }, []);

  function handleLogout() {
    setToken(null);
    navigate("/login");
  }

  const navItems = role === "super_admin" ? adminNavItems : merchantNavItems;

  return (
    <div className="flex min-h-screen">
      <aside className="w-64 shrink-0 bg-brand-gradient flex flex-col shadow-xl">
        <div className="px-5 py-6 flex items-center gap-2.5">
          <img src="/logo.png" alt="" className="w-8 h-8 rounded-lg shadow-lg shrink-0" />
          <span className="text-lg font-bold text-white tracking-tight">Nexus</span>
        </div>
        <nav className="flex-1 px-3 space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/dashboard" || to === "/dashboard/admin"}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                  isActive
                    ? "bg-white/15 text-white shadow-inner backdrop-blur-sm"
                    : "text-blue-100/80 hover:bg-white/10 hover:text-white"
                }`
              }
            >
              <Icon size={18} />
              {label}
            </NavLink>
          ))}
        </nav>
        <button
          onClick={handleLogout}
          className="m-3 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-blue-100/80 hover:bg-white/10 hover:text-white"
        >
          <LogOut size={18} />
          Log out
        </button>
      </aside>
      <main className="flex-1 p-8 bg-slate-50">{children}</main>
    </div>
  );
}
