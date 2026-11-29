// Roles at the order desk: what each person sees and may do. The server enforces the same rules;
// this only decides what to show, so nobody sees a button they can't use.
export const ROLE_LABEL = { owner: 'Owner', manager: 'Manager', staff: 'Order desk', sales: 'Sales' }

const ALL = { match: true, approve: true, override: true, reject: true, export: true, payments: true, settings: true, call: true, remind: true }
const FALLBACK = {
  owner: ALL,
  manager: { ...ALL, settings: false },
  staff: { ...Object.fromEntries(Object.keys(ALL).map((k) => [k, false])), match: true, approve: true, call: true, remind: true },
  sales: { ...Object.fromEntries(Object.keys(ALL).map((k) => [k, false])), remind: true },
}
const TABS = { owner: ['today', 'orders', 'agents', 'insights', 'setup'], manager: ['today', 'orders', 'agents', 'insights'],
  staff: ['today', 'orders', 'agents'], sales: ['today', 'orders', 'agents'] }

// The server sends perms and tabs; older servers don't, so fall back to the role's defaults.
export const permsOf = (me) => me?.perms || FALLBACK[me?.role] || ALL
export const tabsOf = (me) => me?.tabs || TABS[me?.role] || TABS.owner
