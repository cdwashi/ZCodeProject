/**
 * Results screen — official order, margins, times, payouts, gimmick winners,
 * bet settlements, seed, and a non-animated text summary (FR-6.3, FR-6.5, AT-10).
 * Canvas replay lands in Phase 4B; this screen always works as the text fallback.
 */

import { useTrsStore } from '@/state/store'
import { Card, Chip, Empty } from '@/ui/components/primitives'
import { BET_TYPE_LABEL } from '@/contracts/enums'
import { RaceCanvas, type RenderHorse } from '@/ui/components/RaceCanvas'

export function ResultsScreen() {
  const project = useTrsStore((s) => s.project)
  const runtime = useTrsStore((s) => s.runtime)
  const presentation = useTrsStore((s) => s.presentation)
  const setRaceSeed = useTrsStore((s) => s.setRaceSeed)
  const raceAgain = useTrsStore((s) => s.raceAgain)
  const dispatch = useTrsStore((s) => s.dispatch)
  if (!project) return null

  const result = runtime.result
  const race = project.races.find((r) => r.id === runtime.raceId) ?? null

  if (!race) return <Empty><p>No race selected.</p></Empty>
  if (!result) {
    return (
      <Empty>
        <p>No result yet — run the race from the Betting tab.</p>
        {presentation === 'pre_race' && (
          <button className="primary" onClick={() => { if (dispatch('loadGate')) { dispatch('startRace') } }}>
            Load the gate &amp; run
          </button>
        )}
      </Empty>
    )
  }

  const findHorse = (program: number) =>
    project.horses.find((h) => race.entries.find((e) => e.programNumber === program && e.horseId === h.id))

  // Build render-horse descriptors for the canvas.
  const renderHorses: RenderHorse[] = race.entries
    .filter((e) => !e.scratched)
    .map((e) => {
      const horse = project.horses.find((h) => h.id === e.horseId)!
      return { programNumber: e.programNumber, silksColor: horse.silksColor, name: horse.name }
    })

  const copySeed = () => {
    void navigator.clipboard?.writeText(result.seed)
  }

  // Text summary (FR-6.5 accessibility/low-power fallback).
  const summary = [
    `${race.name} — ${race.distanceFurlongs}f ${race.surface}`,
    `Winner: #${result.officialOrder[0]} (${findHorse(result.officialOrder[0])?.name ?? ''})`,
    `Final time: ${result.finalTimeSec}s`,
    `Order: ${result.officialOrder.join(', ')}`,
    `Margins: ${result.marginsLengths.map((m) => `${m}L`).join(', ')}`,
    `Seed: ${result.seed}`,
  ].join('\n')

  return (
    <div className="col">
      <RaceCanvas
        result={result}
        horses={renderHorses}
        distanceFurlongs={race.distanceFurlongs}
        mode={runtime.replayMode ? 'replay' : 'live'}
        onComplete={!runtime.replayMode && presentation === 'live_race' ? () => dispatch('finishRace') : undefined}
      />

      <Card title="Official Result" actions={<Chip>{presentation}</Chip>}>
        <table>
          <thead>
            <tr><th>Finish</th><th>#</th><th>Horse</th><th className="num">Margin</th></tr>
          </thead>
          <tbody>
            {result.officialOrder.map((program, i) => {
              const horse = findHorse(program)
              return (
                <tr key={program}>
                  <td className="num"><strong>{i + 1}</strong></td>
                  <td className="num">{program}</td>
                  <td>{horse?.name ?? '—'}</td>
                  <td className="num">{i === 0 ? '—' : `${result.marginsLengths[i]}L`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 12 }}>
          <Chip>Final {result.finalTimeSec}s</Chip>
          <Chip className="mono">¼ {result.fractionalTimes.quarterSec}s</Chip>
          <Chip className="mono">½ {result.fractionalTimes.halfSec}s</Chip>
          {result.fractionalTimes.sixFurlongSec && <Chip className="mono">6f {result.fractionalTimes.sixFurlongSec}s</Chip>}
        </div>
      </Card>

      <Card title="Payouts ($2 base)">
        <div className="grid2">
          <div>
            <h2 style={{ fontSize: 14, color: 'var(--text-muted)', margin: '0 0 6px' }}>Win / Place / Show</h2>
            <table>
              <thead><tr><th>Pool</th><th>#</th><th className="num">Pays</th></tr></thead>
              <tbody>
                {result.payouts.win.map((p) => <PayoutRow key="w" label="Win" p={p} />)}
                {result.payouts.place.map((p) => <PayoutRow key={`pl${p.combination[0]}`} label="Place" p={p} />)}
                {result.payouts.show.map((p) => <PayoutRow key={`sh${p.combination[0]}`} label="Show" p={p} />)}
              </tbody>
            </table>
          </div>
          <div>
            <h2 style={{ fontSize: 14, color: 'var(--text-muted)', margin: '0 0 6px' }}>Gimmick Winners</h2>
            <table>
              <thead><tr><th>Pool</th><th>Combo</th><th className="num">Pays</th></tr></thead>
              <tbody>
                {result.payouts.exacta.map((p) => <PayoutRow key="ex" label="Exacta (Perfecta)" p={p} />)}
                {result.payouts.quinella.map((p) => <PayoutRow key="q" label="Quinella" p={p} />)}
                {result.payouts.trifecta.map((p) => <PayoutRow key="tf" label="Trifecta" p={p} />)}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card title="Your Bet Settlements">
        {result.betSettlements.length === 0 ? (
          <Empty>No bets placed on this race.</Empty>
        ) : (
          <table>
            <thead><tr><th>Bet</th><th>Result</th><th className="num">Stake</th><th className="num">Return</th><th className="num">Net</th></tr></thead>
            <tbody>
              {result.betSettlements.map((s) => {
                const bet = project.bets.find((b) => b.id === s.betId)
                return (
                  <tr key={s.betId}>
                    <td>{bet ? BET_TYPE_LABEL[bet.type] : 'Bet'} {bet?.selections.join(' ')}</td>
                    <td><Chip kind={s.result === 'win' ? 'good' : s.result === 'refund' ? 'warn' : 'bad'}>{s.result}</Chip></td>
                    <td className="num">${s.stake}</td>
                    <td className="num">${s.returnAmount}</td>
                    <td className="num" style={{ color: s.net >= 0 ? 'var(--green)' : 'var(--red)' }}>
                      {s.net >= 0 ? '+' : ''}${s.net}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Text Summary (accessibility fallback)">
        <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{summary}</pre>
      </Card>

      <Card title="Replay & Re-run">
        <div className="row">
          <Chip className="mono">seed: {result.seed}</Chip>
          <button onClick={copySeed}>Copy seed</button>
          {presentation === 'replay_available' || presentation === 'post_race_payouts' ? (
            <button onClick={() => dispatch('enableReplay')}>Enable replay</button>
          ) : null}
          {presentation === 'replay_available' && (
            <button className="primary" onClick={() => dispatch('replay')}>Replay (Phase 4B canvas)</button>
          )}
          <button onClick={() => raceAgain(true)}>Race again (new seed)</button>
          <button onClick={() => { setRaceSeed(result.seed); raceAgain(false) }}>Race again (same seed)</button>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Replay renders from the saved position table (no re-simulation) — full canvas in Phase 4B.
        </p>
      </Card>
    </div>
  )
}

function PayoutRow({ label, p }: { label: string; p: { combination: number[]; payoutPer2: number; note?: string } }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{p.combination.join(' ')}</td>
      <td className="num">${p.payoutPer2}{p.note ? <span className="muted" title={p.note}>*</span> : null}</td>
    </tr>
  )
}
