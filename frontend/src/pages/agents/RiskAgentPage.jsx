import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useResearch } from "../../context/ResearchContext";

const PLAYFAIR_STYLE = { fontFamily: '"Playfair Display", Georgia, serif' };
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

function riskBadgeClass(level) {
  const l = String(level || "").toLowerCase();
  if (l.includes("high")) return "bg-rose-950/70 text-rose-300 border-rose-500/40";
  if (l.includes("low")) return "bg-emerald-950/70 text-emerald-300 border-emerald-500/40";
  return "bg-amber-950/70 text-amber-300 border-amber-400/40";
}

function severityBadgeClass(sev) {
  const s = String(sev || "").toLowerCase();
  if (s.includes("high")) return "bg-rose-950/70 text-rose-300 border-rose-500/40";
  if (s.includes("low")) return "bg-emerald-950/70 text-emerald-300 border-emerald-500/40";
  return "bg-[#121432] text-[#F5D793] border-[#E6C27A]/35";
}

function ScenarioSvgChart({ series = [], currencyPrefix = "" }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!Array.isArray(series) || series.length < 2) {
    return (
      <div className="p-4 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs text-[#E0E1EE]/65">
        Run a research task for this stock to generate multi-path price trajectories.
      </div>
    );
  }

  const width = 760;
  const height = 240;
  const padLeft = 56;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allVals = series.flatMap((d) =>
    [d.bull, d.base, d.oscillating, d.bear].filter((v) => typeof v === "number" && Number.isFinite(v))
  );
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = maxVal - minVal || 1;
  const yMin = minVal - span * 0.08;
  const yMax = maxVal + span * 0.08;

  const xPos = (i) => padLeft + (i / Math.max(1, series.length - 1)) * plotW;
  const yPos = (v) => padTop + (1 - (v - yMin) / (yMax - yMin || 1)) * plotH;

  const buildPath = (key) =>
    series
      .map((pt, i) => {
        const val = typeof pt[key] === "number" ? pt[key] : yMin;
        return `${i === 0 ? "M" : "L"} ${xPos(i).toFixed(1)} ${yPos(val).toFixed(1)}`;
      })
      .join(" ");

  const yTicks = [0, 0.5, 1].map((t) => {
    const val = yMin + t * (yMax - yMin);
    return { val, y: yPos(val) };
  });

  const hovered = hoverIdx != null ? series[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <span className="w-3 h-0.5 bg-emerald-400 inline-block" /> Bullish Growth
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#F5D793]">
            <span className="w-3 h-0.5 bg-[#F5D793] inline-block" /> Base Consolidation
          </span>
          <span className="inline-flex items-center gap-1.5 text-violet-300">
            <span className="w-3 h-0.5 bg-violet-400 inline-block" /> Oscillating
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-300">
            <span className="w-3 h-0.5 bg-rose-400 inline-block" /> Downward Plummet
          </span>
        </div>
        {hovered && (
          <span className="text-[#E0E1EE]/80">
            {hovered.day}: Bull {currencyPrefix}
            {hovered.bull} | Base {currencyPrefix}
            {hovered.base} | Bear {currencyPrefix}
            {hovered.bear}
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto rounded-xl bg-[#06071A] border border-[#1E224A] p-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-60 min-w-[520px]">
          {yTicks.map((tk, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tk.y}
                x2={width - padRight}
                y2={tk.y}
                stroke="#1E224A"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={tk.y + 4}
                textAnchor="end"
                fill="#9CA3AF"
                fontSize="10"
                fontFamily="monospace"
              >
                {tk.val.toFixed(0)}
              </text>
            </g>
          ))}

          <path d={buildPath("bull")} fill="none" stroke="#34D399" strokeWidth="2.2" />
          <path d={buildPath("base")} fill="none" stroke="#F5D793" strokeWidth="2" />
          <path
            d={buildPath("oscillating")}
            fill="none"
            stroke="#A78BFA"
            strokeWidth="1.8"
            strokeDasharray="4 3"
          />
          <path d={buildPath("bear")} fill="none" stroke="#FB7185" strokeWidth="2.2" />

          {series.map((pt, i) => {
            const cx = xPos(i);
            const showLabel = i === 0 || i === series.length - 1 || i % 3 === 0;
            return (
              <g
                key={pt.day || i}
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              >
                <rect
                  x={cx - plotW / series.length / 2}
                  y={padTop}
                  width={Math.max(8, plotW / series.length)}
                  height={plotH}
                  fill="transparent"
                />
                {showLabel && (
                  <text
                    x={cx}
                    y={height - 8}
                    textAnchor="middle"
                    fill="#9CA3AF"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {pt.day}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export default function RiskAgentPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    activeTaskId,
    tasksHistory,
    selectedTicker,
    selectedMarket,
    activeReport,
    selectTask,
    loadTasksHistory,
  } = useResearch();

  const [capitalInput, setCapitalInput] = useState(100000);
  const [liveRiskFallback, setLiveRiskFallback] = useState(null);
  const [watchlistRisks, setWatchlistRisks] = useState([]);
  const [loadingWatchlist, setLoadingWatchlist] = useState(false);

  useEffect(() => {
    loadTasksHistory?.();
  }, [loadTasksHistory]);

  useEffect(() => {
    const urlTaskId = searchParams.get("taskId");
    if (urlTaskId && urlTaskId !== String(activeTaskId || "")) {
      selectTask?.(urlTaskId);
    }
  }, [searchParams, activeTaskId, selectTask]);

  useEffect(() => {
    setLiveRiskFallback(null);
  }, [activeTaskId, selectedTicker, selectedMarket]);

  const reportObj = useMemo(() => {
    if (!activeReport) return null;
    return activeReport.report || activeReport;
  }, [activeReport]);

  const companyName = reportObj?.company_name || selectedTicker || "Target Stock";
  const symbol = reportObj?.symbol || selectedTicker || "—";
  const market = reportObj?.market || selectedMarket || "NSE";
  const currencyPrefix = market === "NSE" || market === "BSE" ? "₹" : "$";

  useEffect(() => {
    const existing = reportObj?.risk_details;
    if (!symbol || symbol === "—" || (existing && existing.scenarios)) return;

    let cancelled = false;
    fetch(
      `${API_BASE}/api/agents/risk/${encodeURIComponent(symbol)}?market=${encodeURIComponent(market)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && data.risk_level) {
          setLiveRiskFallback(data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [reportObj, symbol, market]);

  const riskDetails = useMemo(() => {
    if (reportObj?.risk_details && reportObj.risk_details.scenarios) {
      return reportObj.risk_details;
    }
    return liveRiskFallback || reportObj?.risk_details || {};
  }, [reportObj, liveRiskFallback]);

  const taskOptions = Array.isArray(tasksHistory) ? tasksHistory : [];

  const uniquePortfolioTickers = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const t of taskOptions) {
      const sym = String(t.ticker || t.symbol || "").trim().toUpperCase();
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      list.push({
        taskId: t.task_id || t.id,
        ticker: sym,
        market: t.market || "NSE",
      });
      if (list.length >= 6) break;
    }
    return list;
  }, [taskOptions]);

  const handleCompareWatchlist = async () => {
    if (uniquePortfolioTickers.length === 0) return;
    setLoadingWatchlist(true);
    try {
      const results = await Promise.all(
        uniquePortfolioTickers.map(async (item) => {
          const res = await fetch(
            `${API_BASE}/api/agents/risk/${encodeURIComponent(item.ticker)}?market=${encodeURIComponent(
              item.market
            )}`
          );
          if (!res.ok) return null;
          const data = await res.json();
          return { ...item, ...data };
        })
      );
      setWatchlistRisks(results.filter(Boolean));
    } catch {
      // ignore network error
    } finally {
      setLoadingWatchlist(false);
    }
  };

  const riskLevel = riskDetails.risk_level || "Moderate";
  const riskScore = riskDetails.risk_score ?? "—";
  const volPct = riskDetails.volatility_percent;
  const maxDdPct = riskDetails.max_drawdown_percent;
  const mddInfo = riskDetails.drawdown_details || {};
  const riskFactors = Array.isArray(riskDetails.risk_factors) ? riskDetails.risk_factors : [];
  const conflicts = Array.isArray(riskDetails.conflicting_findings)
    ? riskDetails.conflicting_findings
    : [];
  const outdatedData = Array.isArray(riskDetails.outdated_data) ? riskDetails.outdated_data : [];
  const missingData = Array.isArray(riskDetails.missing_data) ? riskDetails.missing_data : [];
  const scenarios = riskDetails.scenarios || {};
  const scenarioSeries = Array.isArray(riskDetails.scenario_series)
    ? riskDetails.scenario_series
    : [];
  const uncertaintyNotes = Array.isArray(riskDetails.uncertainty_notes)
    ? riskDetails.uncertainty_notes
    : [];

  const payoffBounds = useMemo(() => {
    const cap = Math.max(0, Number(capitalInput) || 0);
    const bullPct = Number(scenarios?.bull_case?.estimated_move_pct ?? 12);
    const bearPct = Number(scenarios?.bear_case?.estimated_move_pct ?? -15);
    const histDdPct = typeof maxDdPct === "number" ? -Math.abs(maxDdPct) : bearPct;
    const worstPct = Math.min(bearPct, histDdPct);

    const maxGain = (cap * bullPct) / 100;
    const maxLoss = (cap * worstPct) / 100;

    return {
      cap,
      bullPct,
      worstPct,
      maxValue: cap + maxGain,
      minValue: Math.max(0, cap + maxLoss),
      maxGain,
      maxLoss,
    };
  }, [capitalInput, scenarios, maxDdPct]);

  return (
    <div style={PLAYFAIR_STYLE} className="space-y-6 text-[#E0E1EE]">
      {/* Header & Task Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-[#E6C27A]">
            Agent Workspace • Downside, Drawdown & Cross-Agent Audit
          </span>
          <h1
            style={PLAYFAIR_STYLE}
            className="text-2xl md:text-3xl font-semibold text-[#F5D793] mt-0.5"
          >
            Risk & Scenario Analysis Agent
          </h1>
          <p className="text-sm text-[#E0E1EE]/70 mt-1">
            {companyName} <span className="font-mono text-[#E6C27A]">({symbol})</span> • {market}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {taskOptions.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="risk-task-select" className="text-xs text-[#E0E1EE]/70">
                Task:
              </label>
              <select
                id="risk-task-select"
                value={activeTaskId || ""}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    selectTask?.(nextId);
                    navigate(`/agents/risk?taskId=${encodeURIComponent(nextId)}`, {
                      replace: true,
                    });
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-[#0E1029] border border-[#242958] text-xs font-mono text-[#F5D793] focus:outline-none focus:border-[#E6C27A]"
              >
                {taskOptions.map((t, i) => {
                  const id = t.task_id || t.id;
                  const labelSym = t.ticker || t.symbol || "";
                  return (
                    <option key={`${id}-${i}`} value={id}>
                      #{id} {labelSym ? `• ${labelSym}` : ""} {t.status ? `(${t.status})` : ""}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => navigate("/research")}
            className="px-3.5 py-1.5 rounded-xl bg-[#121432] hover:bg-[#1A1E47] border border-[#E6C27A]/30 text-xs text-[#F5D793]"
          >
            ← Stock Research
          </button>
        </div>
      </div>

      {/* Cross-Agent Conflict Alert Banner */}
      {conflicts.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#121432] border border-amber-400/45 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono font-semibold uppercase tracking-wider text-amber-300">
              ⚠ Cross-Agent Conflicting Findings Detected ({conflicts.length})
            </span>
            <span className="text-[11px] font-mono text-[#E0E1EE]/65">
              Synthesizing disagreements across Fundamental, Technical & News Agents
            </span>
          </div>
          <div className="space-y-2">
            {conflicts.map((c, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs space-y-1"
              >
                <div className="font-mono text-[11px] text-[#E6C27A]">
                  {typeof c === "string" ? "Agent Disagreement" : c.agents}
                </div>
                <div className="font-semibold text-white">
                  {typeof c === "string" ? c : c.finding}
                </div>
                {c?.implication && (
                  <div className="text-[11px] text-[#E0E1EE]/75">
                    <strong>Risk Implication:</strong> {c.implication}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-1">
          <span className="text-xs text-[#E0E1EE]/60">Composite Risk Score</span>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-2xl font-semibold text-[#F5D793]">
              {riskScore}/100
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono border ${riskBadgeClass(
                riskLevel
              )}`}
            >
              {riskLevel}
            </span>
          </div>
          <span className="text-[11px] text-[#E0E1EE]/60">
            Tolerance: {riskDetails.user_risk_tolerance || "Moderate"}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-1">
          <span className="text-xs text-[#E0E1EE]/60">Maximum Drawdown (MDD)</span>
          <div className="font-mono text-2xl font-semibold text-rose-300">
            {typeof maxDdPct === "number" ? `-${maxDdPct.toFixed(2)}%` : "N/A"}
          </div>
          <span className="text-[11px] font-mono text-[#E0E1EE]/60 block truncate">
            {mddInfo.peak_price && mddInfo.trough_price
              ? `Peak ${mddInfo.peak_price} → Trough ${mddInfo.trough_price}`
              : "Peak-to-trough decline"}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-1">
          <span className="text-xs text-[#E0E1EE]/60">Annualized Volatility</span>
          <div className="font-mono text-2xl font-semibold text-[#F5D793]">
            {typeof volPct === "number" ? `${volPct.toFixed(2)}%` : "N/A"}
          </div>
          <span className="text-[11px] font-mono text-[#E0E1EE]/60 uppercase">
            Regime: {riskDetails.stability || "Moderate"}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-1">
          <span className="text-xs text-[#E0E1EE]/60">Data Freshness & Audit</span>
          <div className="font-mono text-2xl font-semibold text-[#F5D793]">
            {outdatedData.length === 0 && missingData.length === 0
              ? "Verified"
              : `${outdatedData.length + missingData.length} Flag(s)`}
          </div>
          <span className="text-[11px] text-[#E0E1EE]/60">
            {outdatedData.length} stale (&gt;30d) • {missingData.length} missing
          </span>
        </div>
      </div>

      {/* Capital Downside / Upside Calculator + Formula Box */}
      <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
              Capital Exposure: Minimum Return / Max Loss vs. Upside Bounds
            </h2>
            <p className="text-xs text-[#E0E1EE]/65 mt-0.5">
              Formula:{" "}
              <span className="font-mono text-[#E6C27A]">
                {mddInfo.formula || "MDD = ((Peak Price - Trough Price) / Peak Price) × 100%"}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="risk-capital-input" className="text-xs text-[#E0E1EE]/75">
              Invested Capital ({currencyPrefix}):
            </label>
            <input
              id="risk-capital-input"
              type="number"
              min="0"
              step="1000"
              value={capitalInput}
              onChange={(e) => setCapitalInput(e.target.value)}
              className="w-36 px-3 py-1.5 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793] focus:outline-none focus:border-[#E6C27A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#06071A] border border-rose-500/35 space-y-1">
            <span className="text-xs text-rose-300/80">Worst-Case Downside / Max Loss</span>
            <div className="font-mono text-xl font-semibold text-rose-300">
              {currencyPrefix}
              {payoffBounds.minValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[11px] font-mono text-rose-300/75">
              {payoffBounds.worstPct.toFixed(2)}% ({currencyPrefix}
              {Math.abs(payoffBounds.maxLoss).toLocaleString(undefined, {
                maximumFractionDigits: 0,
              })}{" "}
              loss)
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#06071A] border border-[#1E224A] space-y-1">
            <span className="text-xs text-[#E0E1EE]/65">Base Consolidation Value</span>
            <div className="font-mono text-xl font-semibold text-[#F5D793]">
              {currencyPrefix}
              {(
                payoffBounds.cap *
                (1 + Number(scenarios?.base_case?.estimated_move_pct ?? 2) / 100)
              ).toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[11px] font-mono text-[#E0E1EE]/60">
              Est. {Number(scenarios?.base_case?.estimated_move_pct ?? 2) >= 0 ? "+" : ""}
              {Number(scenarios?.base_case?.estimated_move_pct ?? 2).toFixed(2)}% range-bound
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#06071A] border border-emerald-500/35 space-y-1">
            <span className="text-xs text-emerald-300/80">Bullish Upside Potential</span>
            <div className="font-mono text-xl font-semibold text-emerald-300">
              {currencyPrefix}
              {payoffBounds.maxValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
            <span className="text-[11px] font-mono text-emerald-300/75">
              +{payoffBounds.bullPct.toFixed(2)}% (+{currencyPrefix}
              {payoffBounds.maxGain.toLocaleString(undefined, { maximumFractionDigits: 0 })} gain)
            </span>
          </div>
        </div>
      </div>

      {/* Alternative Scenarios Chart */}
      <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-4">
        <div>
          <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
            Alternative Scenario Trajectories (14-Day Stress Projection)
          </h2>
          <p className="text-xs text-[#E0E1EE]/65 mt-0.5">
            Compares primary growth path against an adverse downward plummet and high-volatility
            oscillating whipsaw.
          </p>
        </div>

        <ScenarioSvgChart series={scenarioSeries} currencyPrefix={currencyPrefix} />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {["bull_case", "base_case", "oscillating_case", "bear_case"].map((key) => {
            const sc = scenarios[key];
            if (!sc) return null;
            return (
              <div
                key={key}
                className="p-3.5 rounded-xl bg-[#06071A] border border-[#1E224A] space-y-1"
              >
                <div className="text-xs font-semibold text-[#F5D793]">{sc.label || key}</div>
                <div className="font-mono text-sm text-white">
                  {sc.target_price ? `${currencyPrefix}${sc.target_price}` : "—"}{" "}
                  <span className="text-xs text-[#E0E1EE]/65">
                    ({sc.estimated_move_pct >= 0 ? "+" : ""}
                    {sc.estimated_move_pct}%)
                  </span>
                </div>
                <p className="text-[11px] text-[#E0E1EE]/70 leading-relaxed">{sc.assumption}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Identified Risk Factors + Stale/Missing Data Audit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
          <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
            Identified Financial & Sector Risk Factors
          </h2>
          <div className="space-y-2.5">
            {riskFactors.map((rf, i) => {
              const isObj = typeof rf === "object" && rf !== null;
              return (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] flex items-start justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    {isObj && (
                      <span className="text-[11px] font-mono text-[#E6C27A]">{rf.category}</span>
                    )}
                    <p className="text-xs text-[#E0E1EE]/85 leading-relaxed">
                      {isObj ? rf.detail : String(rf)}
                    </p>
                  </div>
                  {isObj && rf.severity && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono border shrink-0 ${severityBadgeClass(
                        rf.severity
                      )}`}
                    >
                      {rf.severity}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
          <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
            Outdated (&gt;1 Month) &amp; Missing Information Audit
          </h2>

          {outdatedData.length === 0 && missingData.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#06071A] border border-emerald-500/30 text-xs text-emerald-300">
              All timestamps are within the 30-day freshness window and core agent fields are
              complete.
            </div>
          ) : (
            <div className="space-y-2">
              {outdatedData.map((item, idx) => (
                <div
                  key={`stale-${idx}`}
                  className="p-3 rounded-xl bg-[#06071A] border border-amber-400/40 text-xs space-y-0.5"
                >
                  <div className="font-mono text-[11px] text-amber-300">
                    STALE DATA ({item.age_days} days old • {item.timestamp})
                  </div>
                  <div className="text-[#E0E1EE]/85">{item.detail}</div>
                </div>
              ))}
              {missingData.map((msg, idx) => (
                <div
                  key={`miss-${idx}`}
                  className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs text-[#E0E1EE]/80"
                >
                  • {msg}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Multi-Company / Watchlist Risk Comparison */}
      <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
              Watchlist & Multi-Company Risk Comparison
            </h2>
            <p className="text-xs text-[#E0E1EE]/65">
              Compare volatility, maximum drawdown, and conflict counts across your researched
              companies in one view.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCompareWatchlist}
            disabled={loadingWatchlist || uniquePortfolioTickers.length === 0}
            className="px-4 py-2 rounded-xl bg-[#E6C27A] text-[#06071A] font-semibold text-xs disabled:opacity-50"
          >
            {loadingWatchlist
              ? "Evaluating Watchlist..."
              : `Compare ${uniquePortfolioTickers.length} Researched Stock(s)`}
          </button>
        </div>

        {watchlistRisks.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E224A] text-[#E6C27A] font-mono text-[11px]">
                  <th className="py-2 pr-4">Ticker</th>
                  <th className="py-2 pr-4">Risk Level</th>
                  <th className="py-2 pr-4">Volatility</th>
                  <th className="py-2 pr-4">Max Drawdown</th>
                  <th className="py-2 pr-4">Conflicts</th>
                  <th className="py-2">Stale Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E224A]/60 font-mono">
                {watchlistRisks.map((row) => (
                  <tr key={`${row.ticker}-${row.market}`}>
                    <td className="py-2.5 pr-4 text-white font-semibold">
                      {row.ticker} ({row.market})
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] border ${riskBadgeClass(
                          row.risk_level
                        )}`}
                      >
                        {row.risk_level} ({row.risk_score})
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      {typeof row.volatility_percent === "number"
                        ? `${row.volatility_percent.toFixed(2)}%`
                        : "N/A"}
                    </td>
                    <td className="py-2.5 pr-4 text-rose-300">
                      {typeof row.max_drawdown_percent === "number"
                        ? `-${row.max_drawdown_percent.toFixed(2)}%`
                        : "N/A"}
                    </td>
                    <td className="py-2.5 pr-4">{row.conflicting_findings?.length ?? 0}</td>
                    <td className="py-2.5">{row.outdated_data?.length ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Uncertainty & Limitations Guide */}
      <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
        <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
          Understanding Uncertainty & Model Limitations
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {uncertaintyNotes.map((note, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-[#06071A] border border-[#1E224A] space-y-1"
            >
              <div className="text-xs font-semibold text-[#E6C27A]">{note.term}</div>
              <p className="text-[11px] text-[#E0E1EE]/75 leading-relaxed">{note.explanation}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}