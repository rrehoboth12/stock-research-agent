import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useResearch } from "../../context/ResearchContext";

const PLAYFAIR_STYLE = { fontFamily: '"Playfair Display", Georgia, serif' };
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

const AI_DISCLAIMER =
  "This is an AI-generated summary based on available data. It is not a guaranteed prediction.";

const REPORT_SECTION_OPTIONS = [
  { key: "overview", label: "Company Overview", required: false },
  { key: "fundamental", label: "Fundamental Analysis", required: false },
  { key: "technical", label: "Technical Analysis", required: false },
  { key: "news", label: "News & Sentiment Summary (AI)", required: false },
  { key: "risk", label: "Risk Assessment", required: false },
  { key: "conflicts", label: "Conflicting Findings Across Agents", required: false },
  { key: "sources", label: "Supporting Source Links & Timestamps", required: true },
  { key: "limitations", label: "Data Limitations & Uncertainty Disclaimer", required: true },
];

function statusPillClass(status) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") return "bg-emerald-950/70 text-emerald-300 border-emerald-500/40";
  if (s === "unavailable" || s === "failed") {
    return "bg-rose-950/70 text-rose-300 border-rose-500/40";
  }
  return "bg-amber-950/70 text-amber-300 border-amber-400/40";
}

function dataTypePillClass(kind) {
  if (kind === "Factual Data") {
    return "bg-sky-950/70 text-sky-300 border-sky-500/40";
  }
  if (kind === "Calculated Metrics") {
    return "bg-indigo-950/70 text-indigo-300 border-indigo-500/40";
  }
  return "bg-amber-950/70 text-amber-200 border-amber-400/40";
}

function escapeHtml(str) {
  const amp = String.fromCharCode(38);
  const lt = String.fromCharCode(60);
  const gt = String.fromCharCode(62);
  const quot = String.fromCharCode(34);
  const apos = String.fromCharCode(39);

  return String(str ?? "")
    .split(amp).join(`${amp}amp;`)
    .split(lt).join(`${amp}lt;`)
    .split(gt).join(`${amp}gt;`)
    .split(quot).join(`${amp}quot;`)
    .split(apos).join(`${amp}#39;`);
}

function statusBadgeHtml(status) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") {
    return `<span class="badge badge-ok">${escapeHtml(status)}</span>`;
  }
  if (s === "unavailable" || s === "failed") {
    return `<span class="badge badge-err">${escapeHtml(status)}</span>`;
  }
  return `<span class="badge badge-warn">${escapeHtml(status || "Pending")}</span>`;
}

function findAgentRow(rows, key) {
  return rows.find((r) =>
    String(r.agent_key || r.agent || "").toLowerCase().includes(key)
  );
}

function getSourcesList(result) {
  const buckets = [
    result?.final_report?.sources,
    result?.final_report?.consolidated_report?.sources,
    result?.sources,
  ];

  const outputs = result?.agent_outputs;
  if (outputs && typeof outputs === "object") {
    Object.values(outputs).forEach((entry) => {
      if (Array.isArray(entry?.sources)) buckets.push(entry.sources);
      if (Array.isArray(entry?.citations)) buckets.push(entry.citations);
    });
  }

  if (Array.isArray(result?.structured_rows)) {
    result.structured_rows.forEach((row) => {
      if (Array.isArray(row?.sources)) buckets.push(row.sources);
      if (Array.isArray(row?.citations)) buckets.push(row.citations);
    });
  }

  const seen = new Set();
  const merged = [];
  buckets.forEach((list) => {
    if (!Array.isArray(list)) return;
    list.forEach((item) => {
      const key =
        typeof item === "string"
          ? item.trim()
          : `${item?.url || ""}::${item?.title || item?.name || ""}`;
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    });
  });

  return merged;
}

function normalizeSource(src, fallbackTimestamp) {
  if (typeof src === "string") {
    const isUrl = /^https?:\/\//i.test(src);
    return {
      title: src,
      url: isUrl ? src : "",
      kind: "Backend Citation",
      timestamp: fallbackTimestamp,
    };
  }
  return {
    title: src?.title || src?.name || src?.source || src?.url || "Source Reference",
    url: src?.url || "",
    kind: src?.kind || "Backend Citation",
    timestamp: src?.timestamp || src?.retrieved_at || fallbackTimestamp,
  };
}

function buildFallbackSources(result, ticker, market, generatedAt) {
  const upperTicker = String(ticker || "STOCK").toUpperCase();
  const upperMarket = String(market || "NSE").toUpperCase();
  const tracker = Array.isArray(result?.task_tracker) ? result.task_tracker : [];
  const steps = Array.isArray(result?.planned_steps) ? result.planned_steps : [];

  const exchangeRef =
    upperMarket === "BSE"
      ? {
          title: `BSE India Equity Quote & Filings (${upperTicker})`,
          url: "https://www.bseindia.com/",
          kind: "Exchange Portal (Derived)",
          timestamp: generatedAt,
        }
      : upperMarket === "NASDAQ" || upperMarket === "NYSE"
        ? {
            title: `SEC EDGAR / Exchange Filings (${upperTicker})`,
            url: "https://www.sec.gov/edgar/searchedgar/companysearch",
            kind: "Filing Portal (Derived)",
            timestamp: generatedAt,
          }
        : {
            title: `NSE India Equity Quote & Filings (${upperTicker})`,
            url: "https://www.nseindia.com/",
            kind: "Exchange Portal (Derived)",
            timestamp: generatedAt,
          };

  const symbolSuffix =
    upperMarket === "BSE" ? ".BO" : upperMarket === "NSE" ? ".NS" : "";
  const marketFeedRef = {
    title: `Market Data Feed Reference (${upperTicker}${symbolSuffix})`,
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(upperTicker + symbolSuffix)}`,
    kind: "Market Feed (Derived)",
    timestamp: generatedAt,
  };

  const agentRefs = tracker
    .filter((t) => String(t?.status || "").toLowerCase() === "completed")
    .map((t) => ({
      title: `Supervisor Pipeline — ${String(t.agent || "agent").toUpperCase()} (${t.attempts ?? 1} attempt)`,
      url: "",
      kind: "Internal Agent Log",
      timestamp: t.timestamp || generatedAt,
    }));

  const stepRefs =
    agentRefs.length > 0
      ? agentRefs
      : steps.map((s) => ({
          title: `Planned Step #${s.step}: ${s.title} (${s.assigned_agent})`,
          url: "",
          kind: "Workflow Plan",
          timestamp: generatedAt,
        }));

  return [exchangeRef, marketFeedRef, ...stepRefs];
}

function buildReportSections(result, ticker, market, period) {
  const rows = Array.isArray(result?.structured_rows) ? result.structured_rows : [];
  const consolidated = result?.final_report?.consolidated_report || {};
  const cio = consolidated.cio_synthesis || {};
  const generatedAt =
    result?.final_report?.generated_at ||
    consolidated.generated_at ||
    result?.generated_at ||
    new Date().toISOString();

  const overviewText =
    consolidated.company_overview ||
    result?.company_overview ||
    `${ticker} (${market}) is evaluated across a ${period} research window using the multi-agent pipeline. Detailed filing/profile paragraphs are pending backend enrichment; verify identity and exchange disclosures before acting.`;

  const fundamentalRow = findAgentRow(rows, "fundamental");
  const fundamentalText = fundamentalRow
    ? fundamentalRow.summary || fundamentalRow.key_findings || "No fundamental details returned."
    : "Fundamental analysis unavailable for this run.";

  const technicalRow = findAgentRow(rows, "technical");
  const technicalText = technicalRow
    ? technicalRow.summary || technicalRow.key_findings || "No technical details returned."
    : "Technical analysis unavailable for this run.";

  const newsRow = findAgentRow(rows, "news");
  const rawNewsText = newsRow ? newsRow.summary || newsRow.key_findings || "" : "";
  const baseNewsText = rawNewsText || "News & sentiment feed unavailable for this run.";
  const needsExpansion = rawNewsText.length > 0 && rawNewsText.length < 180 && !cio.summary;
  const newsText = needsExpansion
    ? `${baseNewsText} Expanded context: Short-form headline extraction alone does not capture multi-session market positioning, earnings revisions, or sector-wide liquidity shifts; review full filings and catalyst dates alongside this AI summary.`
    : baseNewsText;

  const riskRow = findAgentRow(rows, "risk");
  const riskText = riskRow
    ? riskRow.summary || riskRow.key_findings || "No risk assessment returned."
    : "Risk assessment unavailable for this run.";

  const rawSources = getSourcesList(result).map((s) => normalizeSource(s, generatedAt));
  const usedDerivedSources = rawSources.length === 0;
  const sources = usedDerivedSources
    ? buildFallbackSources(result, ticker, market, generatedAt)
    : rawSources;

  return {
    generatedAt,
    usedDerivedSources,
    overview: {
      title: "Company Overview",
      dataType: "Factual Data",
      body: overviewText,
      intent: result?.intent_summary || "",
      conviction: cio.conviction || "",
    },
    fundamental: {
      title: "Fundamental Analysis",
      dataType: "Factual Data",
      status: fundamentalRow?.status || "Unavailable",
      body: fundamentalText,
    },
    technical: {
      title: "Technical Analysis",
      dataType: "Calculated Metrics",
      status: technicalRow?.status || "Unavailable",
      body: technicalText,
    },
    news: {
      title: "News & Sentiment Summary",
      dataType: "AI-Generated Interpretation",
      status: newsRow?.status || "Unavailable",
      body: newsText,
      synthesis: cio.summary || "",
      expandedNote: needsExpansion,
    },
    risk: {
      title: "Risk Assessment",
      dataType: "Calculated Metrics",
      status: riskRow?.status || "Unavailable",
      body: riskText,
    },
    sources,
  };
}

function downloadSupervisorMarkdown(result, selectedSections) {
  const ticker = result.ticker || "STOCK";
  const market = result.market || "NSE";
  const period = result.period || "6 Months";
  const report = buildReportSections(result, ticker, market, period);
  const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];

  const md = [];
  md.push(`# ${ticker} (${market}) — AI Research Report`);
  md.push(`**Period:** ${period} | **Generated:** ${report.generatedAt}`);
  md.push("");

  if (selectedSections.overview) {
    md.push(`## 1. ${report.overview.title} *(${report.overview.dataType})*`);
    md.push(report.overview.body);
    if (report.overview.intent) md.push(`- **Intent:** ${report.overview.intent}`);
    if (report.overview.conviction) md.push(`- **Consolidated Stance:** ${report.overview.conviction}`);
    md.push("");
  }

  if (selectedSections.fundamental) {
    md.push(`## 2. ${report.fundamental.title} *(${report.fundamental.dataType})*`);
    md.push(`**Status:** ${report.fundamental.status}\n\n${report.fundamental.body}`);
    md.push("");
  }

  if (selectedSections.technical) {
    md.push(`## 3. ${report.technical.title} *(${report.technical.dataType})*`);
    md.push(`**Status:** ${report.technical.status}\n\n${report.technical.body}`);
    md.push("");
  }

  if (selectedSections.news) {
    md.push(`## 4. ${report.news.title} *(${report.news.dataType})*`);
    md.push(`> *${AI_DISCLAIMER}*`);
    md.push("");
    md.push(`**Status:** ${report.news.status}\n\n${report.news.body}`);
    if (report.news.synthesis) {
      md.push("");
      md.push(`**Consolidated AI Synthesis:** ${report.news.synthesis}`);
    }
    md.push("");
  }

  if (selectedSections.risk) {
    md.push(`## 5. ${report.risk.title} *(${report.risk.dataType})*`);
    md.push(`**Status:** ${report.risk.status}\n\n${report.risk.body}`);
    md.push("");
  }

  if (selectedSections.conflicts) {
    md.push(`## 6. Conflicting Findings Across Agents (${conflicts.length})`);
    if (conflicts.length === 0) {
      md.push("No cross-agent conflicts detected.");
    } else {
      conflicts.forEach((c) => {
        if (typeof c === "string") {
          md.push(`- ${c}`);
        } else {
          md.push(`- **${c.agents || "Agent Conflict"}:** ${c.finding || ""}`);
        }
      });
    }
    md.push("");
  }

  // Always included regardless of user selection
  md.push("## Supporting Source Links & Timestamps *(Required)*");
  md.push(`- **Report Timestamp:** ${report.generatedAt}`);
  if (report.usedDerivedSources) {
    md.push(
      "- *Note: Backend did not attach direct citation URLs for this run; derived exchange, market feed, and pipeline references are listed below.*"
    );
  }
  report.sources.forEach((s) => {
    const linkText = s.url ? `[${escapeHtml(s.title)}](${s.url})` : s.title;
    md.push(`- ${linkText} (${s.kind}) — *Timestamp:* ${s.timestamp}`);
  });
  md.push("");

  md.push("## Data Limitations & Uncertainty Disclaimer *(Required)*");
  md.push(`> *${AI_DISCLAIMER}*`);
  md.push("");
  md.push(
    "- Historical market data, financial filings, and news feeds may have reporting lags, missing fields, or incomplete coverage."
  );
  md.push(
    "- Unavailable worker agents are reported explicitly rather than backfilled with synthetic values."
  );

  const blob = new Blob([md.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ticker}_research_report.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadSupervisorPdf(result, selectedSections = {}) {
  const sections = {
    overview: true,
    fundamental: true,
    technical: true,
    news: true,
    risk: true,
    conflicts: true,
    ...selectedSections,
    sources: true,
    limitations: true,
  };

  const ticker = escapeHtml(result.ticker || "STOCK");
  const market = escapeHtml(result.market || "NSE");
  const period = escapeHtml(result.period || "6 Months");
  const report = buildReportSections(result, ticker, market, period);
  const generatedAt = escapeHtml(report.generatedAt);
  const valSummary = result.validation_summary || {};
  const totalAgents = valSummary.total ?? valSummary.total_assigned ?? 0;
  const completedAgents = valSummary.completed ?? 0;
  const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];
  const steps = Array.isArray(result.planned_steps) ? result.planned_steps : [];
  const tracker = Array.isArray(result.task_tracker) ? result.task_tracker : [];

  const sectionBlocks = [];
  if (sections.overview) {
    sectionBlocks.push(`
      <div class="report-block">
        <div class="block-head">
          <h2 class="section-title">1. Company Overview</h2>
          <span class="tag tag-fact">Factual Data</span>
        </div>
        <p>${escapeHtml(report.overview.body)}</p>
        ${report.overview.intent ? `<p class="meta-line"><strong>Intent:</strong> ${escapeHtml(report.overview.intent)}</p>` : ""}
        ${report.overview.conviction ? `<p class="meta-line"><strong>Stance:</strong> ${escapeHtml(report.overview.conviction)}</p>` : ""}
      </div>`);
  }
  if (sections.fundamental) {
    sectionBlocks.push(`
      <div class="report-block">
        <div class="block-head">
          <h2 class="section-title">2. Fundamental Analysis</h2>
          <span class="tag tag-fact">Factual Data</span> ${statusBadgeHtml(report.fundamental.status)}
        </div>
        <p class="mono-body">${escapeHtml(report.fundamental.body)}</p>
      </div>`);
  }
  if (sections.technical) {
    sectionBlocks.push(`
      <div class="report-block">
        <div class="block-head">
          <h2 class="section-title">3. Technical Analysis</h2>
          <span class="tag tag-calc">Calculated Metrics</span> ${statusBadgeHtml(report.technical.status)}
        </div>
        <p class="mono-body">${escapeHtml(report.technical.body)}</p>
      </div>`);
  }
  if (sections.news) {
    sectionBlocks.push(`
      <div class="report-block">
        <div class="block-head">
          <h2 class="section-title">4. News & Sentiment Summary</h2>
          <span class="tag tag-ai">AI-Generated Interpretation</span> ${statusBadgeHtml(report.news.status)}
        </div>
        <div class="disclaimer-box">${escapeHtml(AI_DISCLAIMER)}</div>
        <p class="mono-body">${escapeHtml(report.news.body)}</p>
        ${report.news.synthesis ? `<p><strong>Consolidated Synthesis:</strong> ${escapeHtml(report.news.synthesis)}</p>` : ""}
      </div>`);
  }
  if (sections.risk) {
    sectionBlocks.push(`
      <div class="report-block">
        <div class="block-head">
          <h2 class="section-title">5. Risk Assessment</h2>
          <span class="tag tag-calc">Calculated Metrics</span> ${statusBadgeHtml(report.risk.status)}
        </div>
        <p class="mono-body">${escapeHtml(report.risk.body)}</p>
      </div>`);
  }
  if (sections.conflicts) {
    const conflictsHtml =
      conflicts.length === 0
        ? `<div class="empty-note">No cross-agent conflicts detected across completed analyses.</div>`
        : conflicts
            .map((c) => {
              const title =
                typeof c === "string" ? "Cross-Agent Conflict" : c.agents || "Agent Conflict";
              const finding = typeof c === "string" ? c : c.finding || "";
              return `<div class="conflict-card"><div class="conflict-title">⚠ ${escapeHtml(title)}</div><div class="conflict-body">${escapeHtml(finding)}</div></div>`;
            })
            .join("");
    sectionBlocks.push(`
      <div class="report-block">
        <h2 class="section-title">6. Conflicting Findings Across Agents (${conflicts.length})</h2>
        ${conflictsHtml}
      </div>`);
  }

  const trackerRowsHtml = tracker
    .map(
      (t) => `
      <tr>
        <td class="mono bold">${escapeHtml(String(t.agent || "").toUpperCase())}</td>
        <td>${statusBadgeHtml(t.status)}</td>
        <td class="mono">${escapeHtml(t.attempts ?? 0)}</td>
        <td>${escapeHtml(t.message || "")}</td>
      </tr>`
    )
    .join("");

  const stepsHtml = steps
    .map(
      (st) => `
      <tr>
        <td class="mono bold">#${escapeHtml(st.step)}</td>
        <td class="bold">${escapeHtml(st.title)}</td>
        <td class="mono">${escapeHtml(st.assigned_agent)}</td>
        <td>${escapeHtml(st.purpose || "")}</td>
      </tr>`
    )
    .join("");

  const sourcesHtml = `<ul>${report.sources
    .map(
      (s) =>
        `<li>${escapeHtml(s.title)} [${escapeHtml(s.kind)}]${s.url ? ` — ${escapeHtml(s.url)}` : ""} <em>(${escapeHtml(s.timestamp)})</em></li>`
    )
    .join("")}</ul>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${ticker} - Consolidated Research Report</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: #1a2035; background: #fff; font-size: 11px; line-height: 1.45; }
    .header { background: #0e1029; color: #f5d793; padding: 20px 24px; border-radius: 10px; border-bottom: 4px solid #e6c27a; display: flex; justify-content: space-between; gap: 16px; }
    .header-kicker { font-size: 9px; letter-spacing: 1.4px; text-transform: uppercase; color: #e6c27a; margin-bottom: 4px; }
    .header h1 { margin: 0; font-size: 22px; font-family: Georgia, serif; color: #fff; }
    .header-meta { text-align: right; font-size: 10px; color: #cbd5e1; line-height: 1.6; }
    .summary-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; }
    .stat-box { border: 1px solid #d9e0f0; border-radius: 6px; padding: 8px 10px; background: #fafbfe; }
    .stat-label { font-size: 9px; text-transform: uppercase; color: #64748b; }
    .stat-val { font-size: 14px; font-weight: 700; color: #0e1029; margin-top: 2px; }
    .report-block { margin-top: 16px; page-break-inside: avoid; }
    .block-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border-bottom: 1.5px solid #e6c27a; padding-bottom: 4px; margin-bottom: 8px; }
    .section-title { margin: 0; font-size: 13px; font-family: Georgia, serif; color: #0e1029; flex: 1; }
    .tag { font-size: 9px; font-weight: 700; padding: 2px 7px; border-radius: 999px; }
    .tag-fact { background: #e0f2fe; color: #075985; }
    .tag-calc { background: #e0e7ff; color: #3730a3; }
    .tag-ai { background: #fef3c7; color: #92400e; }
    .disclaimer-box { margin: 6px 0 8px; padding: 8px 12px; background: #fef9ec; border: 1px solid #f5d793; border-radius: 6px; font-size: 10px; color: #78350f; }
    .mono-body { font-family: Consolas, "Courier New", monospace; font-size: 10px; color: #334155; }
    .meta-line { font-size: 10px; color: #475569; margin: 4px 0 0; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 9px; font-weight: 700; text-transform: uppercase; }
    .badge-ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .badge-err { background: #ffe4e6; color: #9f1239; border: 1px solid #fda4af; }
    .badge-warn { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
    .conflict-card { border: 1px solid #f59e0b; border-left: 4px solid #d97706; background: #fffbeb; border-radius: 6px; padding: 8px 12px; margin-bottom: 6px; }
    .conflict-title { font-weight: 700; color: #92400e; font-size: 10.5px; }
    .conflict-body { color: #1f2937; font-size: 10.5px; }
    .empty-note { color: #475569; font-style: italic; font-size: 10.5px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 8px; }
    th { background: #0e1029; color: #f5d793; text-align: left; padding: 6px 8px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; vertical-align: top; }
    .mono { font-family: Consolas, "Courier New", monospace; }
    .bold { font-weight: 700; }
    .footer { margin-top: 20px; padding-top: 8px; border-top: 1px solid #cbd5e1; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="header-kicker">AI Multi-Agent Stock Research Platform • Modules 7 & 8</div>
      <h1>${ticker} — Consolidated Research Report</h1>
    </div>
    <div class="header-meta">
      <div><strong>Market:</strong> ${market}</div>
      <div><strong>Period:</strong> ${period}</div>
      <div><strong>Generated:</strong> ${generatedAt}</div>
    </div>
  </div>

  <div class="summary-stats">
    <div class="stat-box"><div class="stat-label">Agents Completed</div><div class="stat-val">${completedAgents} / ${totalAgents}</div></div>
    <div class="stat-box"><div class="stat-label">Conflicts Flagged</div><div class="stat-val">${conflicts.length}</div></div>
    <div class="stat-box"><div class="stat-label">Planned Steps</div><div class="stat-val">${steps.length}</div></div>
    <div class="stat-box"><div class="stat-label">Report Status</div><div class="stat-val">${result.report_ready ? "Ready" : "Partial"}</div></div>
  </div>

  ${sectionBlocks.join("")}

  ${
    tracker.length > 0
      ? `<div class="report-block"><h2 class="section-title">Agent Execution & Retry Log</h2><table><thead><tr><th>Agent</th><th>Status</th><th>Attempts</th><th>Outcome</th></tr></thead><tbody>${trackerRowsHtml}</tbody></table></div>`
      : ""
  }
  ${
    steps.length > 0
      ? `<div class="report-block"><h2 class="section-title">Planned Research Workflow</h2><table><thead><tr><th>Step</th><th>Task</th><th>Agent</th><th>Purpose</th></tr></thead><tbody>${stepsHtml}</tbody></table></div>`
      : ""
  }

  <div class="report-block">
    <h2 class="section-title">Supporting Source Links & Timestamps (Required)</h2>
    <div><strong>Retrieved At:</strong> ${generatedAt}</div>
    ${report.usedDerivedSources ? `<p class="empty-note">Backend did not attach direct citation URLs; showing derived exchange, feed, and pipeline references.</p>` : ""}
    ${sourcesHtml}
  </div>

  <div class="report-block">
    <h2 class="section-title">Data Limitations & Uncertainty Disclaimer (Required)</h2>
    <div class="disclaimer-box">${escapeHtml(AI_DISCLAIMER)} Historical filings, prices, and news headlines may contain delays or omissions.</div>
  </div>

  <div class="footer">
    <span>Generated by LangGraph Supervisor Agent</span>
    <span>Informational research report only — not financial advice.</span>
  </div>

  <script>
    window.onload = function () { setTimeout(function () { window.print(); }, 250); };
  </script>
</body>
</html>`;

  const reportWindow = window.open("", "_blank", "width=980,height=780");
  if (!reportWindow) {
    alert("Pop-up blocked. Please allow pop-ups for this site to save the PDF report.");
    return;
  }
  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
}

export default function SupervisorAgentPage() {
  const navigate = useNavigate();
  const { selectedTicker, selectedMarket } = useResearch();

  const [ticker, setTicker] = useState(selectedTicker || "RELIANCE");
  const [market, setMarket] = useState(selectedMarket || "NSE");
  const [period, setPeriod] = useState("6 Months");
  const [maxRetries, setMaxRetries] = useState(2);
  const [query, setQuery] = useState(
    "Analyze profitability, technical trend, recent news, and risk scenarios."
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [result, setResult] = useState(null);

  const [selectedSections, setSelectedSections] = useState({
    overview: true,
    fundamental: true,
    technical: true,
    news: true,
    risk: true,
    conflicts: true,
    sources: true,
    limitations: true,
  });

  const toggleSection = (key, required) => {
    if (required) return;
    setSelectedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleRunSupervisor = async (e) => {
    e.preventDefault();
    if (!ticker.trim()) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/agents/supervisor/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticker: ticker.trim().toUpperCase(),
          market,
          period,
          query,
          max_retries: Number(maxRetries) || 0,
        }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || `Request failed (${res.status})`);
      }
      const data = await res.json();
      setResult(data);
    } catch (err) {
      setErrorMsg(err.message || "Supervisor orchestration failed.");
    } finally {
      setLoading(false);
    }
  };

  const unavailableNotices = useMemo(() => {
    if (!Array.isArray(result?.task_tracker)) return [];
    return result.task_tracker.filter((t) => t.status === "Unavailable");
  }, [result]);

  const reportSections = useMemo(
    () => (result ? buildReportSections(result, ticker, market, period) : null),
    [result, ticker, market, period]
  );

  const valSummary = result?.validation_summary || {};
  const totalAssigned = valSummary.total ?? valSummary.total_assigned ?? 0;
  const completedCount = valSummary.completed ?? 0;

  return (
    <div style={PLAYFAIR_STYLE} className="space-y-6 text-[#E0E1EE]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-[#E6C27A]">
            Modules 7 & 8 • LangGraph Orchestration & Research Report
          </span>
          <h1
            style={PLAYFAIR_STYLE}
            className="text-2xl md:text-3xl font-semibold text-[#F5D793] mt-0.5"
          >
            Report & Supervisor Agent
          </h1>
          <p className="text-sm text-[#E0E1EE]/70 mt-1">
            Plans steps, assigns agents, tracks progress, retries failures, flags conflicts, and
            compiles customizable PDF and Markdown reports.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/research")}
          className="px-3.5 py-1.5 rounded-xl bg-[#121432] hover:bg-[#1A1E47] border border-[#E6C27A]/30 text-xs text-[#F5D793]"
        >
          ← Stock Research
        </button>
      </div>

      {/* Active Context Banner */}
      <div className="p-4 rounded-2xl bg-[#0E1029] border border-[#1E224A] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          Company: <strong className="font-mono text-[#F5D793]">{ticker}</strong>{" "}
          <span className="font-mono text-[#E0E1EE]/70">({market})</span>
        </div>
        {result && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadSupervisorPdf(result, selectedSections)}
              className="px-4 py-2 rounded-xl bg-[#E6C27A] text-[#06071A] font-semibold text-xs"
            >
              Download PDF Report
            </button>
            <button
              type="button"
              onClick={() => downloadSupervisorMarkdown(result, selectedSections)}
              className="px-4 py-2 rounded-xl bg-[#121432] hover:bg-[#1A1E47] border border-[#E6C27A]/40 text-[#F5D793] font-semibold text-xs"
            >
              Download Markdown (.md)
            </button>
          </div>
        )}
      </div>

      {/* Request & Orchestration Controls */}
      <form
        onSubmit={handleRunSupervisor}
        className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div>
            <label htmlFor="sup-ticker" className="block text-xs text-[#E0E1EE]/70 mb-1">
              Ticker
            </label>
            <input
              id="sup-ticker"
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
            />
          </div>
          <div>
            <label htmlFor="sup-market" className="block text-xs text-[#E0E1EE]/70 mb-1">
              Market
            </label>
            <select
              id="sup-market"
              value={market}
              onChange={(e) => setMarket(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
            >
              <option value="NSE">NSE</option>
              <option value="BSE">BSE</option>
              <option value="NASDAQ">NASDAQ</option>
              <option value="NYSE">NYSE</option>
            </select>
          </div>
          <div>
            <label htmlFor="sup-period" className="block text-xs text-[#E0E1EE]/70 mb-1">
              Period
            </label>
            <select
              id="sup-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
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
            <label htmlFor="sup-retries" className="block text-xs text-[#E0E1EE]/70 mb-1">
              Max Retry Limit
            </label>
            <input
              id="sup-retries"
              type="number"
              min="0"
              max="5"
              value={maxRetries}
              onChange={(e) => setMaxRetries(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] font-mono text-xs text-[#F5D793]"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full px-4 py-2 rounded-xl bg-[#E6C27A] text-[#06071A] font-semibold text-xs disabled:opacity-50"
            >
              {loading ? "Orchestrating..." : "Run Supervisor & Report"}
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="sup-query" className="block text-xs text-[#E0E1EE]/70 mb-1">
            Research Request / Context Clues
          </label>
          <input
            id="sup-query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#06071A] border border-[#242958] text-xs text-white"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </form>

      {result && reportSections && (
        <>
          {/* Section Checklist */}
          <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                  Export Section Checklist
                </h2>
                <p className="text-xs text-[#E0E1EE]/70">
                  Controls both the on-screen consolidated report preview and PDF/Markdown exports.
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#E6C27A]">{AI_DISCLAIMER}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {REPORT_SECTION_OPTIONS.map(({ key, label, required }) => (
                <label
                  key={key}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border ${
                    required
                      ? "bg-[#06071A]/70 border-[#E6C27A]/35 text-[#F5D793]/90 cursor-not-allowed"
                      : "bg-[#06071A] border-[#242958] text-[#E0E1EE] cursor-pointer"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={required ? true : Boolean(selectedSections[key])}
                    disabled={required}
                    onChange={() => toggleSection(key, required)}
                    className="accent-[#E6C27A]"
                  />
                  <span>
                    {label} {required && <span className="text-[10px] opacity-75">(Required)</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Orchestration Summary */}
          <div className="p-4 rounded-2xl bg-[#121432] border border-[#E6C27A]/40 space-y-1 text-xs">
            <div className="font-mono text-[#E6C27A]">{result.intent_summary}</div>
            <div className="text-[#E0E1EE]/75">
              Completed: {completedCount} / {totalAssigned} assigned agents • Report Ready:{" "}
              {result.report_ready ? "Yes" : "No"} • Timestamp: {reportSections.generatedAt}
            </div>
          </div>

          {/* Failed / Incomplete Agent Notices */}
          {unavailableNotices.length > 0 && (
            <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 space-y-2">
              <div className="text-xs font-mono font-semibold text-rose-300">
                Incomplete / Failed Agent Steps (Retries Exhausted)
              </div>
              {unavailableNotices.map((item, i) => (
                <div key={i} className="text-xs text-rose-200/90">
                  • <strong>{item.agent.toUpperCase()}</strong> ({item.attempts} attempt(s)):{" "}
                  {item.message}
                </div>
              ))}
            </div>
          )}

          {/* On-Screen Consolidated Report Sections */}
          <div className="space-y-4">
            {selectedSections.overview && (
              <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                    1. Company Overview
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${dataTypePillClass("Factual Data")}`}
                  >
                    Factual Data
                  </span>
                </div>
                <p className="text-xs text-[#E0E1EE]/85 leading-relaxed">
                  {reportSections.overview.body}
                </p>
                {reportSections.overview.conviction && (
                  <div className="text-xs font-mono text-[#E6C27A]">
                    Consolidated Stance: {reportSections.overview.conviction}
                  </div>
                )}
              </section>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {selectedSections.fundamental && (
                <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                      2. Fundamental Analysis
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${dataTypePillClass("Factual Data")}`}
                      >
                        Factual Data
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(reportSections.fundamental.status)}`}
                      >
                        {reportSections.fundamental.status}
                      </span>
                    </div>
                  </div>
                  <p className="font-mono text-xs text-[#E0E1EE]/85 leading-relaxed">
                    {reportSections.fundamental.body}
                  </p>
                </section>
              )}

              {selectedSections.technical && (
                <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                      3. Technical Analysis
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${dataTypePillClass("Calculated Metrics")}`}
                      >
                        Calculated Metrics
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(reportSections.technical.status)}`}
                      >
                        {reportSections.technical.status}
                      </span>
                    </div>
                  </div>
                  <p className="font-mono text-xs text-[#E0E1EE]/85 leading-relaxed">
                    {reportSections.technical.body}
                  </p>
                </section>
              )}

              {selectedSections.news && (
                <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                      4. News & Sentiment Summary
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${dataTypePillClass("AI-Generated Interpretation")}`}
                      >
                        AI-Generated Interpretation
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(reportSections.news.status)}`}
                      >
                        {reportSections.news.status}
                      </span>
                    </div>
                  </div>
                  <p className="font-mono text-xs text-[#E0E1EE]/85 leading-relaxed">
                    {reportSections.news.body}
                  </p>
                  {reportSections.news.synthesis && (
                    <p className="text-xs text-[#F5D793]/90 border-t border-[#1E224A] pt-2">
                      {reportSections.news.synthesis}
                    </p>
                  )}
                </section>
              )}

              {selectedSections.risk && (
                <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                      5. Risk Assessment
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${dataTypePillClass("Calculated Metrics")}`}
                      >
                        Calculated Metrics
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(reportSections.risk.status)}`}
                      >
                        {reportSections.risk.status}
                      </span>
                    </div>
                  </div>
                  <p className="font-mono text-xs text-[#E0E1EE]/85 leading-relaxed">
                    {reportSections.risk.body}
                  </p>
                </section>
              )}
            </div>

            {selectedSections.conflicts && (
              <section className="p-5 rounded-2xl bg-[#121432] border border-amber-400/45 space-y-2">
                <div className="text-xs font-mono font-semibold text-amber-300">
                  6. Conflicting Findings Across Agents ({(result.conflicts || []).length})
                </div>
                {(result.conflicts || []).length === 0 ? (
                  <div className="text-xs text-[#E0E1EE]/70">
                    No cross-agent conflicts detected across completed analyses.
                  </div>
                ) : (
                  result.conflicts.map((c, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs"
                    >
                      <div className="font-mono text-[11px] text-[#E6C27A]">
                        {typeof c === "string" ? "Agent Conflict" : c.agents}
                      </div>
                      <div className="text-white font-semibold">
                        {typeof c === "string" ? c : c.finding}
                      </div>
                    </div>
                  ))
                )}
              </section>
            )}

            {/* Required: Supporting Source Links & Timestamps */}
            <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#E6C27A]/30 space-y-2 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                  Supporting Source Links & Timestamps (Required)
                </h2>
                <span className="text-[11px] font-mono text-[#E0E1EE]/65 shrink-0">
                  Run Time: {reportSections.generatedAt}
                </span>
              </div>
              {reportSections.usedDerivedSources && (
                <p className="text-[11px] text-[#E0E1EE]/65">
                  Backend did not attach direct citation URLs for this run; showing derived
                  exchange, market feed, and pipeline references below.
                </p>
              )}
              <ul className="space-y-1.5 text-xs">
                {reportSections.sources.map((src, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#06071A] border border-[#1E224A]"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      {src.url ? (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#E6C27A] underline break-all"
                        >
                          {src.title}
                        </a>
                      ) : (
                        <span className="text-white">{src.title}</span>
                      )}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#121432] border border-[#E6C27A]/30 text-[#E6C27A]">
                        {src.kind}
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-[#E0E1EE]/60 shrink-0">
                      {src.timestamp}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Required: Data Limitations & Uncertainty */}
            <section className="p-5 rounded-2xl bg-[#0E1029] border border-[#E6C27A]/30 space-y-1.5 text-xs">
              <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                Data Limitations & Uncertainty Disclaimer (Required)
              </h2>
              <p className="text-[#F5D793] font-medium">{AI_DISCLAIMER}</p>
              <p className="text-[#E0E1EE]/75">
                Historical statements, price feeds, and sentiment items can lag or omit coverage;
                unavailable agents are explicitly marked rather than fabricated.
              </p>
            </section>
          </div>

          {/* Planned Steps + Task Tracker */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
              <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                Planned Research Steps
              </h2>
              <div className="space-y-2">
                {(result.planned_steps || []).map((st) => (
                  <div
                    key={st.step}
                    className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs"
                  >
                    <div className="font-mono text-[11px] text-[#E6C27A]">
                      Step {st.step} • Assigned: {st.assigned_agent}
                    </div>
                    <div className="font-semibold text-white mt-0.5">{st.title}</div>
                    <div className="text-[#E0E1EE]/70 mt-0.5">{st.purpose}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-[#0E1029] border border-[#1E224A] space-y-3">
              <h2 style={PLAYFAIR_STYLE} className="text-lg font-semibold text-[#F5D793]">
                Agent Execution & Retry Tracker
              </h2>
              <div className="space-y-2">
                {(result.task_tracker || []).map((tr, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-[#06071A] border border-[#1E224A] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-white uppercase">
                        {tr.agent}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(
                          tr.status
                        )}`}
                      >
                        {tr.status} (Attempts: {tr.attempts})
                      </span>
                    </div>
                    <p className="text-[11px] text-[#E0E1EE]/80">{tr.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}