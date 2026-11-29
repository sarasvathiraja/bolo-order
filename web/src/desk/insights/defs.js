// What each figure on Insights means, in one place: the info popovers and the drill-downs read the same words.
// kind: 'actual' = counted from real records; 'estimate' = real counts multiplied by an assumed rate.
export const PERIOD_ALL = 'The period chosen at the top (Today, Last 7 days, Last 30 days or All time), by the date the order was placed.'

export const DEFS = {
  goal: {
    title: 'Orders placed without manual help', kind: 'actual', period: PERIOD_ALL,
    def: 'Orders that went straight through: every item understood, no staff review, no credit override and no correction by staff.',
    formula: 'Orders without manual help ÷ all orders, except rejected or cancelled ones',
    limits: 'Rejected and cancelled orders are left out of both numbers. Free scheme lines count as items.',
  },
  understood: {
    title: 'Items understood', kind: 'actual', period: PERIOD_ALL,
    def: 'Order lines matched to a product, including after a question to the shop or a correction by staff.',
    formula: 'Lines matched ÷ all lines, in orders except rejected or cancelled ones',
    limits: 'Free scheme lines are added automatically and always count as understood.',
  },
  'first-time': {
    title: 'Understood without asking', kind: 'actual', period: PERIOD_ALL,
    def: 'Lines matched straight away, with no question to the shop about brand or pack.',
    formula: 'Lines matched with no question ÷ all lines, in orders except rejected or cancelled ones',
    limits: 'A line counts as "asked" when the shop clarified or confirmed it in the chat. Free scheme lines are included.',
  },
  waiting: {
    title: 'Orders waiting for staff', kind: 'actual', period: 'Right now: orders in Needs review at this moment (placed in the chosen period).',
    def: 'Orders the desk needs to look at: over the credit limit, a line not understood, stock changed, or the review-every-order setting.',
    formula: 'Count of orders with status Needs review',
    limits: 'Waiting time is counted from when the order was placed, not from when it last came back for review.',
  },
  credit: {
    title: 'Over-credit orders stopped', kind: 'actual', period: PERIOD_ALL,
    def: 'Orders that would take the shop over its credit limit. They are held for a manager instead of going to billing.',
    formula: 'Count of orders marked over credit: dues + other unbilled orders + this order > credit limit',
    limits: 'Dues and limits shown are the shop’s figures today. The figures at the moment of the order were not stored.',
  },
  words: {
    title: 'Shop words learned', kind: 'actual', period: PERIOD_ALL,
    def: 'A shop’s own words for a product. When staff correct a match, the words are saved for that shop and used next time.',
    formula: 'Count of saved shop words',
    limits: 'Uses are later order lines from the same shop that were matched by this saved word.',
  },
  calls: {
    title: 'Shops asking for a call', kind: 'actual', period: 'Requests made in the chosen period; the number counts those not yet called back.',
    def: 'Shops that asked in the chat to talk to a person, and have not been called back yet.',
    formula: 'Count of call requests not yet marked called',
    limits: 'A request is closed when staff press Mark called. Whether the call happened is not recorded.',
  },
  time: {
    title: 'Desk time saved', kind: 'estimate', period: PERIOD_ALL,
    def: 'Time the desk would have spent decoding and typing the orders that went straight through.',
    formula: 'Orders without manual help × assumed minutes per manual order',
    limits: 'An assumption, not a measurement. Time staff still spent on helped orders is not subtracted, because it is not recorded.',
  },
  cost: {
    title: 'Cost per order', kind: 'estimate', period: PERIOD_ALL,
    def: 'What speech, AI and messages cost per order, at the rates set in configuration.',
    formula: '(AI calls × rate + audio minutes × rate + messages × rate + spoken characters ÷ 10,000 × rate) ÷ all orders',
    limits: 'Rates are assumptions, not invoices. Usage includes chats that did not end in an order. Free tiers can make the real cost zero.',
  },
}

export const VIEWS = ['goal', 'understood', 'first-time', 'waiting', 'credit', 'words', 'word', 'calls', 'time', 'cost']
