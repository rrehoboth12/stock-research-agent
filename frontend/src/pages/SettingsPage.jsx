import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useResearch } from "../context/ResearchContext";

const PLAYFAIR_STYLE = { fontFamily: '"Playfair Display", Georgia, serif' };
const STORAGE_KEY = "research_app_settings_v1";

const DEFAULT_SETTINGS = {
  displayName: "Research Analyst",
  email: "",
  roleTitle: "Equity Research Associate",
  defaultMarket: "NSE",
  defaultTicker: "RELIANCE",
  defaultPeriod: "6 Months",
  riskTolerance: "Moderate",
  maxRetries: 2,
  autoFlagConflicts: true,
  staleDataDays: 30,
};

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const researchCtx = useResearch ? useResearch() : null;

  const [form, setForm] = useState(() => {
    const saved = loadSavedSettings();
    return {
      ...saved,
      defaultMarket: researchCtx?.selectedMarket || saved.defaultMarket,
      defaultTicker: researchCtx?.selectedTicker || saved.defaultTicker,
    };
  });

  const [savedBanner, setSavedBanner] = useState("");

  useEffect(() => {
    if (!savedBanner) return;
    const t = setTimeout(() => setSavedBanner(""), 3000);
    return () => clearTimeout(t);
  }, [savedBanner]);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = (e) => {
    e.preventDefault();
    const cleaned = {
      ...form,
      defaultTicker: (form.defaultTicker || "RELIANCE").trim().toUpperCase(),
      maxRetries: Math.min(5, Math.max(0, Number(form.maxRetries) || 0)),
      staleDataDays: Math.min(365, Math.max(1, Number(form.staleDataDays) || 30)),
    };
    setForm(cleaned);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));

    if (typeof researchCtx?.setSelectedMarket === "function") {
      researchCtx.setSelectedMarket(cleaned.defaultMarket);
    }
    if (typeof researchCtx?.setSelectedTicker === "function") {
      researchCtx.setSelectedTicker(cleaned.defaultTicker);
    }

    setSavedBanner("Profile and research preferences saved.");
  };

  const handleReset = () => {
    setForm(DEFAULT_SETTINGS);
    localStorage.removeItem(STORAGE_KEY);
    setSavedBanner("Reset settings to defaults.");
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("access_token");
    navigate("/login", { replace: true });
  };

  return (
    <div style={PLAYFAIR_STYLE} className="space-y-6 text-[#E0E1EE]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-[#E6C27A]">
            Account & Workspace Preferences
          </span>
          <h1
            style={PLAYFAIR_STYLE}
            className="text-2xl md:text-3xl font-semibold text-[#F5D793] mt-0.5"
          >
            Settings & Profile
          </h1>
          <p className="text-sm text-[#E0E1EE]/70 mt-1">
            Manage your analyst profile, default exchange/ticker, risk tolerance, and agent retry rules.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/dashboard")}
          className="px-3.5 py-1.5 rounded-xl bg-[#121432] hover:bg-[#1A1E47] border border-[#E6C27A]/30 text-xs text-[#F5D793]"
        >
          ← Back to Dashboard
        </button>
      </div>

      {savedBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-xs text-emerald-200">
          {savedBanner}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Profile Section */}
        <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-4">
          <div className="flex items-center justify-between border-b border-[#1E224A] pb-3">
            <div>
              <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                Analyst Profile
              </h2>
              <p className="text-xs text-[#E0E1EE]/65">
                Shown on your research workspace and exported reports.
              </p>
            </div>
            <div className="h-10 w-10 rounded-full bg-[#121432] border border-[#E6C27A]/50 flex items-center justify-center font-mono text-sm font-semibold text-[#F5D793]">
              {(form.displayName || "RA").slice(0, 2).toUpperCase()}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Display Name
              </label>
              <input
                id="prof-name"
                type="text"
                value={form.displayName}
                onChange={(e) => updateField("displayName", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] text-xs text-white"
                placeholder="Your name"
              />
            </div>

            <div>
              <label htmlFor="prof-email" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Email Address
              </label>
              <input
                id="prof-email"
                type="email"
                value={form.email}
                onChange={(e) => updateField("email", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] text-xs text-white"
                placeholder="analyst@example.com"
              />
            </div>

            <div>
              <label htmlFor="prof-role" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Role / Focus
              </label>
              <input
                id="prof-role"
                type="text"
                value={form.roleTitle}
                onChange={(e) => updateField("roleTitle", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] text-xs text-white"
                placeholder="Equity Research Associate"
              />
            </div>
          </div>
        </section>

        {/* Research & Supervisor Settings */}
        <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-4">
          <div className="border-b border-[#1E224A] pb-3">
            <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
              Research & Agent Defaults
            </h2>
            <p className="text-xs text-[#E0E1EE]/65">
              Default parameters used across Stock Research, Risk Analysis, and Supervisor orchestration.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="set-market" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Default Market
              </label>
              <select
                id="set-market"
                value={form.defaultMarket}
                onChange={(e) => updateField("defaultMarket", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
              >
                <option value="NSE">NSE</option>
                <option value="BSE">BSE</option>
                <option value="NASDAQ">NASDAQ</option>
                <option value="NYSE">NYSE</option>
              </select>
            </div>

            <div>
              <label htmlFor="set-ticker" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Default Ticker
              </label>
              <input
                id="set-ticker"
                type="text"
                value={form.defaultTicker}
                onChange={(e) => updateField("defaultTicker", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
                placeholder="RELIANCE"
              />
            </div>

            <div>
              <label htmlFor="set-period" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Default Lookback Period
              </label>
              <select
                id="set-period"
                value={form.defaultPeriod}
                onChange={(e) => updateField("defaultPeriod", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
              >
                <option value="1 Month">1 Month</option>
                <option value="3 Months">3 Months</option>
                <option value="6 Months">6 Months</option>
                <option value="1 Year">1 Year</option>
                <option value="2 Years">2 Years</option>
              </select>
            </div>

            <div>
              <label htmlFor="set-risk" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Risk Tolerance
              </label>
              <select
                id="set-risk"
                value={form.riskTolerance}
                onChange={(e) => updateField("riskTolerance", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
              >
                <option value="Conservative">Conservative</option>
                <option value="Moderate">Moderate</option>
                <option value="Aggressive">Aggressive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
            <div>
              <label htmlFor="set-retries" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Supervisor Max Retries (0–5)
              </label>
              <input
                id="set-retries"
                type="number"
                min="0"
                max="5"
                value={form.maxRetries}
                onChange={(e) => updateField("maxRetries", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
              />
            </div>

            <div>
              <label htmlFor="set-stale" className="block text-xs text-[#E0E1EE]/75 mb-1">
                Stale Data Threshold (Days)
              </label>
              <input
                id="set-stale"
                type="number"
                min="1"
                max="365"
                value={form.staleDataDays}
                onChange={(e) => updateField("staleDataDays", e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
              />
            </div>

            <div className="flex items-end">
              <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#06071A] border border-[#242958] text-xs cursor-pointer w-full">
                <input
                  type="checkbox"
                  checked={Boolean(form.autoFlagConflicts)}
                  onChange={(e) => updateField("autoFlagConflicts", e.target.checked)}
                  className="accent-[#E6C27A]"
                />
                <span>Highlight cross-agent conflicts automatically</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 rounded-xl bg-[#121432] hover:bg-[#1A1E47] border border-[#242958] text-xs text-[#E0E1EE]"
            >
              Reset Defaults
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-[#E6C27A] text-[#06071A] font-semibold text-xs"
            >
              Save Changes
            </button>
          </div>
        </section>
      </form>

      {/* Session & Account Actions */}
      <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 style={PLAYFAIR_STYLE} className="text-base font-semibold text-[#F5D793]">
            Session & Authentication
          </h2>
          <p className="text-xs text-[#E0E1EE]/65 mt-0.5">
            Sign out of your current workspace session and clear local auth tokens.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="px-4 py-2 rounded-xl bg-rose-950/70 hover:bg-rose-900/70 border border-rose-500/40 text-xs font-semibold text-rose-200"
        >
          Sign Out
        </button>
      </section>
    </div>
  );
}