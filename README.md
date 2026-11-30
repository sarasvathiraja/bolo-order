# Bolo Order

**Voice ordering for kirana stores and their distributors.**

Built for **India Runs on Voice** (Scaler × Wispr Flow), theme: *Livelihoods and small business*.

**▶ Demo video (3 min):** link in the submission form (YouTube)

![The shop's chat on the left and the distributor's order desk on the right: a spoken order becomes order BO-1001, ready for billing](docs/demo.png)

## What it does

1. **The shop owner speaks the order** in Tamil, Hindi or Hinglish, the way they already talk to the distributor ("laal wala sabun 5 carton…"). If something is unclear, like which oil or which pack size, Bolo Order asks instead of guessing.
2. **The distributor gets a checked order, not a voice note to retype.** Every line is matched to a product and checked against stock, price and the shop's credit limit, and the shop confirms it with a "haan".
3. **The AI Team drafts the next steps; a person approves each one.** It drafts reorder and payment reminders in the shop's own language, and Ask Bolo answers questions like "who owes the most?" It never changes orders, prices or payments.

**Tests:** 221 backend tests and 13 web tests, all passing ([how to run them](#tests)).

## Run it

```bash
docker compose up --build
```

Open **http://localhost:8010** and choose **Retailer and desk side by side** on the sign-in page. No keys are needed: without an AI key, the rules engine runs the whole flow and the dashboard says "AI key not set".

Optional: copy `.env.example` to `.env` and add free keys, then run `docker compose up --build` again:

| Key | Turns on |
|---|---|
| `SARVAM_API_KEY` | Indian-language speech-to-text (Saaras) and a natural Hindi voice for replies (Bulbul) |
| `GROQ_API_KEY` | AI interpretation of the order (LLM returns JSON per line); backup speech-to-text |

The dashboard shows which provider is active for interpretation, speech-to-text and voice.

## Try the core flow (2 minutes)

| Step | Do this | What happens |
|---|---|---|
| 1 | Open **Try a sample** and tap **1 · Order in Hinglish** (or hold the mic and say it) | "Bhai, laal wala sabun 5 carton, Surf ke 2 bade packet, aur tel ke 10 dabbe bhej dena" |
| 2 | Answer **Fortune** | It asked "Tel kaunsa chahiye, Fortune ya Saffola?" instead of guessing |
| 3 | Tap **Haan** | Read-back with total and credit; the order appears on the dashboard as *Ready for billing* |
| 4 | Tap **2 · Local name**, choose **80 g**, then **Haan** | "Gulabi tikki" isn't in the catalogue, so the order goes to *Needs review* |
| 5 | On the desk, open the order, pick **Lux 100 g** for "Gulabi tikki", tap **Use Lux 100 g**, then **Approve order** | The retailer is told it's accepted; the phrase is learned for this retailer |
| 6 | Tap **2 · Local name** again | "Gulabi tikki" is now recognised as Lux 100 g, with no question |

Retailers can also ask by voice, without placing an order:

| Say | Reply |
|---|---|
| "Mera balance kitna hai?" | Outstanding, credit limit and how much they can still order |
| "Mera order kahan hai?" | Latest order ID, value and status |
| "Mujhe distributor se baat karni hai" | Flagged to the order desk as a call-back request |

**Out of stock after the order:** on any order line on the desk, open its **…** menu, tap **Mark out of stock**, pick a substitute and **Ask retailer**. The retailer gets a spoken message ("Lifebuoy 125 g ka stock khatam ho gaya. Uski jagah Lux 100 g bhej dein? Haan ya nahi?"). "Haan, badal do" swaps the item; "Nahi, hata do" removes it. Stock, price and credit are rechecked and logged. If approval finds an item short, Bolo Order asks the retailer automatically. **Call retailer** adds a call-back request if there's no answer. (In a pilot, a telephony service can place this as an automated phone call.)

Other samples cover a noisy note, an unusual quantity, partial stock, out of stock, a repeat order ("pichli baar jaisa") and a note with nothing understood. Pick **Gupta General Store** and send the main order to see the credit-limit check.

## Code layout

| Part | Where | What it holds |
|---|---|---|
| API routes | `backend/app/routes/` | `public` (health, status, login), `chat` (retailer side), `orders` (desk), `retailers` (dues, UPI, WhatsApp), `catalogue` (products, import) |
| Business logic | `backend/app/` | `engine` (rules), `conversation` (chat flow), `orders` (order lifecycle), `ai` (Groq, Sarvam), `lang` (Hindi, Tamil), `store` (MongoDB) |
| Access rules | `backend/app/security.py`, `deps.py` | Login, session passes, who may call what, rate limits, security headers |
| Web app | `web/src/` | `chat/` (retailer chat), `desk/` (order desk), `ui.jsx` (shared parts), `i18n.js` (labels), `api.js` (all server calls) |
| Deploy | `Dockerfile`, `docker-compose.yml` | One image serves API + web; MongoDB alongside. Keys only in `.env` |

## Languages: Hinglish, हिंदी and தமிழ்

Each retailer chats in their own language; switch it in the chat header, or just say "Tamil mein" / "Hindi mein".
Tamil text (script or Tanglish) is detected automatically. Murugan Stores is a Tamil sample retailer.

| Step | With free keys (the real path) | With no keys (backup, so the app always starts) |
|---|---|---|
| Speech to text | Sarvam Saaras, `ta-IN` / `hi-IN` | Browser speech recognition in the same language |
| Understanding the order | LLM (Groq, free tier) reads Tamil, Tanglish, Hindi; the catalogue and rules still decide | Rules engine with a Tamil word map and sound-alike brand matching |
| Replies in the retailer's language | Sarvam Mayura translation (code-mixed, brand names stay in English), cached | Built-in sentence templates (`backend/app/lang.py`) |
| Voice reply | Sarvam Bulbul, `ta-IN` / `hi-IN` | Browser voice |

If a Sarvam call fails, the reply falls back to the templates, so the retailer always gets an answer in their language.

## Distributor setup

- **Your own products:** Setup → Upload CSV or Excel (template provided). New SKUs are added, existing ones updated; bad rows are
  listed with the reason. The names retailers really say go in `aliases` ("laal sabun|lal sabun"); Tamil-script names of new brands match by sound.
- **Collect dues by UPI (free):** the balance reply carries a UPI pay button and QR code (`upi://pay` link, opens GPay, PhonePe, Paytm).
  Set your UPI ID in Setup; the sample `@demo` ID cannot receive money. Record payments received and the retailer gets a receipt in their language.

## Retailer side, beyond placing an order

- Receipt with order ID, items, total and the delivery day (next working day; after 6 pm, the day after; no Sunday).
- "Order badalna hai" reopens the latest unbilled order; sending it again replaces the old one. "Order cancel karo" cancels it.
- "Mere orders" lists recent orders. A sample 10+1 carton scheme on Lifebuoy shows an offer near 10 cartons and adds the free line.
- WhatsApp at no cost: "Reorder reminder on WhatsApp" and "Send update on WhatsApp" open the distributor's own WhatsApp with the
  message already typed in the retailer's language (click-to-chat link, no API or template). The distributor presses send.
  At scale, the same messages move to the WhatsApp Business API.

## How it works

| Layer | What it does |
|---|---|
| Voice in | Hold-to-talk mic. Sarvam speech-to-text when a key is set (Hinglish returned in Latin script), else Groq Whisper, else the browser's Hindi recognition. Typing and sample voice notes run the same flow. |
| Voice out | Every reply is spoken: Sarvam's Hindi voice when a key is set, else the browser's voice. |
| Interpretation | With a key, an LLM returns JSON per line (phrase, SKU candidates, quantity, unit, product and pack confidence). Without one, a rule-based parser does it. |
| Rules (always) | The catalogue is the source of truth. Unknown SKUs are dropped. A line is accepted only when product and pack confidence are both 0.8 or more; otherwise it asks. Units are converted per SKU before stock, price and credit checks. |
| Conversation | Clarify → stock and credit → read-back → "haan" / "badlo" / "nahi". Nothing is placed while a question is open or without a clear "haan". |
| Orders | One idempotency key per confirmed draft (no duplicates). *Ready for billing* only when every check passes and the policy allows; otherwise *Needs review*. |
| Review | Per line: phrase, AI interpretation, catalogue check, match. The operator corrects and approves; approval rechecks stock, price and credit. |
| Learning | A retailer's phrase is saved only after an operator corrects and approves it. Never from unapproved guesses. |
| Metrics | North star (orders billed without retyping), match rate, first-time-right, credit flags, time saved and cost per order. |

Stack: FastAPI, MongoDB, React (Vite), Docker Compose. Optional: Sarvam (speech in and out), Groq (LLM and backup speech). Every record carries a `distributor_id`, so one deployment can serve many distributors, each with its own catalogue and vocabulary.

## What it depends on

| Dependency | If it gets costly or stops |
|---|---|
| AI model (Groq) | The rules engine takes over automatically on any timeout, error or bad output |
| Speech-to-text (Sarvam, then Groq) | Falls back to the next provider, then browser speech recognition, typing or sample notes |
| Hindi voice (Sarvam) | Browser voice |
| MongoDB | Open source, runs in the same Docker setup |
| WhatsApp Business API (pilot) | Not used in this prototype: the chat screen simulates the distributor's WhatsApp number |

## AI pipeline and agents

Orders go through a **checked AI pipeline**; the distributor also gets **agents** that look and suggest.

| | Checked AI pipeline (orders) | Free-running agents |
|---|---|---|
| How it works | The AI does one job per step; code decides what happens next | The AI decides its own steps and calls tools by itself |
| Accuracy with money | Exact: the AI can never change a price, amount or order ID | Riskier: an agent could take a wrong action |
| Works when AI is down | Yes: the rules take over and the order still goes through | Usually stops |
| Speed | About 1 second per order | Slower: several AI calls per order |

Agents on the order desk (**Agents** tab). AI suggests, a person approves; none of them can place, change or bill an order:

| Agent | What it does | How |
|---|---|---|
| Co-pilot | Answers "who owes the most?", "what's running out?", "which shops haven't ordered this week?" | The LLM chooses among six read-only tools (`backend/app/agents.py`), calls them and answers from their results; arguments are clamped; without a key a simple router picks the tool |
| Reorder agent | Shops past their usual reorder day, with a drafted reminder of their usual items | Each shop's rhythm from its order history; the draft is in the shop's language and opens in the distributor's own WhatsApp |
| Collections helper | Shops with dues, highest first, with a polite reminder and the UPI ID | Flags shops near their credit limit; staff press send |

## Production readiness

| Area | What's in place |
|---|---|
| Access | Named staff accounts with roles, each with its own **Today** screen: **sales** (their shops: reorders due, dues, drafted reminders, take an order for a shop; cannot change orders or money), **order desk** (queue, lines to match, calls), **manager** (+ credit overrides, reject, billing, payments), **owner** (+ settings, catalogue upload, staff accounts; the business at a glance). Every permission is enforced on the server; screens hide what a role can't use. Passwords are stored only as salted PBKDF2 hashes; login (5 tries a minute) returns a signed 12-hour pass naming the person and role, and editing it breaks the signature. Turning an account off stops its pass at once. The audit trail names who approved, rejected, billed or substituted. `OPERATOR_PASSWORD` creates the first owner (username `owner`). In `DEMO_MODE` the desk is open as a demo owner, and sample accounts (asha owner, vikram manager, ravi order desk, meena sales; password `demo1234`) let judges try each role; they are refused outside `DEMO_MODE`. With `DEMO_MODE=false` the desk never runs open and the web chat becomes staff-only. |
| Abuse and cost limits | Per-client rate limits on chat (30/min) and voice (20/min), with idle clients cleared from memory; client IP read from `X-Forwarded-For` only when `TRUST_PROXY=true`; a daily cap on paid AI calls (`AI_DAILY_LIMIT`, default 2,000), after which the free paths take over; 500-character messages; 2 MB voice notes; unknown retailer IDs rejected |
| Data integrity | Unique indexes (no duplicate products, retailers or orders), idempotent order creation, compare-and-set status changes, one message at a time per retailer, stock and credit committed by open orders; stock re-checked at the moment of "haan" in the same locked step as the order insert (an order whose stock was taken meanwhile goes to review); payments lower dues in one atomic update |
| AI reliability | System prompt with few-shot examples; transcript treated as untrusted data; only a shortlist of relevant products sent; one retry, then circuit breaker; every model output validated against the catalogue; rules fallback; prompt version stored |
| Observability | JSON logs with request IDs, latency and error counts per route at `/api/ops`, AI success/fallback counters, `/api/health` container health check; unknown `/api/...` addresses return 404; a startup warning when `DEMO_MODE` is on |
| Security headers | CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy; CSV export protected from formula injection; container runs as a non-root user |
| Quality gates | 97 backend tests (90% coverage) and frontend smoke tests (Vitest), lint (ruff), interpretation accuracy script (`backend/eval`), dependencies with no known vulnerabilities (pip-audit, npm audit), GitHub Actions CI for lint, tests, eval, web build and Docker build |

Still needed for a real launch: retailer identity from the WhatsApp sender number, a queue between WhatsApp and the AI workers, managed MongoDB with auth and backups, a MongoDB transaction (instead of the in-process lock) and a shared rate-limit and AI-budget counter (Redis) once there is more than one server, and a larger evaluation set of real voice notes.

## Tests

```bash
cd backend && pip install -r requirements-dev.txt && ruff check . && pytest
python eval/run_eval.py          # interpretation accuracy on the golden set
cd ../web && npm ci && npm test  # frontend smoke tests
```

Covers the main order, out-of-stock substitutions (accept, decline, automatic on recheck), balance, order status and call-back requests, clarification, duplicate protection, credit review, learning on the next order, stock cases, repeat order, AI output validation, the AI-failure fallback, Sarvam speech in and out (mocked), the daily AI cap, stock taken between read-back and "haan", input validation and rate-limiter clean-up.

## Project structure

```
backend/app/   engine.py (rules) · conversation.py · orders.py · ai.py · store.py · main.py · seed.py
backend/tests/ end-to-end tests (in-memory MongoDB, no key)
web/src/       Chat.jsx (retailer) · Desk.jsx (distributor) · App.jsx
```

See [docs/ARCHITECTURE_REVIEW.md](docs/ARCHITECTURE_REVIEW.md) for the architecture and code review, the issues found and fixed, and what changes before production.

All retailers, products, prices and balances are sample data.

### Owner account recovery

Staff who forget their password ask the owner, who resets it in Setup → Staff. The owner account itself is recovered on the server: set a new `OPERATOR_PASSWORD` in `.env` and restart (`docker compose up -d`). At the next sign-in the `owner` account takes that password, gets the owner role back and is switched back on. This happens only when `OPERATOR_PASSWORD` itself changes (the server keeps a salted hash of the value it last applied), so a password reset or turn-off of `owner` done in Setup → Staff stays in place across sign-ins and restarts.
