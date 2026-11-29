"""Structured JSON logs with request IDs, and simple in-process metrics.

Production would export the same signals with OpenTelemetry/Prometheus; the shape is the same.
"""
import contextvars
import json
import logging
import threading
import time
import uuid
from collections import defaultdict, deque

request_id = contextvars.ContextVar("request_id", default="-")


class JsonFormatter(logging.Formatter):
    def format(self, record):
        out = {"ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"), "level": record.levelname,
               "logger": record.name, "msg": record.getMessage(), "request_id": request_id.get()}
        for k in ("route", "status", "ms", "event"):
            if hasattr(record, k):
                out[k] = getattr(record, k)
        if record.exc_info:
            out["error"] = self.formatException(record.exc_info)
        return json.dumps(out, ensure_ascii=False)


def setup_logging():
    h = logging.StreamHandler()
    h.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [h]
    root.setLevel(logging.INFO)


class Metrics:
    """Counts and latency per route (last 500 requests), plus named counters such as AI fallbacks."""

    def __init__(self):
        self._lock = threading.Lock()
        self.reset()

    def reset(self):
        self.requests, self.errors = defaultdict(int), defaultdict(int)
        self.latency = defaultdict(lambda: deque(maxlen=500))
        self.counters = defaultdict(int)

    def observe(self, route, status, ms):
        with self._lock:
            self.requests[route] += 1
            if status >= 500:
                self.errors[route] += 1
            self.latency[route].append(ms)

    def incr(self, name, n=1):
        with self._lock:
            self.counters[name] += n

    def snapshot(self):
        def pct(xs, p):
            xs = sorted(xs)
            return round(xs[min(len(xs) - 1, int(p * len(xs)))], 1) if xs else None

        with self._lock:
            routes = {r: {"requests": self.requests[r], "errors_5xx": self.errors[r],
                          "p50_ms": pct(self.latency[r], .5), "p95_ms": pct(self.latency[r], .95),
                          "p99_ms": pct(self.latency[r], .99)} for r in self.requests}
            return {"routes": routes, "counters": dict(self.counters)}


metrics = Metrics()
log = logging.getLogger("bolo.http")


async def observe_requests(request, call_next, extra_headers):
    """Middleware body: request ID, timing, metrics, access log, security headers."""
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    token = request_id.set(rid)
    start = time.perf_counter()
    status, response = 500, None
    try:
        response = await call_next(request)
        status = response.status_code
        return response
    finally:
        ms = (time.perf_counter() - start) * 1000
        route = request.scope.get("route")
        name = f"{request.method} {route.path if route else request.url.path}"
        if request.url.path.startswith("/api/"):
            metrics.observe(name, status, ms)
            log.info("request", extra={"route": name, "status": status, "ms": round(ms, 1)})
        if response is not None:
            response.headers["x-request-id"] = rid
            for k, v in extra_headers.items():
                response.headers.setdefault(k, v)
        request_id.reset(token)
