from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.fundamental_agent import analyze_fundamentals
from app.services.news_agent import analyze_stock_news
from app.services.risk_agent import analyze_risks
from app.services.supervisor_agent import (
    generate_full_research_report,
    run_supervisor_orchestration,
)
from app.services.technical_agent import analyze_technicals

router = APIRouter(prefix="/api/agents", tags=["AI Research Agents"])


def _normalize_yf_symbol(ticker: str, market: str) -> str:
    sym = ticker.strip().upper()
    mkt = market.strip().upper()
    if mkt == "NSE" and not sym.endswith((".NS", ".BO")):
        return f"{sym}.NS"
    if mkt == "BSE" and not sym.endswith((".NS", ".BO")):
        return f"{sym}.BO"
    return sym


class SupervisorRunRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=30)
    query: str = Field(default="", max_length=500)
    market: str = Field(default="NSE", max_length=30)
    period: str = Field(default="6 Months", max_length=30)
    risk_tolerance: str = Field(default="Moderate", max_length=30)
    max_retries: int = Field(default=2, ge=0, le=5)


@router.get("/fundamental/{ticker}")
def get_fundamental(ticker: str, market: str = "NSE"):
    return analyze_fundamentals(ticker.upper(), market=market)


@router.get("/technical/{ticker}")
def get_technical(ticker: str, period: str = "6mo", market: str = "NSE"):
    return analyze_technicals(ticker.upper(), period=period, market=market)


@router.get("/news/{ticker}")
def get_news_sentiment(ticker: str, market: str = "NSE", company_name: str | None = None):
    normalized_ticker = _normalize_yf_symbol(ticker, market)
    return analyze_stock_news(
        normalized_ticker,
        company_name=company_name,
        market=market.upper(),
    )


@router.get("/risk/{ticker}")
def get_risk_analysis(
    ticker: str,
    market: str = "NSE",
    period: str = "6mo",
    risk_tolerance: str = "Moderate",
):
    normalized_ticker = _normalize_yf_symbol(ticker, market)
    mkt_upper = market.strip().upper()

    try:
        fund_res = analyze_fundamentals(normalized_ticker, market=mkt_upper)
    except Exception:
        fund_res = {}

    try:
        tech_res = analyze_technicals(normalized_ticker, period=period, market=mkt_upper)
    except Exception:
        tech_res = {}

    try:
        news_res = analyze_stock_news(normalized_ticker, market=mkt_upper)
    except Exception:
        news_res = {}

    return analyze_risks(
        ticker=normalized_ticker,
        market=mkt_upper,
        risk_tolerance=risk_tolerance,
        fundamental_result=fund_res if isinstance(fund_res, dict) else {},
        technical_result=tech_res if isinstance(tech_res, dict) else {},
        news_result=news_res if isinstance(news_res, dict) else {},
    )


@router.post("/supervisor/run")
def run_supervisor(req: SupervisorRunRequest):
    normalized_ticker = _normalize_yf_symbol(req.ticker, req.market)
    return run_supervisor_orchestration(
        ticker_symbol=normalized_ticker,
        query=req.query,
        period=req.period,
        market=req.market.strip().upper(),
        risk_tolerance=req.risk_tolerance,
        max_retries=req.max_retries,
    )


@router.get("/report/{ticker}")
def get_full_report(
    ticker: str,
    period: str = "6mo",
    market: str = "NSE",
    risk_tolerance: str = "Moderate",
):
    normalized_ticker = _normalize_yf_symbol(ticker, market)
    return generate_full_research_report(
        ticker_symbol=normalized_ticker,
        period=period,
        market=market.strip().upper(),
        risk_tolerance=risk_tolerance,
    )