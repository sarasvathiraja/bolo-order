# Bolo Order design system

One design system across every screen, measured from Swing Studio: forest rail #0a4729, primary #0e5f37, success #15803d, gold #f2c21b, sage #f2f5ef, mint #f3f9f5, borders #dbe2d6, ink #121a15, secondary #4d5c52. Logic, permissions and flows never change for design.

| Token | Use |
|---|---|
| Green `--primary` #0f6e56 | Primary actions, navigation emphasis, the chat header and mic |
| Gold `--gold` / `--goldBg` | Money: totals, dues, collections; pending decisions |
| Mint `--ok` / `--okBg` | Done: confirmed, ready for billing |
| Red `--bad` / `--badBg` | Blocked: credit breach, out of stock, failed checks |
| Geist (variable) | All text; amounts use tabular numbers (`.money`) |
| Lucide icons (`lucide-react`) | Navigation, KPI cards, actions, status chips; class `icon` (18 px), `icon sm`, `icon lg` |
| Cards | White, 1 px line, 14–16 px radius, soft shadow (`.card`, `.panel`) |

Rules
- One primary action per card. Colour carries meaning, never decoration.
- Text: one short line per section at most; no notes under numbers; definitions go behind an info icon (`.info-tip` with a `title`).
- Numbers are heroes (`.hero-num`), labels are 1–3 words, Indian grouping for rupees.
- A credit override is never a routine green action: it needs a confirm step and a reason, recorded in the audit trail.
- Mobile: single column, 44 px touch targets; retailer and sales screens are phone-first.
