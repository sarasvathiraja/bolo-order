"""Bolo Order API: retailer voice chat + distributor order desk.

Routes live in app/routes/ by area; this file wires them up and serves the built web app.
"""
import logging
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .deps import store, use_store  # noqa: F401  (re-exported for tests)
from .observability import observe_requests, setup_logging
from .routes import agents, catalogue, chat, diagnostics, insights, orders, public, retailers, staff
from .security import SECURITY_HEADERS

setup_logging()
app = FastAPI(title="Bolo Order", version="1.3")
log = logging.getLogger("bolo")
if settings.demo_mode:
    log.warning("DEMO_MODE is on: the retailer chat is open%s. Set DEMO_MODE=false and OPERATOR_PASSWORD "
                "for a real deployment.", "" if settings.operator_password else " and the order desk needs no login")

# Order matters: /api/retailers/dues (staff) before /api/retailers/{rid}/... (chat).
for r in (public, staff, retailers, orders, insights, catalogue, agents, diagnostics, chat):
    app.include_router(r.router)


@app.exception_handler(RequestValidationError)
async def _invalid(request: Request, exc: RequestValidationError):
    """422 with where and why only: the sent values (input, ctx) are dropped, so NaN or huge bodies can't break the reply
    or be echoed back."""
    errors = [{"type": e.get("type"), "loc": [x if isinstance(x, (str, int)) else str(x) for x in e.get("loc", ())],
               "msg": str(e.get("msg", ""))} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors})


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_not_found(path: str):
    """A wrong API address is a clear 404, not the web page."""
    raise HTTPException(404, "Not found")


@app.middleware("http")
async def _observe(request: Request, call_next):
    return await observe_requests(request, call_next, SECURITY_HEADERS)


# The built web app (copied in by the Dockerfile) is served from /
WEB = Path(os.getenv("WEB_DIR", Path(__file__).resolve().parents[1] / "static"))
if WEB.exists():
    app.mount("/assets", StaticFiles(directory=WEB / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = (WEB / path).resolve()
        inside = f.is_relative_to(WEB.resolve())  # never serve files outside the web folder
        return FileResponse(f if path and inside and f.is_file() else WEB / "index.html")
