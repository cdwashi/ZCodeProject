// Headless-browser smoke test against the running preview server.
// Loads the real built bundle in Chromium, captures console errors + page
// errors, and drives the core user flow. Run after `npm run build` + `npm run preview`.
//
//   node scripts/smoke.mjs
//
// Exits non-zero on any console/page error or failed assertion.

import { chromium } from 'playwright'

const BASE = process.env.BASE_URL || 'http://localhost:4178'

const errors = []
const assert = (cond, msg) => {
  if (!cond) {
    errors.push(`ASSERT FAILED: ${msg}`)
    console.error('  ✗ ' + msg)
  } else {
    console.log('  ✓ ' + msg)
  }
}

const browser = await chromium.launch()
const page = await browser.newPage()

// Capture any console errors or uncaught page errors — these are the things
// jsdom can't catch (real DOM API misuse, runtime crashes on mount, etc.).
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
})
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))

console.log(`Loading ${BASE} …`)
await page.goto(BASE, { waitUntil: 'networkidle' })

// ── Landing: title + disclaimer + tabs ────────────────────────────────────
console.log('\n[Landing]')
await page.waitForSelector('h1')
assert((await page.title()) === 'Thoroughbred Race Simulator', 'page title is set')
assert(await page.getByText('Thoroughbred Race Simulator').first().isVisible(), 'app heading renders')
assert(await page.getByText('Simulation only — no real-money wagering').isVisible(), 'simulation-only disclaimer shows')

// ── How the Model Works (renders weights from JSON) ───────────────────────
console.log('\n[Model page]')
await page.getByRole('button', { name: 'How the Model Works' }).click()
await page.waitForSelector('text=Blend Weights')
assert(await page.getByText('22%').first().isVisible(), 'Ainslie weight 22% renders from JSON')
assert(await page.getByText('26%').first().isVisible(), 'Speed weight 26% renders from JSON')

// ── Create project ────────────────────────────────────────────────────────
console.log('\n[Create project]')
await page.getByRole('button', { name: 'Projects' }).click()
await page.getByLabel('Project name').fill('Smoke Test Stable')
await page.getByRole('button', { name: 'Create' }).click()
await page.waitForSelector('text=Add Horses')
assert(await page.getByText('Add Horses').isVisible(), 'creating a project opens the Horses screen')

// ── Generate AI horses ────────────────────────────────────────────────────
console.log('\n[Generate horses]')
await page.getByRole('button', { name: '+8 (full field)' }).click()
await page.waitForSelector('text=Ready', { timeout: 5000 })
const horseRows = await page.locator('table tbody tr').count()
assert(horseRows === 8, `8 AI horses generated (got ${horseRows})`)
// Each should be badged AI.
const aiBadges = await page.getByText('AI', { exact: true }).count()
assert(aiBadges >= 8, `horses carry AI provenance badges (got ${aiBadges})`)

// ── Set up a race + add entries ────────────────────────────────────────────
console.log('\n[Race setup]')
await page.getByRole('button', { name: 'Race Setup' }).click()
await page.waitForSelector('text=Create a race')
await page.getByRole('button', { name: 'Create a race' }).click()
await page.waitForSelector('role=combobox')

// Add horses via the entry dropdown (the one next to the Add entry button)
// until the field is full or no eligible horses remain.
let added = 0
for (let i = 0; i < 8; i++) {
  // The entry-adder select is the one inside the same .row as 'Add entry'.
  const entryRow = page.locator('.row').filter({ has: page.getByRole('button', { name: 'Add entry' }) })
  const select = entryRow.getByRole('combobox')
  const optionCount = await select.locator('option').count()
  if (optionCount <= 1) break // only the placeholder left → no eligible horses
  const firstHorseId = await select.locator('option').nth(1).getAttribute('value')
  await select.selectOption(firstHorseId)
  await page.getByRole('button', { name: 'Add entry' }).click()
  added++
  await page.waitForTimeout(120)
}
assert(added >= 4, `at least 4 entries added via dropdown (got ${added})`)

// ── Handicapping ──────────────────────────────────────────────────────────
console.log('\n[Handicapping]')
await page.getByRole('button', { name: 'Handicapping' }).click()
await page.waitForSelector('text=Handicapping Analysis', { timeout: 5000 })
assert(await page.getByText('Handicapping Analysis').isVisible(), 'handicapping analysis renders')
assert(await page.getByText('Component Detail').isVisible(), 'component detail table renders')
const winCells = await page.locator('td.num strong').count()
assert(winCells >= 4, 'win-probability column populated')

// ── Betting + run the race ────────────────────────────────────────────────
console.log('\n[Betting + run]')
await page.getByRole('button', { name: 'Betting' }).click()
await page.waitForSelector('text=Hypothetical Bets')
// Place a $2 win bet on program 1 (the program-number button in the selection grid).
await page.locator('.row button.tap', { hasText: '1' }).first().click()
await page.getByRole('button', { name: 'Add bet' }).click()
await page.waitForTimeout(200)
const betRows = await page.locator('table tbody tr').count()
assert(betRows >= 1, `bet added to the list (got ${betRows} bet row(s))`)

// Advance setup → pre_race, then load the gate + run.
let advanced = false
const toPre = page.getByRole('button', { name: 'To pre-race' })
if (await toPre.isVisible().catch(() => false)) {
  await toPre.click()
  advanced = true
}
assert(advanced, 'advanced from setup to pre_race')
await page.getByRole('button', { name: /Load the gate/i }).click()

// ── Results ───────────────────────────────────────────────────────────────
console.log('\n[Results]')
await page.waitForSelector('text=Official Result', { timeout: 10000 })
assert(await page.getByText('Official Result').isVisible(), 'official result renders after the race')
assert(await page.getByText(/Winner:/).isVisible(), 'text-summary winner line shows (FR-6.5)')
assert(await page.getByText(/Final \d/).first().isVisible(), 'final time displays')
assert(await page.getByText(/Payouts/).isVisible(), 'payout table renders')
// The race canvas mounted (Phase 4B animation).
assert(await page.locator('canvas[aria-label="Race animation"]').count() === 1, 'race animation canvas mounted')

// Payouts + bet settlements only compute once the live animation reaches the
// wire (live_race → official_result fires computePayouts, §9.1). Speed the
// playback to 4× and wait for the first $ payout cell to appear.
await page.getByRole('button', { name: '4×', exact: true }).click()
const payoutCell = page.locator('td.num', { hasText: '$' }).first()
await payoutCell.waitFor({ state: 'visible', timeout: 60000 })
assert(await payoutCell.isVisible(), 'payouts populate after the race concludes (finishRace fired)')
// The bet placed earlier is settled in the same computePayouts pass (the merged
// result carries both payouts and betSettlements in one render), so the
// settlement card's "No bets placed" placeholder must now be gone.
const emptySettlement = await page.getByText('No bets placed on this race').count()
assert(emptySettlement === 0, 'bet settlement replaced the empty placeholder')

// ── Determinism check: race again same seed ───────────────────────────────
console.log('\n[Determinism]')
const resultSummary1 = await page.locator('pre.mono').first().innerText()
await page.getByRole('button', { name: 'Race again (same seed)' }).click()
// Drive back through to a result (setup → pre_race → gate → result).
await page.getByRole('button', { name: 'Betting' }).click()
await page.waitForSelector('text=Hypothetical Bets')
const toPre2 = page.getByRole('button', { name: 'To pre-race' })
await toPre2.waitFor({ state: 'visible' })
await toPre2.click()
await page.getByRole('button', { name: /Load the gate/i }).click()
await page.waitForSelector('text=Official Result', { timeout: 10000 })
const resultSummary2 = await page.locator('pre.mono').first().innerText()
assert(resultSummary1 === resultSummary2, 'same seed reproduces the identical text summary')

// ── Final error check ─────────────────────────────────────────────────────
console.log('\n[Console/page errors]')
if (errors.length > 0) {
  console.error(`\n✗ ${errors.length} console/page error(s) detected:`)
  for (const e of errors) console.error('   ' + e)
} else {
  console.log('  ✓ no console errors or uncaught page errors')
}

await browser.close()

if (errors.length > 0) {
  console.error(`\nFAILED with ${errors.length} error(s).`)
  process.exit(1)
}
console.log('\n✓ All smoke checks passed.')
