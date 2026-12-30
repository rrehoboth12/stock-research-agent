import asyncio
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import numpy as np


def _extract_close_series(
    bundle: Optional[Dict[str, Any]],
    technical_result: Optional[Dict[str, Any]],
) -> tuple[List[float], List[str]]:
    """Extract chronological close prices and date labels from OHLCV bundle or technical chart_series."""
    closes: List[float] = []
    dates: List[str] = []

    ohlcv = (bundle or {}).get("ohlcv") or []
    for row in ohlcv:
        if not isinstance(row, dict):
            continue
        val = row.get("Close") if "Close" in row else row.get("close")
        dt = row.get("Date") or row.get("date") or row.get("timestamp") or ""
        try:
            if val is not None:
                closes.append(float(val))
                dates.append(str(dt)[:10])
        except (TypeError, ValueError):
            continue

    if len(closes) >= 2:
        return closes, dates

    chart_series = (technical_result or {}).get("chart_series") or []
    for row in chart_series:
        if not isinstance(row, dict):
            continue
        val = row.get("close") if "close" in row else row.get("Close")
        dt = row.get("date") or row.get("Date") or ""
        try:
            if val is not None:
                closes.append(float(val))
                dates.append(str(dt)[:10])
        except (TypeError, ValueError):
            continue

    return closes, dates


def _compute_max_drawdown_details(closes: List[float], dates: List[str]) -> Dict[str, Any]:
    """
    Maximum Drawdown Formula:
        MDD (%) = max_t ((Peak_t - Price_t) / Peak_t) * 100
    """
    if len(closes) < 2:
        return {
            "max_drawdown_percent": None,
            "peak_price": None,
            "trough_price": None,
            "peak_date": None,
            "trough_date": None,
            "formula": "MDD = ((Peak Price - Trough Price) / Peak Price) × 100%",
        }

    arr = np.array(closes, dtype=float)
    running_max = np.maximum.accumulate(arr)
    safe_peak = np.where(running_max == 0, np.nan, running_max)
    drawdowns = (arr - running_max) / safe_peak  # negative fractions

    trough_idx = int(np.nanargmin(drawdowns))
    min_dd_pct = abs(float(drawdowns[trough_idx])) * 100.0
    peak_price = float(running_max[trough_idx])
    trough_price = float(arr[trough_idx])

    peak_indices = np.where(np.isclose(arr[: trough_idx + 1], peak_price))[0]
    peak_idx = int(peak_indices[0]) if len(peak_indices) > 0 else 0

    return {
        "max_drawdown_percent": round(min_dd_pct, 2) if np.isfinite(min_dd_pct) else None,
        "peak_price": round(peak_price, 2),
        "trough_price": round(trough_price, 2),
        "peak_date": dates[peak_idx] if peak_idx < len(dates) and dates[peak_idx] else None,
        "trough_date": dates[trough_idx] if trough_idx < len(dates) and dates[trough_idx] else None,
        "formula": "MDD = ((Peak Price - Trough Price) / Peak Price) × 100%",
    }


def _parse_iso_datetime(raw: Any) -> Optional[datetime]:
    if not raw:
        return None
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=timezone.utc)
    if isinstance(raw, (int, float)):
        try:
            return datetime.fromtimestamp(float(raw), tz=timezone.utc)
        except (ValueError, OSError):
            return None
    text = str(raw).strip()
    if not text:
        return None
    try:
        cleaned = text.replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d", "%a, %d %b %Y %H:%M:%S %Z", "%a, %d %b %Y %H:%M:%S %z"):
        try:
            dt = datetime.strptime(text, fmt)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _audit_data_freshness_and_gaps(
    dates: List[str],
    fund: Dict[str, Any],
    tech: Dict[str, Any],
    news: Dict[str, Any],
    stale_threshold_days: int = 30,
) -> tuple[List[Dict[str, Any]], List[str]]:
    """Detect missing fields or timestamps older than 1 month (30 days)."""
    now = datetime.now(timezone.utc)
    outdated_items: List[Dict[str, Any]] = []
    missing_items: List[str] = []

    # Check latest price timestamp
    latest_price_dt = _parse_iso_datetime(dates[-1]) if dates else None
    if latest_price_dt is None:
        missing_items.append("Historical OHLCV timestamps are missing.")
    else:
        age_days = (now - latest_price_dt).days
        if age_days > stale_threshold_days:
            outdated_items.append(
                {
                    "source": "Market Price / OHLCV Feed",
                    "timestamp": latest_price_dt.date().isoformat(),
                    "age_days": age_days,
                    "detail": f"Latest price bar is {age_days} days old (exceeds {stale_threshold_days}-day freshness window).",
                }
            )

    # Check news timestamps
    articles = news.get("articles") or []
    if not articles:
        missing_items.append("No recent financial news articles were indexed for this run.")
    else:
        parsed_news_dates = [
            _parse_iso_datetime(a.get("published_at") or a.get("date"))
            for a in articles
            if isinstance(a, dict)
        ]
        valid_news_dates = [d for d in parsed_news_dates if d is not None]
        if valid_news_dates:
            newest_news = max(valid_news_dates)
            news_age = (now - newest_news).days
            if news_age > stale_threshold_days:
                outdated_items.append(
                    {
                        "source": "News & Filings Feed",
                        "timestamp": newest_news.date().isoformat(),
                        "age_days": news_age,
                        "detail": f"Most recent headline is {news_age} days old (> 1 month outdated).",
                    }
                )
        else:
            missing_items.append("News headlines lacked parseable publication timestamps.")

    # Check fundamental ratios & missing fields
    if fund.get("status") == "error":
        missing_items.append("Fundamental financial statement metrics were unavailable.")
    for field in fund.get("missing_fields") or []:
        missing_items.append(f"Missing fundamental metric: {field}")

    ratios = fund.get("ratios_and_metrics") or {}
    for key, label in [("pe_ratio", "P/E Ratio"), ("roe_percent", "ROE %"), ("debt_to_equity", "Debt-to-Equity")]:
        if ratios.get(key) is None and f"Missing fundamental metric: {key}" not in missing_items:
            missing_items.append(f"Fundamental metric unavailable: {label}")

    # Check technical indicators
    if tech.get("status") == "error":
        missing_items.append("Technical indicator series could not be computed.")

    return outdated_items, missing_items


def _build_scenario_trajectories(
    latest_close: Optional[float],
    vol_pct: Optional[float],
    horizon_days: int = 14,
) -> tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """
    Build Bull (Upward), Base, Bear (Downward Plummet), and Oscillating alternative trajectories
    so the UI can plot both the primary projection and alternative risk scenarios.
    """
    vol_decimal = (float(vol_pct) / 100.0) if isinstance(vol_pct, (int, float)) else 0.25
    # Scale annualized volatility to horizon
    horizon_scale = np.sqrt(max(1, horizon_days) / 252.0)
    sigma_h = max(0.03, vol_decimal * horizon_scale)

    bull_move = round(sigma_h * 1.45 * 100, 2)
    base_move = round(sigma_h * 0.25 * 100, 2)
    bear_move = round(-sigma_h * 1.65 * 100, 2)
    osc_move = round(-sigma_h * 0.15 * 100, 2)

    scenarios = {
        "bull_case": {
            "label": "Bullish Growth Scenario",
            "assumption": "Earnings momentum holds, sector demand expands, and technical support stays intact.",
            "estimated_move_pct": bull_move,
            "target_price": round(latest_close * (1 + bull_move / 100.0), 2) if latest_close else None,
        },
        "base_case": {
            "label": "Base Consolidation Scenario",
            "assumption": "Range-bound trading near moving averages with no major earnings or macro surprises.",
            "estimated_move_pct": base_move,
            "target_price": round(latest_close * (1 + base_move / 100.0), 2) if latest_close else None,
        },
        "bear_case": {
            "label": "Downward Plummet Scenario",
            "assumption": "Earnings miss, multiple compression, or macro shock triggers support breakdown.",
            "estimated_move_pct": bear_move,
            "target_price": round(latest_close * (1 + bear_move / 100.0), 2) if latest_close else None,
        },
        "oscillating_case": {
            "label": "High-Volatility Whipsaw Scenario",
            "assumption": "Frequent sharp rallies and pullbacks driven by conflicting news and event uncertainty.",
            "estimated_move_pct": osc_move,
            "target_price": round(latest_close * (1 + osc_move / 100.0), 2) if latest_close else None,
        },
    }

    trajectory_series: List[Dict[str, Any]] = []
    if latest_close and latest_close > 0:
        for day in range(0, horizon_days + 1):
            t = day / float(horizon_days)
            bull_p = latest_close * (1 + (bull_move / 100.0) * (t ** 0.9))
            base_p = latest_close * (1 + (base_move / 100.0) * t)
            bear_p = latest_close * (1 + (bear_move / 100.0) * (t ** 1.1))
            wave = np.sin(day * np.pi / 2.5) * sigma_h * 0.65 * (0.4 + 0.6 * t)
            osc_p = latest_close * (1 + (osc_move / 100.0) * t + wave)

            trajectory_series.append(
                {
                    "day": f"D+{day}" if day > 0 else "Now",
                    "step": day,
                    "bull": round(float(bull_p), 2),
                    "base": round(float(base_p), 2),
                    "bear": round(float(bear_p), 2),
                    "oscillating": round(float(osc_p), 2),
                }
            )

    return scenarios, trajectory_series


def analyze_risks(
    ticker: str,
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
    bundle: Optional[Dict[str, Any]] = None,
    fundamental_result: Optional[Dict[str, Any]] = None,
    technical_result: Optional[Dict[str, Any]] = None,
    news_result: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    fund = fundamental_result or {}
    tech = technical_result or {}
    news = news_result or {}

    risk_factors: List[Dict[str, str]] = []
    conflicts: List[Dict[str, str]] = []

    closes, dates = _extract_close_series(bundle, tech)
    mdd_info = _compute_max_drawdown_details(closes, dates)
    max_dd_pct = mdd_info["max_drawdown_percent"]

    # 1. Volatility & Drawdown Risk
    vol_pct = (tech.get("volatility") or {}).get("annualized_percent")
    stability = (tech.get("volatility") or {}).get("stability", "unknown")

    if isinstance(vol_pct, (int, float)):
        if vol_pct > 35:
            risk_factors.append(
                {
                    "category": "Market Volatility",
                    "severity": "High",
                    "detail": f"High annualized price volatility ({vol_pct:.2f}%), signaling wide price swings.",
                }
            )
        elif vol_pct > 20:
            risk_factors.append(
                {
                    "category": "Market Volatility",
                    "severity": "Moderate",
                    "detail": f"Moderate annualized price volatility ({vol_pct:.2f}%) across recent sessions.",
                }
            )
    if isinstance(max_dd_pct, (int, float)) and max_dd_pct >= 12.0:
        sev = "High" if max_dd_pct >= 25.0 else "Moderate"
        risk_factors.append(
            {
                "category": "Historical Drawdown",
                "severity": sev,
                "detail": (
                    f"Observed peak-to-trough drawdown of {max_dd_pct:.2f}% "
                    f"(from {mdd_info['peak_price']} to {mdd_info['trough_price']})."
                ),
            }
        )

    # 2. Fundamental & Balance-Sheet Risks
    ratios = fund.get("ratios_and_metrics") or {}
    dte = ratios.get("debt_to_equity")
    pe = ratios.get("pe_ratio")
    roe = ratios.get("roe_percent")

    if isinstance(dte, (int, float)) and dte > 1.5:
        risk_factors.append(
            {
                "category": "Financial Leverage",
                "severity": "High" if dte > 2.5 else "Moderate",
                "detail": f"Elevated Debt-to-Equity ratio ({dte}) increases sensitivity to interest rates and cash-flow slowdowns.",
            }
        )
    if isinstance(pe, (int, float)) and pe > 45:
        risk_factors.append(
            {
                "category": "Valuation Risk",
                "severity": "Moderate",
                "detail": f"Rich trailing P/E multiple ({pe}x) leaves limited margin of safety if earnings growth decelerates.",
            }
        )
    if isinstance(roe, (int, float)) and roe < 8.0:
        risk_factors.append(
            {
                "category": "Profitability Risk",
                "severity": "Moderate",
                "detail": f"Subdued Return on Equity ({roe}%) points to weaker capital efficiency.",
            }
        )

    # 3. Cross-Agent Conflict Detection (Agent vs. Agent Disagreements)
    tech_trend = str(tech.get("trend_signal") or tech.get("summary") or "")
    fund_verdict = str(fund.get("ml_verdict") or "")
    news_sent = str(news.get("overall_sentiment") or "Neutral")

    is_tech_bullish = any(k in tech_trend.lower() for k in ("upward", "bull", "buy", "positive"))
    is_tech_bearish = any(k in tech_trend.lower() for k in ("downward", "bear", "sell", "negative"))
    is_fund_strong = "strong" in fund_verdict.lower()
    is_fund_weak = "weak" in fund_verdict.lower() or (isinstance(roe, (int, float)) and roe < 8.0)

    if is_tech_bullish and is_fund_weak:
        conflicts.append(
            {
                "agents": "Technical Agent vs. Fundamental Agent",
                "finding": "Technical indicators signal upward momentum, while fundamental screens flag weak profitability or valuation strain.",
                "implication": "Price rally may be momentum-driven rather than backed by earnings durability.",
            }
        )
    if is_tech_bearish and is_fund_strong:
        conflicts.append(
            {
                "agents": "Fundamental Agent vs. Technical Agent",
                "finding": "Fundamental health screens strong, but near-term price trend remains downward or weak.",
                "implication": "Potential value opportunity, but near-term trend exhaustion has not yet confirmed a reversal.",
            }
        )
    if is_fund_strong and isinstance(vol_pct, (int, float)) and vol_pct > 30:
        conflicts.append(
            {
                "agents": "Fundamental Agent vs. Volatility / Risk Profile",
                "finding": f"Company demonstrates strong profitability, yet price history shows high instability ({vol_pct:.2f}% annualized volatility).",
                "implication": "Strong business fundamentals do not protect short-term investors from sharp drawdowns.",
            }
        )
    if news_sent == "Negative" and is_tech_bullish:
        conflicts.append(
            {
                "agents": "News & Sentiment Agent vs. Technical Agent",
                "finding": "Recent news coverage skews negative despite a positive technical trend.",
                "implication": "Headline catalysts could trigger sudden reversals if negative news persists.",
            }
        )
    if news_sent == "Positive" and is_tech_bearish:
        conflicts.append(
            {
                "agents": "News & Sentiment Agent vs. Technical Agent",
                "finding": "Recent headlines lean positive while technical price action remains in a downtrend.",
                "implication": "Market price has not yet priced in positive headlines or remains weighed down by broader selling.",
            }
        )

    # 4. Data Freshness (> 30 Days) & Missing Information Audit
    outdated_data, missing_data = _audit_data_freshness_and_gaps(dates, fund, tech, news, stale_threshold_days=30)

    # 5. Overall Risk Score & Level
    score = 35
    if isinstance(vol_pct, (int, float)):
        score += 25 if vol_pct > 35 else (12 if vol_pct > 20 else 0)
    if isinstance(max_dd_pct, (int, float)) and max_dd_pct > 20:
        score += 15
    elif isinstance(max_dd_pct, (int, float)) and max_dd_pct > 12:
        score += 8
    if isinstance(dte, (int, float)) and dte > 1.5:
        score += 10
    if news_sent == "Negative":
        score += 10
    if conflicts:
        score += 5 * min(2, len(conflicts))
    if outdated_data:
        score += 5
    score = max(10, min(95, score))

    risk_level = "High" if score >= 65 else ("Moderate" if score >= 40 else "Low")

    # 6. Alternative Scenarios & Multi-Path Trajectory
    latest_close = (tech.get("indicators") or {}).get("latest_close") or (closes[-1] if closes else None)
    scenarios, scenario_series = _build_scenario_trajectories(latest_close, vol_pct, horizon_days=14)

    # 7. Plain-English Uncertainty & Limitations Glossary
    uncertainty_notes = [
        {
            "term": "Non-Guaranteed Market Projections",
            "explanation": (
                "All price scenarios, volatility bands, and ML verdicts are derived strictly from historical "
                "market data and statistical probabilities—they are not guaranteed future outcomes."
            ),
        },
        {
            "term": "Historical Drawdown vs. Future Loss",
            "explanation": (
                "Maximum Drawdown measures the steepest past peak-to-trough drop in the selected window. "
                "Unforeseen macro shocks, earnings misses, or regulatory actions can exceed historical losses."
            ),
        },
        {
            "term": "Cross-Agent Disagreement & Data Freshness",
            "explanation": (
                "When technical, fundamental, and news agents disagree—or when filings/timestamps are older "
                "than 30 days—conviction should be reduced and verified against primary exchange filings."
            ),
        },
    ]

    if not risk_factors:
        risk_factors.append(
            {
                "category": "Baseline Profile",
                "severity": "Low",
                "detail": "No extreme leverage, drawdown, or volatility anomalies flagged in the available window.",
            }
        )

    return {
        "status": "success",
        "ticker": ticker,
        "market": market,
        "user_risk_tolerance": risk_tolerance,
        "risk_level": risk_level,
        "risk_score": score,
        "latest_close": round(float(latest_close), 2) if latest_close else None,
        "volatility_percent": vol_pct,
        "stability": stability,
        "max_drawdown_percent": max_dd_pct,
        "drawdown_details": mdd_info,
        "risk_factors": risk_factors,
        "conflicting_findings": conflicts,
        "outdated_data": outdated_data,
        "missing_data": missing_data,
        "scenarios": scenarios,
        "scenario_series": scenario_series,
        "uncertainty_notes": uncertainty_notes,
        "limitations": [note["explanation"] for note in uncertainty_notes],
        "summary": (
            f"Overall Risk: {risk_level} ({score}/100) for {ticker} "
            f"(Tolerance: {risk_tolerance}). Max Drawdown: "
            f"{f'{max_dd_pct:.2f}%' if max_dd_pct is not None else 'N/A'}. "
            f"{len(conflicts)} cross-agent conflict(s) and {len(outdated_data)} stale-data flag(s) identified."
        ),
    }


async def run_risk_agent_async(**kwargs) -> Dict[str, Any]:
    return await asyncio.to_thread(analyze_risks, **kwargs)


run_risk_agent = analyze_risks