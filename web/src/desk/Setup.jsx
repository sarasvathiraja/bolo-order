import { Activity, History } from 'lucide-react'
import { href, navigate, useRoute } from '../route.js'
import { Segmented } from '../ui.jsx'
import Diagnostics, { ActivityLog } from './setup/Diagnostics.jsx'
import OrderRules from './setup/OrderRules.jsx'
import Payments from './setup/Payments.jsx'
import Products from './setup/Products.jsx'
import Staff from './setup/Staff.jsx'
import './ops.css'
import './setup.css'

const SECTIONS = [['products', 'Products'], ['payments', 'Payments'], ['rules', 'Order rules'], ['staff', 'Staff']]
const ADMIN = { diagnostics: 'Admin diagnostics', activity: 'Activity' }

// One section at a time, picked from tabs. Diagnostics and the activity log are owner-only extras, linked quietly.
export default function Setup(props) {
  const { params } = useRoute()
  const owner = props.me?.role === 'owner'
  const tab = SECTIONS.some(([k]) => k === props.tab) || ADMIN[props.tab] ? props.tab : 'products'
  const setTab = (k) => navigate('setup', { tab: k }, { replace: true })
  if (!owner) return <p className="keynote">Settings are managed by the owner.</p>
  return <div className="setup">
    <div className="setup-bar">
      <Segmented options={SECTIONS} value={ADMIN[tab] ? null : tab} onChange={setTab} label="Setup section" className="views setup-tabs" />
      <span className="admin-links">
        <a href={href('setup', { tab: 'activity' })} aria-current={tab === 'activity' ? 'page' : undefined}><History className="icon sm" aria-hidden="true" />Activity</a>
        <a href={href('setup', { tab: 'diagnostics' })} aria-current={tab === 'diagnostics' ? 'page' : undefined}><Activity className="icon sm" aria-hidden="true" />Admin diagnostics</a>
      </span>
    </div>
    {tab === 'rules' && <OrderRules {...props} />}
    {tab === 'products' && <Products products={props.products} reloadProducts={props.reloadProducts} view={params.view} />}
    {tab === 'payments' && <Payments refreshStatus={props.refreshStatus} me={props.me} />}
    {tab === 'staff' && <Staff me={props.me} user={params.user} />}
    {tab === 'diagnostics' && <Diagnostics status={props.status} />}
    {tab === 'activity' && <ActivityLog />}
  </div>
}
