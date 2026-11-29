import { AlertCircle, CheckCircle2, MessageCircle, Receipt, XCircle } from 'lucide-react'
// Small shared building blocks, reused across the chat and the desk.
export function Segmented({ options, value, onChange, label, className = 'views' }) {
  return (
    <span className={className} role="group" aria-label={label}>
      {options.map(([k, text, extra]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{text}{extra}</button>
      ))}
    </span>
  )
}

// Order status: one short name, an icon and a colour that carries meaning (gold = needs someone, mint = done).
const STATUS = {
  'Needs review': ['Needs review', 'gold', AlertCircle],
  'Waiting for retailer': ['Retailer reply', 'info', MessageCircle],
  'Ready for billing': ['Ready', 'ok', CheckCircle2],
  'Exported to billing': ['Billed', 'info', Receipt],
  Rejected: ['Rejected', 'bad', XCircle],
  'Cancelled by retailer': ['Cancelled', 'mute', XCircle],
}
export function StatusChip({ status }) {
  const [label, tone, Icon] = STATUS[status] || [status, 'warn', AlertCircle]
  return <span className={'chip ' + tone} title={status}><Icon className="icon sm" aria-hidden="true" />{label}</span>
}

export const Panel = ({ title, sub, children, className = '', actions }) => (
  <div className={'panel ' + className}>
    {(title || actions) && <div className="panel-head">{title && <h2>{title}</h2>}{actions}</div>}
    {sub && <p className="sub">{sub}</p>}
    {children}
  </div>
)

// Opens the distributor's own WhatsApp with a message typed (free click-to-chat; they press send).
export async function openWhatsApp(getLink) {
  const w = window.open('', '_blank')  // opened during the click, so pop-up blockers allow it
  try {
    const { link } = await getLink()
    if (w) w.location = link; else window.location = link
  } catch (e) { w?.close(); throw e }
}

export const day = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : '')
