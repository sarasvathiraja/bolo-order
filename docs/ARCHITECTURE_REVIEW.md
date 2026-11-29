# Bolo Order: architecture and code review

Review of the Round 2 hackathon build (backend `backend/app`, web `web/src`, Docker setup), done on 27 Nov 2026. Scope: what is safe for a demo, and what must change before production. Numbers below come from the test suite and probes run on this code, not estimates, unless marked "not measured".

| Snapshot | Value |
|---|---|
| Code | ~1,050 lines Python, ~420 lines React/JS |
| Tests | 30 end-to-end tests, 84% backend line coverage |
| AI calls per order | 0 with no keys; 1 LLM call + optional 1 speech call + 1 voice call per reply with keys |
| Prompt size | ~950 input tokens per interpretation call (40-product catalogue) |

---

## Phase 1: tech stack

| Layer | Choice | Adoption | LTS / maturity | Dev velocity | Ops burden (10 = light) | Why chosen | Hidden risk at scale | What large teams use |
|---|---|---|---|---|---|---|---|---|
| API | Python 3.12, FastAPI 0.115, Uvicorn | 9 | 8 | 9 | 8 | Fast to build, typed models, auto OpenAPI | Sync handlers run in a ~40-thread pool; blocking AI calls (up to 12–30 s) can exhaust it | FastAPI/async or Go/Java services behind a queue for slow calls |
| Database | MongoDB 7 (pymongo 4.10, sync) | 9 | 9 | 9 | 6 | Flexible order/line documents, easy tenancy field | No transactions used; read-modify-write on documents; unbounded `messages` and `usage` | Postgres for money/stock (ACID), Mongo/Dynamo for chat history |
| Web | React 18 + Vite 6 | 10 | 9 | 9 | 9 | Standard, fast builds | Polling every 3–4 s per open screen | Same, with server push (SSE/WebSocket) |
| AI interpretation | Groq (Llama 3.3 70B, JSON mode), optional | 6 | 6 | 9 | 8 | Free tier, very fast inference | Model names get deprecated; no eval set | Managed LLM behind a gateway with versioned prompts and evals |
| Speech in / out | Sarvam Saaras v3 / Bulbul v3; Groq Whisper; browser Web Speech | 6 | 6 | 8 | 8 | Indian accents and Hinglish, rupee pricing | 30 s sync limit; vendor dependency | Same vendors plus a second provider for failover |
| Runtime | Docker Compose (app + Mongo) | 10 | 9 | 9 | 8 | One-command start (hackathon rule) | Single node, no secrets manager | Kubernetes/ECS, managed DB, secret store |
| Cache / messaging | None | – | – | – | – | Not needed for a demo | WhatsApp webhooks need a queue and retries | SQS/Kafka + workers; Redis for hot catalogue |

Overall stack fit for a hackathon: strong. For production the two structural changes are a queue in front of slow AI calls, and a transactional store (or Mongo transactions) for stock, credit and order state.

---

## Phase 2: code review

### Found by probing the running code (and fixed in this build)

| # | Severity | Issue | Evidence (probe) | Fix applied |
|---|---|---|---|---|
| 1 | 🔴 | Credit limit could be bypassed by placing several orders | Retailer with ₹3,500 left placed 3 orders of ₹2,112, all accepted | Credit now counts unbilled open orders (`Store.retailer().open`); billing moves value to outstanding |
| 2 | 🔴 | Stock oversold across orders | Two retailers each ordered all 900 Bourbon units, both accepted | Available stock = on hand − units committed by open orders (`Store.catalogue()`) |
| 3 | 🔴 | Restart could wipe all data if the catalogue changed | Added 1 product, restarted: all orders deleted (from an earlier repair fix) | Seed only when the database is new; unique indexes stop double seeding |
| 4 | 🔴 | Double seeding on first start (race) | 10 retailers / 80 products on first Docker run | Lock around first connection + unique indexes |
| 5 | 🟡 | Duplicate order possible if two "haan" arrive at once (real Mongo) | Check-then-insert without a unique key | Unique index on `idempotency_key`; insert returns the existing order |
| 6 | 🟡 | Lost update on concurrent approve/reject/substitute | Read-modify-replace with no version check | Compare-and-set on status (`save_order(expect_status=...)`) |
| 7 | 🟡 | "0 carton" accepted as a ₹0 line; 9,999 cartons not questioned for new items | Probes 2 and 3 | 0 = missing quantity (asks); 50+ confirmed even without history |
| 8 | 🟡 | CSV formula injection in billing export | Name `=HYPERLINK(...)` exported as a live formula | Cells starting `= + - @` are prefixed with `'` |
| 9 | 🟡 | Unbounded input: 90,000-character message, 30 MB audio upload | Probes 6 and 14 | 500-char messages, 2 MB audio (413), retailer checked |
| 10 | 🟡 | AI failures were silent | `except Exception` with no log | Logged with reason; prompt version stored with model output |
| 11 | 🟡 | Container ran as root, no health check | Dockerfile | Non-root user, `HEALTHCHECK` on `/api/health` |

### Still open (acceptable for the demo, must fix before production)

| # | Severity | Issue | Risk | Fix | Effort |
|---|---|---|---|---|---|
| A | 🔴 | **No authentication or authorisation.** `retailer_id` comes from the client; any caller can read balances, approve orders, reset data | Data leak, fraud, total data loss | Retailer identity from the WhatsApp sender number (signed webhook); operator login (OIDC) with roles; tenant from the token, never from the request. `DEMO_MODE=false` disables reset. | M (3–5 days) |
| B | 🔴 | **No rate limiting or cost guard** on AI and voice endpoints | Cost abuse of paid APIs | Per-tenant/per-retailer rate limits at the gateway; daily AI budget with alerting | S |
| C | 🔴 | **Conversation state is read-modify-write**; two messages from the same retailer at once can overwrite each other | Lost answers in a busy chat | Per-retailer serial processing (queue partition by retailer) or a version field with retry | M |
| D | 🟡 | Slow AI calls run inside request threads | Thread-pool exhaustion under load | Webhook returns 200 at once; worker consumes a queue (same pattern as the JAiNE ingestion webhook) | M |
| E | 🟡 | Money stored as float rupees | Rounding drift in totals | Integer paise throughout | S |
| F | 🟡 | Catalogue and open orders are loaded per message; `/api/metrics` scans all orders every 4 s per screen | Fine at 40 SKUs; slow at 10k SKUs / many screens | Cache catalogue per tenant; maintain counters on write; push updates via SSE | M |
| G | 🟡 | `conversation.handle` and `answer` are long branch-heavy functions | Hard to change safely | Small state machine: one handler per mode | S–M |
| H | 🟡 | Mongo has no auth; no backups; PII (phones, balances) not classified | DPDP Act exposure | Managed Mongo with auth/TLS, backups, retention policy, consent notice | M |
| I | 🟢 | No unit tests for the parser on real voice-note text; no frontend tests; no load test | Regressions in Hinglish parsing | Golden set of 200 real notes; Playwright smoke test; k6 load test | S–M |
| J | 🟢 | "-5 carton" read as 5 | Minor | Treat a leading minus as unclear | XS |

### Amazon Leadership Principles

| Principle | Score | Why |
|---|---|---|
| Bias for Action | 9/10 | Working end-to-end flow, runs with one command, no keys needed |
| Dive Deep | 8/10 | Edge cases probed and fixed with regression tests; open items are written down |
| Frugality | 9/10 | Free tiers, rules-first, AI only where it adds value, cost per order shown live |
| Operational Excellence | 5/10 | Logs and health check now exist; still no metrics, tracing, alerts, auth or backups |

---

## Phase 3: AI components and prompts

### Inventory

| Component | Model / API | Purpose | Input | Output | Fallback |
|---|---|---|---|---|---|
| Order interpreter (`ai.interpret`) | Groq `openai/gpt-oss-120b` (configurable via `GROQ_MODEL`), JSON mode, temperature 0, low reasoning effort | Turn a transcript into order lines | Transcript + catalogue + retailer's approved phrases + last order | JSON per line: phrase, SKU candidates, quantity, unit, size, product and pack confidence, unclear | Rule-based parser (`engine.build_rules`) on timeout, HTTP error, bad JSON or no key |
| Speech-to-text (`ai.transcribe`) | Sarvam `saaras:v3` (mode `translit`), else Groq `whisper-large-v3-turbo` | Voice note → Latin-script Hinglish | Audio ≤ 2 MB (~30 s) | Transcript text | Next provider → browser Web Speech → typing / sample notes |
| Voice reply (`ai.speak`) | Sarvam `bulbul:v3`, speaker `shubh`, `hi-IN` | Speak each reply | Reply text ≤ 1,500 chars | Base64 WAV | Browser speech synthesis |

There are no agents or multi-step LLM loops: one LLM call per order message, then deterministic code. That is the right shape for a transaction system.

### Prompt audit (interpreter)

| Check | Status | Note |
|---|---|---|
| Role definition | 🟡 | Role is stated in the user message; there is no separate system message |
| Few-shot examples | 🔴 | None. 3–5 worked examples (ambiguous "tel", pack size, noisy note, non-order) would raise accuracy most per token |
| Output format constraints | ✅ | JSON mode + explicit schema + "only SKUs from the catalogue" |
| Edge cases | ✅ | Ambiguity, pack uncertainty, size words, unclear speech, non-orders, Hindi numbers |
| Output validation before use | ✅ | Unknown SKUs dropped; 0.8 product and pack bar; rules decide stock, price, credit; nothing is placed without "haan" |
| Injection surface | 🟡 | The transcript is inserted into the prompt. Impact is contained because the model can only choose catalogue SKUs and the retailer confirms; quantity sanity checks catch absurd numbers. Add: delimit the transcript, strip control text, cap length (done: 500 chars) |
| Versioning | 🟡 | `PROMPT_VERSION` stored with each model output; prompts not yet in a registry |
| Logging | 🟡 | Raw output stored on the order; failures logged; no latency/token logging |
| Timeouts / retries | 🟡 | 12 s timeout, no retry (fallback instead); add one fast retry and a circuit breaker |

### Token efficiency

| Item | Now | Opportunity |
|---|---|---|
| Input tokens per call | ~950 (40 SKUs) | Grows linearly with the catalogue: ~25 tokens per SKU, so 10k SKUs would not fit. Send a shortlist of 10–30 SKUs from text/phonetic/vector search instead (also more accurate) |
| Output tokens | ~100–250 | Fine |
| Caching | Catalogue block comes first and is static per distributor | Eligible for provider prompt caching; cache identical transcripts per retailer for repeat orders |
| Batching | Not applicable (interactive) | Batch offline re-scoring for the eval set |

---

## Phase 4: improvements and roadmap

### What is working well (patterns that will age well)

1. **AI proposes, rules decide.** The model can only nominate catalogue SKUs; stock, price, credit and validity are deterministic. This is the same separation used in payment and fraud systems.
2. **Graceful degradation at every layer.** Speech: Sarvam → Groq → browser. Interpretation: LLM → rules. The product works with zero keys.
3. **Human-in-the-loop at the right points.** Retailer confirms ("haan"); operator reviews exceptions; learning only from approved corrections. No silent self-learning.
4. **Idempotency and auditability.** Idempotency key per confirmed draft, now enforced by a unique index; every state change is in the order's audit trail.
5. **Tenant field on every record** and indexes keyed by `distributor_id`, so multi-distributor is a data change, not a rewrite.
6. **Tests that exercise the whole flow**, including AI output validation and failure fallbacks.

### Improvement opportunities by ROI (impact ÷ effort)

| Rank | Change | Impact | Effort |
|---|---|---|---|
| 1 | Few-shot examples in the interpreter prompt | High accuracy gain | XS |
| 2 | Golden set of 200 real voice notes + accuracy script per prompt version | Measurable quality | S |
| 3 | Authentication (WhatsApp sender identity + operator login) | Removes the biggest production blocker | M |
| 4 | Rate limits and AI budget guard | Cost safety | S |
| 5 | Structured JSON logs + request IDs + latency/token metrics | Debuggability | S |
| 6 | Money in integer paise | Correctness | S |
| 7 | Queue between webhook and AI workers; per-retailer ordering | Reliability under load | M |
| 8 | Catalogue shortlist retrieval (text + phonetic + vector) | Scales to 10k+ SKUs | M |
| 9 | Server push instead of polling; counters for metrics | Lower load, live dashboard | M |
| 10 | Managed Mongo with auth, backups, retention (DPDP) | Compliance | M |

### World-class gap analysis

| Dimension | Bolo Order today | World-class standard (Amazon / Flipkart / Anthropic-style) | Gap |
|---|---|---|---|
| Latency P99 | Not measured. Rules path is sub-second locally; AI path bounded by 12 s timeout | Acknowledge < 1 s; full reply P99 < 3–5 s; per-stage SLOs | Add timing metrics and an SLO dashboard |
| Test coverage | 30 end-to-end tests; 84% backend lines; no frontend or load tests | 80%+ with unit, contract, integration, load and chaos tests in CI | Add parser unit tests, Playwright smoke, k6 load, CI gate |
| Prompt evaluation | None automated | Versioned prompts, golden sets, regression gates, online sampling with human review | Golden set + accuracy script per `PROMPT_VERSION` |
| Error rate | Not measured; failures logged | Error budgets per endpoint with alerting | Count 4xx/5xx and AI fallbacks per tenant |
| Observability | Access logs, warnings, health check, audit trail | Structured logs, distributed tracing, RED metrics, alerting, runbooks | OpenTelemetry + metrics + alerts |
| Security | Input limits, non-root container, CSV-safe export, no secrets in code | AuthN/Z, rate limits, secret manager, encryption, threat model, pen test | Auth and rate limiting first |

**Verdict:** for a hackathon prototype the architecture is sound and unusually careful about correctness (confirmation, idempotency, validation, human review). The production path is clear and mostly additive: identity, rate limits, a queue, and measurement.

---

## Update: production hardening (27 Nov, same day)

Follow-up changes after this review. Tests: 48 passing, 87% backend line coverage. One more bug was found by the new parser tests ("do bade packet" was not read as 2) and fixed.

| Item from this review | Status | What changed |
|---|---|---|
| A. No authentication | ✅ Order desk | Staff login (`OPERATOR_PASSWORD`) issues a signed 12-hour session pass that guards all distributor endpoints; login is rate-limited; open only in `DEMO_MODE`; refuses to run open otherwise. Retailer identity from WhatsApp is still 📋 (pilot). |
| B. No rate limiting | ✅ | Per-client token buckets: chat 30/min, voice 20/min (in-process; Redis/gateway when scaled out) |
| C. Conversation lost updates | ✅ Single instance | One message at a time per retailer (lock); multi-instance needs queue partitioning by retailer 📋 |
| D. Slow AI calls in request threads | 📋 | Bounded by timeout, retry and circuit breaker; a queue arrives with the WhatsApp webhook |
| E. Money as float | ✅ Not an issue | Prices are whole rupees stored as integers; totals stay integers |
| F. Reload per message, polling | 🟡 Partly | Prompt now sends a shortlist (~840 tokens incl. examples, vs ~950 before); caching and server push 📋 |
| G. Long conversation handler | ✅ | Split into one handler per state (`on_idle`, `on_ask`, `on_confirm`, `on_badlo`, `on_nahi`) |
| H. Mongo auth, backups, DPDP | 📋 | Infrastructure item; public retailer list now hides balances |
| I. Tests, CI, load tests | ✅ / 📋 | Parser, security, AI-pipeline tests; GitHub Actions CI (tests, eval, web build, Docker build). Load test 📋 |
| J. "-5 carton" | ✅ | Treated as a missing quantity; the retailer is asked |
| Prompt: no system role, no examples | ✅ | System message, 3 few-shot examples, transcript in `<transcript>` tags and declared untrusted, `PROMPT_VERSION=interpret-v2` |
| AI: no retry or breaker | ✅ | One retry on timeout/429/5xx; breaker skips the AI for 60 s after 3 failures; counters at `/api/ops` |
| Observability | ✅ Basic | JSON logs with request IDs, per-route counts, 5xx and p50/p95/p99 latency at `/api/ops` |
| Security headers | ✅ | CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy |
| Prompt evaluation | ✅ Starter | `backend/eval/golden.jsonl` (17 cases) + `run_eval.py`; rules engine scores 25/25 lines. This set was written alongside the parser, so it shows regressions, not real-world accuracy: grow it with real voice notes. |

Updated Leadership Principles score: **Operational Excellence 7/10** (was 5): logs, metrics, health checks, CI and evals exist; alerting, tracing and backups are the remaining gap.
