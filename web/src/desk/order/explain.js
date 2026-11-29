// Plain words for what the server stores on an order: its state, how each item was matched, and its history.

const openLines = (o) => o.lines.filter((l) => !l.ok && !l.approved && !l.removed)

// What the status means and what this person can do next (the server checks the same rules).
export function stateInfo(o, perms) {
  const p = perms || {}
  const wa = 'Send a WhatsApp update'
  if (o.status === 'Needs review' && o.over_credit) {
    return { explain: "This order is over the shop's credit limit, so a manager or owner decides.",
      next: p.override ? ['Approve the credit override', p.reject && 'Reject the order', wa] : ['Fix items if needed', 'Ask a manager to approve', wa] }
  }
  if (o.status === 'Needs review' && openLines(o).length) {
    const n = openLines(o).length
    return { explain: `${n} item${n > 1 ? 's' : ''} still need${n > 1 ? '' : 's'} a product chosen before the order can go ahead.`,
      next: [p.match && 'Choose the product for each item', p.approve && 'Then approve the order', p.reject && 'Reject the order', wa] }
  }
  if (o.status === 'Needs review') {
    return { explain: `Waiting for a desk check${o.reason ? `: ${o.reason.toLowerCase()}` : ''}.`,
      next: [p.approve && 'Check the items and approve', p.reject && 'Reject the order', wa] }
  }
  if (o.status === 'Waiting for retailer' || o.pending_sub) {
    return { explain: 'We asked the retailer about a substitute and are waiting for their reply.', next: [p.call && 'Call the retailer', wa] }
  }
  if (o.status === 'Ready for billing') {
    return { explain: 'Checked and approved. It is waiting to be exported to billing.',
      next: [p.export ? 'Export to billing' : 'A manager or owner exports it to billing', p.match && 'Change an item (it goes back to review)', wa] }
  }
  if (o.status === 'Exported to billing') return { explain: "Billed. The shop's dues and your stock are updated. Items can't be changed now.", next: [wa] }
  if (o.status === 'Rejected') return { explain: 'Rejected by the desk. The retailer was told.', next: [wa] }
  if (o.status === 'Cancelled by retailer') return { explain: 'The retailer cancelled or replaced this order.', next: [wa] }
  return { explain: o.status, next: [] }
}

const has = (s, ...words) => words.some((w) => s.includes(w))

// How an item was matched, in plain words (from the engine's source and catalogue check).
export function matchReason(l) {
  const s = (l.src || '').toLowerCase()
  const why = []
  if (l.free) why.push('Free under the scheme: it follows the paid item.')
  else if (has(s, 'removed by desk')) why.push('Removed by the desk.')
  else if (has(s, 'removed by retailer')) why.push('The retailer asked to remove it.')
  else if (has(s, 'substitute accepted')) why.push('The first product was out of stock; the retailer accepted this one instead.')
  else if (has(s, 'corrected by operator')) why.push('The desk chose this product. The shop\'s words are now saved for next time.')
  else if (has(s, 'confirmed by retailer', 'clarified by retailer', 'alternative accepted')) why.push('The retailer chose this product when we asked.')
  else if (has(s, 'learned alias')) why.push("These are this shop's own words for the product, saved when the desk approved them before.")
  else if (has(s, 'repeat order', 'from order')) why.push("Copied from the shop's previous order.")
  else if (has(s, 'size rule')) why.push('The AI read the brand; the pack size came from a rule ("bada" means the bigger pack).')
  else if (has(s, 'ai model')) why.push('The AI read the product name, and it was found in your catalogue.')
  else if (has(s, 'catalogue alias')) why.push('The words match a name shops use for this product in your catalogue.')
  else if (has(s, 'fuzzy')) why.push('The spelling was close to a brand in your catalogue.')
  else if (has(s, 'pack unclear')) why.push('The brand was clear, but not the pack size.')
  else if (has(s, 'generic', 'ambiguous', 'several')) why.push('Several brands fit these words.')
  else if (has(s, 'not in catalogue', 'not matched', 'unresolved')) why.push('No product in your catalogue matched these words.')
  else if (l.src) why.push(l.src)
  if (l.approved && !l.removed && !has(s, 'corrected by operator', 'removed')) why.push('Approved by the desk.')
  if (l.qty_edited) why.push('Quantity changed by the desk.')
  if (l.cat_chk) why.push(`Catalogue check: ${l.cat_chk}.`.replace('..', '.'))
  return why
}

// Each item's basis: what we are relying on for it.
export function basis(l) {
  const s = (l.src || '').toLowerCase()
  if (has(s, 'corrected by operator')) return ['Catalogue / rule', 'info']  // the desk chose it after the reading
  if (has(s, 'confirmed by retailer', 'clarified by retailer', 'substitute accepted', 'alternative accepted')) return ['Retailer confirmed', 'ok']
  if (l.eng === 'ai' && !l.free && !has(s, 'learned alias', 'corrected by operator')) return ['AI reading', 'gold']
  return ['Catalogue / rule', 'info']
}

// What the percentage means: certainty about the words, never the retailer's yes.
export function confidence(l) {
  const ai = l.eng === 'ai' && l.ai
  const cp = ai ? l.ai.cp : l.cp
  const ck = ai ? l.ai.ck : l.ck
  if (cp == null || l.free) return null
  const later = (l.src || '').includes('corrected by operator') ? ' The desk changed the product afterwards, so this was about the first reading.' : ''
  const who = ai ? 'The AI' : 'The rules engine'
  const pct = (x) => Math.round(x * 100) + '%'
  return {
    value: pct(cp),
    text: `${who} was ${pct(cp)} sure about the product name${ck != null && Math.abs(ck - cp) > 0.005 ? ` and ${pct(ck)} sure about the pack` : ''}. ` +
      "This is about reading the words, not the retailer's confirmation." + later,
  }
}

// History: friendly labels for the stored audit events, oldest first.
const LABELS = [
  [/^Retailer confirmed/, 'Retailer confirmed'], [/^Status: Ready for billing/, 'Ready for billing'], [/^Exported to billing/, 'Exported to billing'],
  [/^WhatsApp update opened/, 'WhatsApp update'], [/^Operator approved/, 'Approved by the desk'], [/^Rechecked/, 'Checks passed'],
  [/^Recheck failed/, 'Check failed'], [/^Recheck:/, 'Check found a problem'], [/^Moved back to/, 'Back to review'],
  [/flagged for review/, 'Flagged for review'], [/flag cleared/, 'Flag cleared'], [/quantity changed/, 'Quantity changed'],
  [/removed from the order$/, 'Item removed'], [/corrected to/, 'Product changed'], [/approved as matched/, 'Item approved'],
  [/out of stock/, 'Substitute asked'], [/^Retailer said yes/, 'Retailer accepted the substitute'], [/^Retailer said no/, 'Retailer declined the substitute'],
  [/rejected the order/, 'Rejected'], [/requested a call/, 'Call requested'], [/^Override reason/, 'Credit override reason'],
  [/^Retailer .*(cancel|edited)/i, 'Cancelled by retailer'],
]
export const cleanEvent = (e) => (e || '').replace(/\s*Idempotency key [\w-]+\.?/g, '').replace(/\s{2,}/g, ' ').trim()

export function historyOf(o, products = {}) {
  const items = (o.audit || []).map((a, i) => {
    const text = cleanEvent(a.event)
    const label = (LABELS.find(([rx]) => rx.test(text)) || [null, 'Update'])[1]
    return { at: a.at, label, detail: text, by: a.by || null, i }
  })
  // The first entry records the confirmed order; show what it stands for as separate, plain steps.
  const first = items.find((x) => x.label === 'Retailer confirmed')
  if (first && o.created_at) {
    const lines = o.lines.filter((l) => !l.free)
    const matched = lines.filter((l) => l.ok).length  // matched when the order came in (desk fixes come later)
    const engine = o.engine === 'AI model' ? 'the AI model' : 'the rules engine'
    first.detail = `The retailer said "haan".${/Status: (.+)$/.test(first.detail) ? ' ' + first.detail.match(/Status: .+$/)[0] : ''}`
    items.push({ at: o.created_at, label: 'Order received', detail: `From ${o.retailer_name}`, by: o.retailer_name, i: -2 },
      { at: o.created_at, label: 'Matching completed', detail: `${matched} of ${lines.length} item${lines.length === 1 ? '' : 's'} matched by ${engine}`, by: null, i: -1 })
  }
  return items.sort((a, b) => new Date(a.at) - new Date(b.at) || a.i - b.i)
}
