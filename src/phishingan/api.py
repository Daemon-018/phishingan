"""FastAPI application and JSON API."""

from __future__ import annotations

import json
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import os
import secrets

import time
from collections import defaultdict, deque

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import __version__
from .config import DATA_DIR, REPORTS_DIR, WEB_DIR
from .samples import get_samples
from .scanner import Scanner

ALERTS_PATH = DATA_DIR / "alerts.json"


class ScanRequest(BaseModel):
    text: str = Field(..., min_length=10, max_length=50_000)
    html: str | None = Field(default=None, max_length=200_000)
    log_alert: bool = Field(default=False)
    source: str = Field(default="web", max_length=40)


class AlertCreate(BaseModel):
    title: str = Field(default="Scanned message", max_length=200)
    url: str = Field(default="", max_length=2000)
    sender: str = Field(default="Unknown sender", max_length=200)
    verdict: Literal["phishing", "suspicious", "legitimate"]
    risk_score: int = Field(..., ge=0, le=100)
    reasons: list[dict] = Field(default_factory=list)
    source: str = Field(default="extension", max_length=40)
    text_preview: str = Field(default="", max_length=500)


class AlertUpdate(BaseModel):
    status: Literal["open", "resolved", "false_positive", "blocked"]


def _seed_alerts() -> list[dict]:
    now = datetime.now(timezone.utc)
    return [
        {
            "id": "alt-1001",
            "title": "Urgent: Verify your Microsoft 365 password now",
            "sender": "security-alert@micr0soft-support.tk",
            "url": "hxxps://micr0soft-support[.]tk/auth/login",
            "verdict": "phishing",
            "risk_score": 94,
            "status": "open",
            "source": "extension",
            "created_at": now.isoformat(),
            "text_preview": "Your account will be suspended in 2 hours unless you verify your credentials immediately.",
            "reasons": [
                {"category": "urgency", "label": "Urgency / account suspension threat", "detail": "Pressures user with a 2-hour deadline."},
                {"category": "url", "label": "Look-alike brand domain (.tk)", "detail": "Uses micr0soft-support.tk instead of microsoft.com."},
            ],
        },
        {
            "id": "alt-1002",
            "title": "Campus IT: Mandatory MFA token reset",
            "sender": "it-helpdesk@university-portal-verify.xyz",
            "url": "hxxps://192.0.2.44/mfa-reset",
            "verdict": "phishing",
            "risk_score": 89,
            "status": "blocked",
            "source": "extension",
            "created_at": now.isoformat(),
            "text_preview": "Students must re-enter their campus login and OTP code to keep email access.",
            "reasons": [
                {"category": "url", "label": "Raw IP address in login link", "detail": "Links directly to 192.0.2.44 instead of official domain."},
                {"category": "credential", "label": "Requests password and OTP", "detail": "Asks for sensitive authentication codes."},
            ],
        },
        {
            "id": "alt-1003",
            "title": "Invoice #48219 overdue — immediate wire required",
            "sender": "billing@vendor-payments-fast.com",
            "url": "hxxps://bit.ly/3xFakeInv",
            "verdict": "suspicious",
            "risk_score": 61,
            "status": "open",
            "source": "web",
            "created_at": now.isoformat(),
            "text_preview": "Please process the attached invoice today to avoid late penalties.",
            "reasons": [
                {"category": "url", "label": "URL shortener hides destination", "detail": "Uses bit.ly link in a payment request."},
                {"category": "financial", "label": "Payment urgency language", "detail": "Pressures immediate wire transfer."},
            ],
        },
        {
            "id": "alt-1004",
            "title": "Weekly GitHub security digest",
            "sender": "noreply@github.com",
            "url": "hxxps://github.com/settings/security",
            "verdict": "legitimate",
            "risk_score": 8,
            "status": "resolved",
            "source": "extension",
            "created_at": now.isoformat(),
            "text_preview": "Summary of Dependabot alerts and repository security updates for this week.",
            "reasons": [],
        },
    ]


def _load_alerts() -> list[dict]:
    if not ALERTS_PATH.exists():
        return _seed_alerts()
    try:
        data = json.loads(ALERTS_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else _seed_alerts()
    except Exception:
        return _seed_alerts()


def _save_alerts(alerts: list[dict]) -> None:
    ALERTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    ALERTS_PATH.write_text(json.dumps(alerts[:200], indent=2), encoding="utf-8")


def _summarize_alerts(alerts: list[dict]) -> dict:
    total = len(alerts)
    phishing = sum(1 for a in alerts if a.get("verdict") == "phishing")
    suspicious = sum(1 for a in alerts if a.get("verdict") == "suspicious")
    legitimate = sum(1 for a in alerts if a.get("verdict") == "legitimate")
    open_count = sum(1 for a in alerts if a.get("status") == "open")
    resolved = sum(1 for a in alerts if a.get("status") in {"resolved", "blocked"})
    avg_risk = round(sum(a.get("risk_score", 0) for a in alerts) / total, 1) if total else 0.0
    return {
        "total": total,
        "phishing": phishing,
        "suspicious": suspicious,
        "legitimate": legitimate,
        "open": open_count,
        "resolved": resolved,
        "avg_risk_score": avg_risk,
    }


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.scanner = Scanner()
    app.state.alerts = _load_alerts()
    yield


app = FastAPI(
    title="PhishinGAN",
    version=__version__,
    description="Explainable detection of AI-generated phishing messages.",
    lifespan=lifespan,
)

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "PHISHINGAN_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000",
    ).split(",")
    if origin.strip()
]

AUTH_MODE = os.getenv("PHISHINGAN_AUTH_MODE", "required").strip().lower()
API_TOKEN = os.getenv("PHISHINGAN_API_TOKEN", "")
RATE_LIMIT_MAX = int(os.getenv("PHISHINGAN_RATE_LIMIT_MAX", "60"))
RATE_LIMIT_WINDOW_S = int(os.getenv("PHISHINGAN_RATE_LIMIT_WINDOW_S", "60"))
_REQUEST_LOG: dict[str, deque[float]] = defaultdict(deque)


def verify_api_token(authorization: str | None = Header(default=None)) -> None:
    """Fail-closed Bearer token auth for protected endpoints.

    Set PHISHINGAN_AUTH_MODE=dev explicitly for unauthenticated local development.
    """
    if AUTH_MODE == "dev" and not API_TOKEN:
        return
    if not API_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="API authentication token is not configured. Set PHISHINGAN_API_TOKEN or PHISHINGAN_AUTH_MODE=dev for local development.",
        )
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    provided = authorization.removeprefix("Bearer ").strip()
    if not secrets.compare_digest(provided, API_TOKEN):
        raise HTTPException(status_code=403, detail="Invalid API token")


def rate_limit(request: Request) -> None:
    """Simple per-client sliding-window rate limiter."""
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    bucket = _REQUEST_LOG[client_ip]
    cutoff = now - RATE_LIMIT_WINDOW_S
    while bucket and bucket[0] < cutoff:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_MAX:
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    bucket.append(now)


app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Content-Type", "Authorization"],
)

app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(WEB_DIR / "index.html")


@app.get("/api/health")
def health() -> dict:
    scanner: Scanner = app.state.scanner
    return {
        "status": "ok",
        "version": __version__,
        "model_available": scanner.model_available,
        "model_error": scanner.model_error,
    }


@app.get("/api/samples")
def samples() -> dict:
    return {"samples": get_samples()}


@app.get("/api/metrics", dependencies=[Depends(verify_api_token)])
def metrics() -> dict:
    metrics_file = Path(REPORTS_DIR) / "metrics.json"
    model_metrics = {}
    if metrics_file.exists():
        try:
            model_metrics = json.loads(metrics_file.read_text(encoding="utf-8"))
        except Exception:
            model_metrics = {}
    alerts = getattr(app.state, "alerts", _load_alerts())
    return {
        "model_metrics": model_metrics,
        "alert_summary": _summarize_alerts(alerts),
    }


@app.get("/api/alerts", dependencies=[Depends(verify_api_token)])
def list_alerts(verdict: str | None = None, status: str | None = None) -> dict:
    alerts = getattr(app.state, "alerts", _load_alerts())
    filtered = alerts
    if verdict:
        filtered = [a for a in filtered if a.get("verdict") == verdict]
    if status:
        filtered = [a for a in filtered if a.get("status") == status]
    return {
        "alerts": filtered,
        "summary": _summarize_alerts(alerts),
    }


@app.post("/api/alerts", dependencies=[Depends(verify_api_token)])
def create_alert(payload: AlertCreate) -> dict:
    alerts = getattr(app.state, "alerts", _load_alerts())
    alert = {
        "id": f"alt-{uuid.uuid4().hex[:8]}",
        "title": payload.title,
        "sender": payload.sender,
        "url": payload.url,
        "verdict": payload.verdict,
        "risk_score": payload.risk_score,
        "status": "open" if payload.verdict in {"phishing", "suspicious"} else "resolved",
        "source": payload.source,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "text_preview": payload.text_preview,
        "reasons": payload.reasons[:6],
    }
    alerts.insert(0, alert)
    app.state.alerts = alerts[:200]
    _save_alerts(app.state.alerts)
    return {"alert": alert, "summary": _summarize_alerts(app.state.alerts)}


@app.patch("/api/alerts/{alert_id}", dependencies=[Depends(verify_api_token)])
def update_alert(alert_id: str, payload: AlertUpdate) -> dict:
    alerts = getattr(app.state, "alerts", _load_alerts())
    for alert in alerts:
        if alert.get("id") == alert_id:
            alert["status"] = payload.status
            _save_alerts(alerts)
            return {"alert": alert, "summary": _summarize_alerts(alerts)}
    raise HTTPException(status_code=404, detail="Alert not found")


@app.post("/api/scan", dependencies=[Depends(verify_api_token), Depends(rate_limit)])
def scan(request: ScanRequest) -> dict:
    scanner: Scanner = app.state.scanner
    try:
        result = scanner.analyze(request.text, request.html)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if request.log_alert:
        alerts = getattr(app.state, "alerts", _load_alerts())
        first_line = request.text.strip().splitlines()[0][:120]
        first_url = result["urls"][0]["defanged"] if result.get("urls") else ""
        alert = {
            "id": f"alt-{uuid.uuid4().hex[:8]}",
            "title": first_line or "Scanned message",
            "sender": "Scanned input",
            "url": first_url,
            "verdict": result["verdict"],
            "risk_score": result["risk_score"],
            "status": "open" if result["verdict"] in {"phishing", "suspicious"} else "resolved",
            "source": request.source,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "text_preview": request.text.strip()[:220],
            "reasons": result.get("reasons", [])[:5],
        }
        alerts.insert(0, alert)
        app.state.alerts = alerts[:200]
        _save_alerts(app.state.alerts)
        result["logged_alert_id"] = alert["id"]

    return result
