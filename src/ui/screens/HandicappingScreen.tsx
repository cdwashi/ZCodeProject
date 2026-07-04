/**
 * Handicapping screen — per-horse component scores, blended probabilities,
 * fair odds, projected finish, confidence, reason codes (FR-4.2–4.5, AT-3).
 * The transparency screen: every number is explained (NFR-3).
 */

import { useTrsStore } from '@/state/store'
import { Card, Chip, Empty, ScoreBar, Silks } from '@/ui/components/primitives'
import type { HandicapForHorse } from '@/contracts'

export function HandicappingScreen() {
  const project = useTrsStore((s) => s.project)
  const runtime = useTrsStore((s) => s.runtime)
  if (!project) return null

  const race = project.races.find((r) => r.id === runtime.raceId) ?? null
  const handicap = runtime.handicap

  if (!race) return <Empty><p>No race selected. Set one up on the Race Setup tab.</p></Empty>
  if (!handicap) {
    return <Empty><p>Add at least one entry on the Race Setup tab to see handicapping.</p></Empty>
  }

  // Sort display by pWin desc (favorite first).
  const ranked = [...handicap.perHorse].sort((a, b) => b.pWin - a.pWin)
  const horseByProgram = new Map(project.horses.map((h) => [h.pastPerformances[0]?.id, h]))
  void horseByProgram
  const findHorse = (horseId: string) => project.horses.find((h) => h.id === horseId)

  return (
    <div className="col">
      <Card
        title="Handicapping Analysis"
        actions={<Chip>Field confidence {handicap.fieldConfidence}</Chip>}
      >
        <p className="muted" style={{ marginBottom: 12 }}>
          Blended weights — Ainslie {pct(handicap.weights.A)} · Speed {pct(handicap.weights.B)} ·
          Pace {pct(handicap.weights.C)} · Benter {pct(handicap.weights.D)} · Meet {pct(handicap.weights.E)}.
          Probabilities via softmax + 70/30 blend; place/show via Harville.
        </p>

        <table>
          <thead>
            <tr>
              <th>#</th><th>Horse</th><th className="num">Win %</th><th className="num">Place</th>
              <th className="num">Show</th><th className="num">Fair odds</th><th className="num">Proj.</th>
              <th className="num">Conf.</th><th>Top reasons</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((h) => {
              const horse = findHorse(h.horseId)
              return (
                <tr key={h.programNumber}>
                  <td className="num">{h.programNumber}</td>
                  <td>{horse && <Silks color={horse.silksColor} name={horse.name} />} {horse?.name ?? '—'}</td>
                  <td className="num"><strong>{pct(h.pWin)}</strong></td>
                  <td className="num">{pct(h.pPlace)}</td>
                  <td className="num">{pct(h.pShow)}</td>
                  <td className="num">{h.fairOddsFraction}</td>
                  <td className="num">{h.projectedFinish}</td>
                  <td className="num">
                    <span className={h.confidence < 70 ? '' : 'muted'}>{h.confidence}</span>
                    {h.confidence < 70 && <Chip kind="warn">low</Chip>}
                  </td>
                  <td>
                    <div className="col" style={{ gap: 2 }}>
                      {h.reasonCodes.slice(0, 3).map((r, i) => (
                        <span key={i} className="muted" style={{ fontSize: 12 }}>• {r}</span>
                      ))}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>

      <Card title="Component Detail (AT-3)">
        <table>
          <thead>
            <tr>
              <th>#</th><th>A Ainslie</th><th>B Speed</th><th>C Pace</th><th>D Benter</th><th>E Meet</th>
              <th className="num">Composite</th><th>Warnings</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((h) => (
              <tr key={h.programNumber}>
                <td className="num">{h.programNumber}</td>
                {(['A', 'B', 'C', 'D', 'E'] as const).map((k) => {
                  const c = h.components.find((x) => x.component === k)!
                  return (
                    <td key={k} title={`${c.positive} / ${c.negative}${c.imputed ? ' (imputed)' : ''}`}>
                      <div className="row" style={{ gap: 4 }}>
                        <ScoreBar value={c.score} />
                        <span className="num" style={{ fontSize: 12, width: 28 }}>{Math.round(c.score)}</span>
                        {c.imputed && <Chip kind="warn">calc</Chip>}
                      </div>
                    </td>
                  )
                })}
                <td className="num"><strong>{h.compositeRating}</strong></td>
                <td>
                  {h.warnings.length === 0
                    ? <span className="muted">—</span>
                    : h.warnings.map((w, i) => <div key={i} className="chip warn" style={{ fontSize: 11, display: 'block', marginBottom: 2 }}>{w}</div>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`
}

export type { HandicapForHorse }
