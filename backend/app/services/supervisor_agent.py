import asyncio
from datetime import datetime, timezone
import logging
from typing import Any, Dict, List, TypedDict

from langgraph.graph import END, START, StateGraph

from app.services.fundamental_agent import analyze_fundamentals
from app.services.market_data import fetch_market_bundle, normalize_market
from app.services.news_agent import analyze_stock_news
from app.services.report_agent import generate_research_report
from app.services.risk_agent import analyze_risks
from app.services.technical_agent import analyze_technicals

logger = logging.getLogger(__name__)

ALL_AGENTS = ["fundamental", "technical", "news", "risk"]

PERIOD_TO_YF = {
    "1 Month": "1mo",
    "3 Months": "3mo",
    "6 Months": "6mo",
    "1 Year": "1y",
    "2 Years": "2y",
    "5 Years": "5y",
}


class SupervisorGraphState(TypedDict):
    query: str
    ticker: str
    market: str
    period: str
    risk_tolerance: str
    max_retries: int

    intent_summary: str
    required_agents: List[str]
    planned_steps: List[Dict[str, Any]]

    bundle: Dict[str, Any]
    raw_outputs: Dict[str, Any]
    agent_status: Dict[str, str]
    agent_messages: Dict[str, str]
    retry_counts: Dict[str, int]
    task_tracker: List[Dict[str, Any]]

    structured_rows: List[Dict[str, Any]]
    validation_summary: Dict[str, Any]
    conflicts: List[Dict[str, Any]]
    report_ready: bool
    final_report: Dict[str, Any]


def _now_utc_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _safe_call(fn, fallback: Dict[str, Any], *args, **kwargs) -> Dict[str, Any]:
    try:
        res = fn(*args, **kwargs)
        return res if isinstance(res, dict) else {**fallback, "data": res}
    except Exception as exc:
        logger.warning("Sub-agent %s failed: %s", getattr(fn, "__name__", fn), exc)
        return {**fallback, "status": "error", "message": str(exc)}


def _infer_intent_and_agents(query: str, ticker: str) -> tuple[str, List[str]]:
    q = (query or "").strip().lower()
    if not q:
        return (
            f"Comprehensive multi-agent evaluation for {ticker} across fundamentals, technicals, news, and risk.",
            list(ALL_AGENTS),
        )

    selected: List[str] = []
    if any(k in q for k in ("profit", "fundamental", "pe", "p/e", "roe", "debt", "valuation", "earnings", "revenue")):
        selected.append("fundamental")
    if any(k in q for k in ("technical", "rsi", "macd", "ema", "trend", "momentum", "chart", "price", "forecast")):
        selected.append("technical")
    if any(k in q for k in ("news", "sentiment", "headline", "media", "announcement")):
        selected.append("news")
    if any(k in q for k in ("risk", "drawdown", "mdd", "volatility", "scenario", "bear", "bull", "loss", "conflict")):
        selected.append("risk")

    if not selected or any(k in q for k in ("full", "all", "complete", "everything", "overview", "report")):
        selected = list(ALL_AGENTS)
    elif "risk" not in selected and len(selected) >= 2:
        selected.append("risk")

    return (
        f"Request focus for {ticker} ('{query.strip()}'): {', '.join(selected)}.",
        selected,
    )


def _plan_node(state: SupervisorGraphState) -> Dict[str, Any]:
    intent_summary, required_agents = _infer_intent_and_agents(state.get("query", ""), state["ticker"])

    planned_steps: List[Dict[str, Any]] = [
        {
            "step": 1,
            "title": "Collect Market Data & OHLCV History",
            "assigned_agent": "market_data",
            "purpose": f"Fetch price series and metadata for {state['ticker']} ({state['market']}, {state['period']}).",
        }
    ]

    step_idx = 2
    step_meta = {
        "fundamental": ("Fundamental Profitability & Valuation", "fundamental_agent"),
        "technical": ("Technical Indicators, Trend & Volatility", "technical_agent"),
        "news": ("News Headlines & Sentiment Check", "news_agent"),
        "risk": ("Drawdown, Scenarios, Data Freshness & Cross-Agent Audit", "risk_agent"),
    }
    for agent_key in required_agents:
        title, worker = step_meta[agent_key]
        planned_steps.append(
            {
                "step": step_idx,
                "title": title,
                "assigned_agent": worker,
                "agent_key": agent_key,
                "purpose": f"Run {title} for {state['ticker']}.",
            }
        )
        step_idx += 1

    planned_steps.extend(
        [
            {
                "step": step_idx,
                "title": "Validate & Structure Results",
                "assigned_agent": "supervisor_validator",
                "purpose": "Check completeness and structure outputs into tabular/database form.",
            },
            {
                "step": step_idx + 1,
                "title": "Flag Conflicting Findings & Prepare Final Report",
                "assigned_agent": "supervisor_compiler",
                "purpose": "Link cross-agent conflicts and enable final report generation.",
            },
        ]
    )

    tracker = [
        {
            "agent": key,
            "status": "Pending",
            "attempts": 0,
            "retries_used": 0,
            "message": "Planned and assigned by Supervisor Agent.",
            "updated_at": _now_utc_str(),
        }
        for key in required_agents
    ]

    return {
        "intent_summary": intent_summary,
        "required_agents": required_agents,
        "planned_steps": planned_steps,
        "raw_outputs": {},
        "agent_status": {k: "Pending" for k in required_agents},
        "agent_messages": {},
        "retry_counts": {k: 0 for k in required_agents},
        "task_tracker": tracker,
        "conflicts": [],
        "report_ready": False,
    }


def _evaluate_agent(agent_key: str, state: SupervisorGraphState) -> tuple[bool, Dict[str, Any], str]:
    ticker = state["ticker"]
    market = state["market"]
    period = state["period"]
    yf_period = PERIOD_TO_YF.get(period, period if period in {"1mo", "3mo", "6mo", "1y", "2y", "5y"} else "6mo")
    bundle = state.get("bundle") or {}
    yf_symbol = bundle.get("symbol") or ticker
    company_name = bundle.get("company_name") or ticker
    outputs = state.get("raw_outputs") or {}

    if agent_key == "fundamental":
        res = _safe_call(
            analyze_fundamentals,
            {"status": "error", "message": "Fundamental analysis unavailable."},
            yf_symbol,
            market=market,
        )
        if res.get("status") == "error":
            return False, res, res.get("message") or "Fundamental agent failed."
        if not res.get("ratios_and_metrics") and not res.get("ml_verdict"):
            return False, res, "Fundamental output was incomplete."
        return True, res, f"Fundamental verdict: {res.get('ml_verdict', 'Completed')}."

    if agent_key == "technical":
        res = _safe_call(
            analyze_technicals,
            {"status": "error", "message": "Technical analysis unavailable."},
            yf_symbol,
            period=yf_period,
            market=market,
        )
        if res.get("status") == "error":
            return False, res, res.get("message") or "Technical agent failed."
        if not res.get("indicators"):
            return False, res, "Technical indicators were missing or incomplete."
        return True, res, f"Technical signal: {res.get('trend_signal', 'Completed')}."

    if agent_key == "news":
        res = _safe_call(
            analyze_stock_news,
            {
                "status": "error",
                "message": "News sentiment unavailable.",
                "overall_sentiment": "Neutral",
                "articles": [],
                "conflicts": [],
            },
            yf_symbol,
            company_name=company_name,
            market=market,
        )
        if res.get("status") == "error":
            return False, res, res.get("message") or "News agent failed."
        if len(res.get("articles") or []) == 0:
            return False, res, "No news articles retrieved for this ticker."
        return True, res, res.get("summary") or f"News sentiment: {res.get('overall_sentiment', 'Neutral')}."

    if agent_key == "risk":
        res = _safe_call(
            analyze_risks,
            {"status": "error", "message": "Risk analysis unavailable.", "risk_level": "Moderate", "risk_score": 50},
            ticker=yf_symbol,
            market=market,
            risk_tolerance=state.get("risk_tolerance") or "Moderate",
            bundle=bundle,
            fundamental_result=outputs.get("fundamental"),
            technical_result=outputs.get("technical"),
            news_result=outputs.get("news"),
        )
        if res.get("status") == "error":
            return False, res, res.get("message") or "Risk agent failed."
        return True, res, res.get("summary") or f"Risk level: {res.get('risk_level', 'Moderate')}."

    return False, {}, f"Unrecognized agent '{agent_key}'."


def _execute_and_retry_node(state: SupervisorGraphState) -> Dict[str, Any]:
    ticker = state["ticker"]
    market = state["market"]
    period = state["period"]
    max_retries = max(0, int(state.get("max_retries", 2)))
    required_agents = state.get("required_agents") or list(ALL_AGENTS)

    try:
        bundle = fetch_market_bundle(symbol=ticker, market=market, period=period)
    except Exception as exc:
        logger.warning("Market bundle fetch failed for %s: %s", ticker, exc)
        bundle = {"symbol": ticker, "market": market, "error": str(exc)}

    raw_outputs: Dict[str, Any] = {}
    agent_status: Dict[str, str] = {}
    agent_messages: Dict[str, str] = {}
    retry_counts: Dict[str, int] = {k: 0 for k in required_agents}
    tracker: List[Dict[str, Any]] = []

    working_state: SupervisorGraphState = {
        **state,
        "bundle": bundle,
        "raw_outputs": raw_outputs,
    }

    for agent_key in required_agents:
        attempt = 0
        succeeded = False
        payload: Dict[str, Any] = {}
        detail_msg = ""

        while attempt <= max_retries:
            attempt += 1
            ok, res, msg = _evaluate_agent(agent_key, working_state)
            if ok:
                succeeded = True
                payload = res
                detail_msg = msg
                break
            detail_msg = msg
            if attempt <= max_retries:
                retry_counts[agent_key] = attempt

        if succeeded:
            agent_status[agent_key] = "Completed"
            agent_messages[agent_key] = detail_msg
            raw_outputs[agent_key] = payload
        else:
            agent_status[agent_key] = "Unavailable"
            agent_messages[agent_key] = (
                f"{agent_key.capitalize()} step incomplete after {attempt} attempt(s) "
                f"(max retries: {max_retries}): {detail_msg}. "
                f"Marked Unavailable without fabricating data."
            )
            raw_outputs[agent_key] = {
                "status": "unavailable",
                "message": agent_messages[agent_key],
                "attempts": attempt,
            }

        working_state["raw_outputs"] = raw_outputs
        tracker.append(
            {
                "agent": agent_key,
                "status": agent_status[agent_key],
                "attempts": attempt,
                "retries_used": retry_counts[agent_key],
                "message": agent_messages[agent_key],
                "updated_at": _now_utc_str(),
            }
        )

    return {
        "bundle": bundle,
        "raw_outputs": raw_outputs,
        "agent_status": agent_status,
        "agent_messages": agent_messages,
        "retry_counts": retry_counts,
        "task_tracker": tracker,
    }


def _validate_node(state: SupervisorGraphState) -> Dict[str, Any]:
    required_agents = state.get("required_agents") or list(ALL_AGENTS)
    raw_outputs = state.get("raw_outputs") or {}
    agent_status = state.get("agent_status") or {}
    agent_messages = state.get("agent_messages") or {}

    rows: List[Dict[str, Any]] = []
    completed = 0
    unavailable = 0

    for key in required_agents:
        st = agent_status.get(key, "Unavailable")
        out = raw_outputs.get(key) or {}
        if st == "Completed":
            completed += 1
        else:
            unavailable += 1

        if key == "fundamental" and st == "Completed":
            ratios = out.get("ratios_and_metrics") or {}
            summary = (
                f"Verdict: {out.get('ml_verdict', 'N/A')} | "
                f"P/E: {ratios.get('pe_ratio', 'N/A')} | "
                f"ROE: {ratios.get('roe_percent', 'N/A')}% | "
                f"D/E: {ratios.get('debt_to_equity', 'N/A')}"
            )
        elif key == "technical" and st == "Completed":
            ind = out.get("indicators") or {}
            vol = out.get("volatility") or {}
            summary = (
                f"Close: {ind.get('latest_close', 'N/A')} | "
                f"RSI(14): {ind.get('rsi_14', 'N/A')} | "
                f"MACD: {ind.get('macd', 'N/A')} | "
                f"Vol: {vol.get('annualized_percent', 'N/A')}%"
            )
        elif key == "news" and st == "Completed":
            summary = (
                f"Sentiment: {out.get('overall_sentiment', 'Neutral')} | "
                f"Articles: {len(out.get('articles') or [])}"
            )
        elif key == "risk" and st == "Completed":
            mdd = out.get("max_drawdown_percent")
            summary = (
                f"Risk: {out.get('risk_level', 'Moderate')} ({out.get('risk_score', 'N/A')}/100) | "
                f"MDD: {f'-{mdd}%' if isinstance(mdd, (int, float)) else 'N/A'}"
            )
        else:
            summary = agent_messages.get(key) or "Unavailable"

        rows.append(
            {
                "agent": key.capitalize(),
                "agent_key": key,
                "status": st,
                "valid": st == "Completed",
                "summary": summary,
            }
        )

    return {
        "structured_rows": rows,
        "validation_summary": {
            "total": len(required_agents),
            "completed": completed,
            "unavailable": unavailable,
            "all_completed": unavailable == 0 and len(required_agents) > 0,
        },
    }


def _finalize_node(state: SupervisorGraphState) -> Dict[str, Any]:
    raw_outputs = state.get("raw_outputs") or {}
    risk_res = raw_outputs.get("risk") or {}
    conflicts = list(risk_res.get("conflicting_findings") or [])

    fund = raw_outputs.get("fundamental") or {}
    tech = raw_outputs.get("technical") or {}
    news = raw_outputs.get("news") or {}

    consolidated = _safe_call(
        generate_research_report,
        {},
        ticker=state["ticker"],
        market=state["market"],
        period=state["period"],
        risk_tolerance=state.get("risk_tolerance") or "Moderate",
        fundamental_result=fund,
        technical_result=tech,
        news_result=news,
        risk_result=risk_res,
    )

    final_report = {
        "ticker": state["ticker"],
        "market": state["market"],
        "period": state["period"],
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "intent_summary": state.get("intent_summary", ""),
        "validation_summary": state.get("validation_summary", {}),
        "structured_table": state.get("structured_rows", []),
        "conflicts": conflicts,
        "consolidated_report": consolidated,
    }

    return {
        "conflicts": conflicts,
        "report_ready": True,
        "final_report": final_report,
    }


def _build_supervisor_graph():
    graph = StateGraph(SupervisorGraphState)
    graph.add_node("plan", _plan_node)
    graph.add_node("execute_and_retry", _execute_and_retry_node)
    graph.add_node("validate", _validate_node)
    graph.add_node("finalize", _finalize_node)

    graph.add_edge(START, "plan")
    graph.add_edge("plan", "execute_and_retry")
    graph.add_edge("execute_and_retry", "validate")
    graph.add_edge("validate", "finalize")
    graph.add_edge("finalize", END)

    return graph.compile()


_SUPERVISOR_APP = _build_supervisor_graph()


def run_supervisor_orchestration(
    ticker_symbol: str,
    query: str = "",
    period: str = "6 Months",
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
    max_retries: int = 2,
) -> Dict[str, Any]:
    clean_ticker = (ticker_symbol or "").strip().upper()
    norm_market = normalize_market(market or "NSE")
    init_state: SupervisorGraphState = {
        "query": query or f"Full research evaluation for {clean_ticker}",
        "ticker": clean_ticker,
        "market": norm_market,
        "period": period or "6 Months",
        "risk_tolerance": risk_tolerance or "Moderate",
        "max_retries": max(0, int(max_retries)),
        "intent_summary": "",
        "required_agents": [],
        "planned_steps": [],
        "bundle": {},
        "raw_outputs": {},
        "agent_status": {},
        "agent_messages": {},
        "retry_counts": {},
        "task_tracker": [],
        "structured_rows": [],
        "validation_summary": {},
        "conflicts": [],
        "report_ready": False,
        "final_report": {},
    }
    out = _SUPERVISOR_APP.invoke(init_state)
    return {
        "status": "success",
        "orchestrator": "LangGraph Supervisor Agent",
        "ticker": out["ticker"],
        "market": out["market"],
        "period": out["period"],
        "intent_summary": out["intent_summary"],
        "required_agents": out["required_agents"],
        "planned_steps": out["planned_steps"],
        "task_tracker": out["task_tracker"],
        "structured_rows": out["structured_rows"],
        "validation_summary": out["validation_summary"],
        "conflicts": out["conflicts"],
        "report_ready": out["report_ready"],
        "final_report": out["final_report"],
    }


def generate_full_research_report(
    ticker_symbol: str,
    period: str = "6mo",
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
) -> Dict[str, Any]:
    fund = _safe_call(
        analyze_fundamentals,
        {"status": "error", "message": "Fundamental analysis unavailable."},
        ticker_symbol,
        market=market,
    )
    tech = _safe_call(
        analyze_technicals,
        {"status": "error", "message": "Technical analysis unavailable."},
        ticker_symbol,
        period=period,
        market=market,
    )
    company_name = fund.get("company_name") or ticker_symbol
    news = _safe_call(
        analyze_stock_news,
        {
            "status": "error",
            "message": "News sentiment unavailable.",
            "overall_sentiment": "Neutral",
            "articles": [],
            "conflicts": [],
        },
        ticker_symbol,
        company_name=company_name,
        market=market,
    )
    risk = _safe_call(
        analyze_risks,
        {"status": "error", "message": "Risk analysis unavailable.", "risk_level": "Moderate", "risk_score": 50},
        ticker=ticker_symbol,
        market=market,
        risk_tolerance=risk_tolerance,
        fundamental_result=fund,
        technical_result=tech,
        news_result=news,
    )

    ratios = fund.get("ratios_and_metrics") or {}
    fund_text = (
        fund.get("message") or "Insufficient fundamental data."
        if fund.get("status") == "error"
        else (
            f"ML Health: {fund.get('ml_verdict', 'N/A')} ({fund.get('confidence_score', 'N/A')}%) | "
            f"P/E: {ratios.get('pe_ratio', 'N/A')} | "
            f"ROE: {ratios.get('roe_percent', 'N/A')}% | "
            f"D/E: {ratios.get('debt_to_equity', 'N/A')}"
        )
    )

    indicators = tech.get("indicators") or {}
    forecast = tech.get("forecast") or {}
    pred_prices = forecast.get("predicted_prices") or []
    last_pred = pred_prices[-1] if pred_prices else "N/A"
    horizon_days = forecast.get("horizon_days", "N/A")

    tech_text = (
        tech.get("message") or "Insufficient technical data."
        if tech.get("status") == "error"
        else (
            f"Close: {indicators.get('latest_close', 'N/A')} | "
            f"RSI: {indicators.get('rsi_14', 'N/A')} | "
            f"MACD: {indicators.get('macd', 'N/A')} | "
            f"Forecast ({horizon_days}d): {last_pred}"
        )
    )

    news_text = news.get("summary") or f"Sentiment: {news.get('overall_sentiment', 'Neutral')}"

    vol = tech.get("volatility") or {}
    risk_text = (
        risk.get("summary")
        if risk.get("status") == "success"
        else (
            "Insufficient data for volatility risk check."
            if tech.get("status") == "error"
            else f"Annual Volatility: {vol.get('annualized_percent', 'N/A')}% ({str(vol.get('stability', 'unknown')).upper()})"
        )
    )

    consolidated_report = generate_research_report(
        ticker=ticker_symbol,
        market=market,
        period=period,
        risk_tolerance=risk_tolerance,
        fundamental_result=fund,
        technical_result=tech,
        news_result=news,
        risk_result=risk,
    )

    is_strong_fund = fund.get("ml_verdict") == "Strong Fundamentals"
    is_upward_tech = "Upward" in (tech.get("trend_signal") or tech.get("summary") or "")
    conviction = "High Conviction Buy" if (is_strong_fund and is_upward_tech) else "Moderate / Hold"

    summary_combined = " ".join(
        part for part in [fund.get("explanation", ""), tech.get("summary", ""), news_text] if part
    ).strip()

    return {
        "report": {
            "company_name": company_name,
            "symbol": ticker_symbol,
            "market": market,
            "analysis_period": period,
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "chart_series": tech.get("chart_series", []),
            "fundamental_details": fund,
            "technical_details": tech,
            "news_details": news,
            "risk_details": risk,
            "consolidated_report": consolidated_report,
            "cio_synthesis": {
                "conviction": conviction,
                "summary": summary_combined,
            },
            "agents": {
                "fundamental": fund_text,
                "technical": tech_text,
                "news": news_text,
                "risk": risk_text,
            },
        }
    }


async def generate_full_research_report_async(
    ticker_symbol: str,
    period: str = "6mo",
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
) -> Dict[str, Any]:
    return await asyncio.to_thread(
        generate_full_research_report,
        ticker_symbol=ticker_symbol,
        period=period,
        market=market,
        risk_tolerance=risk_tolerance,
    )


async def run_task_with_status_guard(
    db,
    task_obj,
    ticker_symbol: str,
    period: str = "6mo",
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
) -> Dict[str, Any]:
    """Ensures research_tasks never stays stuck in 'processing'."""
    status_out = "failed"
    try:
        task_obj.status = "processing"
        if hasattr(task_obj, "updated_at"):
            task_obj.updated_at = datetime.now(timezone.utc)
        db.commit()

        result = await generate_full_research_report_async(
            ticker_symbol=ticker_symbol,
            period=period,
            market=market,
            risk_tolerance=risk_tolerance,
        )
        status_out = "completed"
        return result
    except Exception as exc:
        logger.exception("Research task %s failed: %s", getattr(task_obj, "id", "?"), exc)
        raise
    finally:
        task_obj.status = status_out
        if hasattr(task_obj, "updated_at"):
            task_obj.updated_at = datetime.now(timezone.utc)
        db.commit()