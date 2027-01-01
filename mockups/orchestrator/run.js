import { reactive, computed } from 'vue'
import { Database, Vault, CreditCard, Mail, WalletCards, ShieldAlert, FlaskConical } from 'lucide-vue-next'

// This is a fixed point in a sample run. No project, agent or git access.
export const goal = 'Let returning customers pay with a saved card. Support new cards, declined payments and email receipts.'
export const branch = 'feat/card-payments'
export const slices = [
  {
    id: 1, name: 'Payment API', icon: Database, deps: [], start: 0, end: 300,
    summary: 'Creates a payment intent once, even if the request times out and the customer retries.',
    update: 'The retry test passed. Both requests return the same payment ID.',
    checks: ['A second request reuses the payment', 'Declines keep the cart intact'], passed: 2,
    files: [['api/payments.ts', 'const intent = await charge(cart)', 'const intent = await charge(cart, requestId)']],
    commit: 'e7ba219', test: 'payments'
  },
  {
    id: 2, name: 'Card vault', icon: Vault, deps: [1], start: 300, end: 840,
    summary: 'Returns a customer’s saved cards without exposing full card numbers.',
    update: 'Only the card brand, last four digits, token and expiry date reach the checkout.',
    checks: ['Only the owner can list saved cards', 'Full card numbers stay private'], passed: 2,
    files: [['api/cards.ts', 'return cards', 'return cards.map(toCardSummary)'], ['types/Card.ts', 'number: string', 'lastFour: string']],
    commit: '23be4a6', test: 'vault'
  },
  {
    id: 3, name: 'Checkout form', icon: CreditCard, deps: [1], start: 300, end: null,
    summary: 'Customers can pay with a new card and choose to save it for next time.',
    update: 'Both form tests passed. I’m checking keyboard navigation and focus after a failed payment.',
    checks: ['Submit works with the keyboard', 'Double clicks create one payment'], passed: 2,
    files: [['ui/Checkout.vue', '<button>Pay</button>', '<button :disabled="pending">Pay</button>'], ['ui/usePayment.ts', 'await pay()', 'if (!pending.value) await pay()']],
    test: 'checkout'
  },
  {
    id: 4, name: 'Email receipts', icon: Mail, deps: [1], start: 300, end: null,
    summary: 'Sends one itemized receipt when a payment succeeds, including tax and the payment reference.',
    update: 'The totals match. I’m replaying the payment event to check that only one email goes out.',
    checks: ['The total includes tax', 'Duplicate events send one receipt'], passed: 1,
    files: [['jobs/receipt.ts', 'await send(receipt)', 'await sendOnce(payment.id, receipt)']],
    test: 'receipts'
  },
  {
    id: 5, name: 'Saved cards', icon: WalletCards, deps: [2], start: 840, end: null,
    summary: 'Returning customers can pick a saved card without re-entering the number.',
    update: 'The vault returns every card on the account. Should expired cards stay visible at checkout?',
    checks: ['Valid cards can be selected', 'Expired cards cannot be charged'], passed: 1,
    files: [['ui/SavedCards.vue', '<CardList />', '<CardList :cards="cards" />'], ['ui/useCards.ts', 'const cards = ref([])', 'const cards = await listCards(customer.id)'], ['tests/cards.test.ts', '', 'expect(selected.lastFour).toBe("4242")']],
    test: 'cards'
  },
  {
    id: 6, name: 'Decline states', icon: ShieldAlert, deps: [3], start: null, end: null,
    summary: 'Explain a decline and let customers retry with another card without losing their order.',
    checks: ['Declines show the next step', 'The order survives a retry'], passed: 0, files: [], test: 'declines'
  },
  {
    id: 7, name: 'Checkout tests', icon: FlaskConical, deps: [5, 6, 4], start: null, end: null,
    summary: 'Exercise the full checkout flow with a saved card, a declined payment and a receipt.',
    checks: ['A saved card completes checkout', 'A retry sends only one receipt'], passed: 0, files: [], test: 'checkout-flow'
  }
]

const initial = () => ({
  selected: 5, navigation: 0, tab: 'Overview', expanded: false, paused: false, answer: '', choice: 'show',
  messages: [], drafts: {}, activity: [], dialog: '', notice: '', detailOpen: false
})
export const run = reactive(initial())
export const byId = id => slices[id - 1]
export const current = computed(() => byId(run.selected))
export const blockedBy = s => s.deps.map(byId).filter(parent => !parent.end)
export function state(s) {
  if (s.end) return 'done'
  if (s.start === null) return 'queued'
  if (s.id === 5 && !run.answer) return 'waiting'
  return run.paused ? 'idle' : 'running'
}
export function status(s) {
  return {
    done: 'Landed', waiting: 'Needs you', idle: 'Paused', queued: 'Queued',
    running: s.id === 3 ? 'In review' : s.id === 4 ? 'Testing' : 'Building'
  }[state(s)]
}
export function duration(s) {
  return s.start === null ? '' : ((s.end ?? 1200) - s.start) / 60 + 'm'
}
export function select(id, tab = 'Overview') {
  run.navigation++
  run.selected = id
  run.tab = tab
  run.dialog = ''
  run.detailOpen = true
}
let timer
export function notify(message) {
  clearTimeout(timer)
  run.notice = message
  timer = setTimeout(() => { run.notice = '' }, 3000)
}
export function reset() {
  Object.assign(run, initial())
  notify('Sample run reset')
}
export const events = computed(() => [
  ...run.activity,
  ['14:32:00', 4, 'test', 'Testing duplicate payment events'],
  ['14:30:00', 5, 'question', 'Asked how to show expired cards'],
  ['14:29:00', 3, 'claude', 'Started reviewing the form after both checks passed'],
  ['14:26:00', 5, 'codex', 'Started building the saved card picker'],
  ['14:26:00', 2, 'commit', 'Landed commit 23be4a6'],
  ['14:17:00', 4, 'codex', 'Started the receipt template'],
  ['14:17:00', 3, 'codex', 'Started building the checkout form'],
  ['14:17:00', 2, 'codex', 'Started the card vault'],
  ['14:17:00', 1, 'commit', 'Landed commit e7ba219'],
  ['14:12:00', 1, 'codex', 'Started building the payment API']
])
export function togglePause() {
  run.paused = !run.paused
  const message = run.paused ? 'Run paused' : 'Run resumed'
  run.activity.unshift(['14:32:00', 0, 'pause', message])
  notify(message)
}
export function recipient(s) {
  return !s || s.end || s.start === null ? 'Planner' : 'Builder'
}
export function send(id, text) {
  const message = text.trim()
  if (!message) return
  const answering = id === 5 && !run.answer
  if (answering) run.answer = message
  run.messages.push({ id, message })
  run.activity.unshift(['14:32:00', id, 'answer', answering ? 'Answered the builder’s question' : 'Sent a message to the ' + recipient(byId(id)).toLowerCase()])
  run.drafts[id] = ''
  if (id) run.tab = 'Chat'
  notify(answering ? (run.paused ? 'Answered · Building will resume with the run' : 'Answered · Saved cards is building again') : 'Sent to the ' + recipient(byId(id)).toLowerCase())
}
