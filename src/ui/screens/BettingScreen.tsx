/**
 * Betting screen — hypothetical $2 wagers (FR-5.1–5.6, AT-10, AT-16).
 * All bet types with the "Exacta (Perfecta)" label; short-field pools hidden
 * with a note (FR-5.4); "Load the gate" advances to gate_loading (§9.1).
 */

import { useState } from 'react'
import { useTrsStore } from '@/state/store'
import { BET_TYPE, BET_TYPE_LABEL } from '@/contracts/enums'
import type { BetType } from '@/contracts/enums'
import { Card, Chip, Empty } from '@/ui/components/primitives'
import { betCombinations } from '@/parimutuel'
import type { TransitionEvent } from '@/state/presentationMachine'

export function BettingScreen({ onProceed }: { onProceed: () => void }) {
  const project = useTrsStore((s) => s.project)
  const runtime = useTrsStore((s) => s.runtime)
  const presentation = useTrsStore((s) => s.presentation)
  const placeBet = useTrsStore((s) => s.placeBet)
  const removeBet = useTrsStore((s) => s.removeBet)
  const dispatch = useTrsStore((s) => s.dispatch)
  const [type, setType] = useState<BetType>('win')
  const [sel, setSel] = useState<number[]>([])

  if (!project) return null
  const race = project.races.find((r) => r.id === runtime.raceId) ?? null
  if (!race) return <Empty><p>No race selected.</p></Empty>

  const starters = race.entries.filter((e) => !e.scratched)
  const field = starters.map((e) => e.programNumber)
  const canShow = starters.length >= 5
  const canTrifecta = starters.length >= 4
  const betsOpen = presentation === 'setup' || presentation === 'pre_race'

  const availableTypes = BET_TYPE.filter((t) => {
    // Show (and show-bearing) bets need ≥ 5 starters; Trifecta family needs ≥ 4.
    if ((t === 'show') && !canShow) return false
    if (t.startsWith('trifecta') && !canTrifecta) return false
    return true
  })

  const toggleProgram = (p: number) => {
    setSel((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]))
  }

  const maxSel = type === 'win' || type === 'place' || type === 'show' ? 1
    : type === 'exacta' ? 2
    : type.endsWith('_box') ? 4
    : 3

  const previewCombos = sel.length > 0 && sel.length <= maxSel
    ? betCombinations({ id: 'preview', type, selections: sel, costPer2: 2, combinations: 0, totalCost: 0 }).length
    : 0
  const previewCost = previewCombos * 2

  const handleAdd = () => {
    if (sel.length === 0) return
    const combos = betCombinations({ id: 'x', type, selections: sel, costPer2: 2, combinations: 0, totalCost: 0 })
    const ok = placeBet({ type, selections: sel, costPer2: 2, combinations: combos.length, totalCost: combos.length * 2 })
    if (ok) setSel([])
  }

  const totalStaked = project.bets.reduce((a, b) => a + b.totalCost, 0)

  const advanceToPre = () => dispatch('advance' as TransitionEvent)
  void advanceToPre

  return (
    <div className="col">
      <div className="disclaimer" role="note">Simulation only — no real-money wagering.</div>

      <Card
        title="Hypothetical Bets ($2 base)"
        actions={<Chip>{presentation}</Chip>}
      >
        {!betsOpen && (
          <p className="chip warn" style={{ display: 'inline-block' }}>
            Bets are closed (race is {presentation}). Bets accepted only before the gate loads.
          </p>
        )}

        <div className="row" style={{ marginTop: 8 }}>
          <label>Bet type
            <select value={type} onChange={(e) => { setType(e.target.value as BetType); setSel([]) }}>
              {availableTypes.map((t) => <option key={t} value={t}>{BET_TYPE_LABEL[t]}</option>)}
            </select>
          </label>
        </div>

        {!canShow && <p className="muted" style={{ marginTop: 8 }}>Show betting requires ≥ 5 starters (field has {starters.length}).</p>}
        {!canTrifecta && <p className="muted">Trifecta requires ≥ 4 starters (field has {starters.length}).</p>}

        <div style={{ marginTop: 12 }}>
          <p className="muted">Select {maxSel === 1 ? 'a horse' : `up to ${maxSel} (order = selection order for non-box)`}:</p>
          <div className="row" style={{ marginTop: 6 }}>
            {field.map((p) => (
              <button
                key={p}
                className={`tap${sel.includes(p) ? ' primary' : ''}`}
                style={{ width: 48 }}
                onClick={() => toggleProgram(p)}
                aria-pressed={sel.includes(p)}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="spread" style={{ marginTop: 12 }}>
          <span className="muted">
            {previewCombos > 0
              ? `${previewCombos} combination(s) · $${previewCost}`
              : 'Select horse(s) to preview the ticket'}
          </span>
          <button className="primary" onClick={handleAdd} disabled={!betsOpen || sel.length === 0}>
            Add bet
          </button>
        </div>
      </Card>

      <Card title={`Your bets (${project.bets.length}) — $${totalStaked} staked`}>
        {project.bets.length === 0 ? (
          <Empty>No bets placed.</Empty>
        ) : (
          <table>
            <thead><tr><th>Type</th><th>Selections</th><th className="num">Combos</th><th className="num">Cost</th><th></th></tr></thead>
            <tbody>
              {project.bets.map((b) => (
                <tr key={b.id}>
                  <td>{BET_TYPE_LABEL[b.type]}</td>
                  <td className="mono">{b.selections.join(' ')}</td>
                  <td className="num">{b.combinations}</td>
                  <td className="num">${b.totalCost}</td>
                  <td>{betsOpen && <button className="danger tap" onClick={() => removeBet(b.id)}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Run the Race">
        <p className="muted">When ready, load the gate. Pools freeze and bets lock (§9.1).</p>
        <div className="row" style={{ marginTop: 8 }}>
          {presentation === 'setup' && (
            <button className="primary" onClick={() => dispatch('advance')}>To pre-race</button>
          )}
          {presentation === 'pre_race' && (
            <button className="primary" onClick={() => { if (dispatch('loadGate')) { dispatch('startRace'); onProceed() } }}>
              Load the gate &amp; run
            </button>
          )}
          {!betsOpen && presentation !== 'official_result' && (
            <button onClick={onProceed}>Go to results</button>
          )}
        </div>
      </Card>
    </div>
  )
}
