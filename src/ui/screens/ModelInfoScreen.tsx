/**
 * "How the Model Works" page (FR-4.4, AT-6) — renders the fixed v1 weights
 * and documents the handicapping methodology. Weights come from
 * model_weights_v1.json (single source of truth), not hardcoded.
 */

import { Card } from '@/ui/components/primitives'
import { modelWeights } from '@/data'

export function ModelInfoScreen() {
  const w = modelWeights.blendWeights
  const b = modelWeights.componentB_speedFigure
  const a = modelWeights.componentA_ainslie
  const d = modelWeights.componentD_benter
  const p = modelWeights.probabilityBlend
  const c = modelWeights.confidence
  const m = modelWeights.marketModel

  return (
    <div className="col">
      <Card title="How the Model Works">
        <p>
          TRS handicaps each entrant with five independent components, blends them
          with fixed expert weights into a composite rating, and converts that
          into calibrated win/place/show probabilities. All weights below are v1
          defaults loaded from <code>model_weights_v1.json</code> — they are not
          user-tunable in v1 (tuning is deferred to v2).
        </p>
      </Card>

      <Card title="Blend Weights (§6.6)">
        <table>
          <thead><tr><th>Component</th><th>Weight</th></tr></thead>
          <tbody>
            <tr><td>A — Ainslie factor analysis</td><td className="num">{pct(w.A)}</td></tr>
            <tr><td>B — Speed figures</td><td className="num">{pct(w.B)}</td></tr>
            <tr><td>C — Pace analysis</td><td className="num">{pct(w.C)}</td></tr>
            <tr><td>D — Benter-inspired probabilistic</td><td className="num">{pct(w.D)}</td></tr>
            <tr><td>E — Current-meet factors</td><td className="num">{pct(w.E)}</td></tr>
          </tbody>
        </table>
        <p className="muted" style={{ marginTop: 8 }}>
          Composite R_i = {w.A}A + {w.B}B + {w.C}C + {w.D}D + {w.E}E. Win probability =
          softmax(R_i / {p.softmaxScaleConstant}) blended {pct(p.blendComposite)} with the
          Component-D multinomial, then renormalized.
        </p>
      </Card>

      <Card title="Component A — Ainslie sub-weights">
        <table>
          <thead><tr><th>Factor</th><th className="num">Weight</th></tr></thead>
          <tbody>
            <tr><td>Class</td><td className="num">{pct(a.class)}</td></tr>
            <tr><td>Form cycle</td><td className="num">{pct(a.formCycle)}</td></tr>
            <tr><td>Consistency</td><td className="num">{pct(a.consistency)}</td></tr>
            <tr><td>Connections</td><td className="num">{pct(a.connections)}</td></tr>
            <tr><td>Post &amp; weight</td><td className="num">{pct(a.postWeight)}</td></tr>
          </tbody>
        </table>
      </Card>

      <Card title="Component B — Speed figures">
        <p>Best-of-last-3 {pct(b.bestOfLast3)} · recency-weighted avg {pct(b.recencyWeightedAverage)} · trend {pct(b.trend)}.</p>
        <p className="muted">Recency weights (most-recent first): {b.recencyWeights.join(', ')}. Figures earned off-surface discounted 8%; off-distance (&gt;2f) discounted 5%.</p>
        <p className="muted">If a figure is missing, one is computed: <code>fig = basePar − 2.2·(finalTime − parTime) − trackVariant</code>, clamped 0–130, and labelled "computed".</p>
      </Card>

      <Card title="Component D — Benter-inspired">
        <p>Conditional-logit-style multinomial: utility u_i = Σ β·x over standardized features; probabilities p_i = exp(u_i/τ)/Σ with temperature τ = {d.temperature}.</p>
        <p className="muted">Coefficients: {Object.entries(d.coefficients).map(([k, v]) => `${k}=${v}`).join(', ')}. Interaction {d.interaction.name} = {d.interaction.coefficient}.</p>
      </Card>

      <Card title="Confidence deductions (§6.6)">
        <ul>
          <li>−{c.missingPerformancePerBelow5} per missing past performance below 5</li>
          <li>−{c.missingFractionalsOrSpeedFigure} per record missing fractionals or speed figure</li>
          <li>−{c.allAiGenerated} if all records are AI-generated</li>
          <li>−{c.mostRecentOver90Days} if most recent race &gt; 90 days old</li>
          <li>−{c.unmatchedJockeyOrTrainerNonNeutral} per unmatched jockey/trainer at a non-neutral meet</li>
        </ul>
      </Card>

      <Card title="Simulated market (§8.2)">
        <p className="muted">Crowd money per outcome ∝ p^{m.longshotBiasGamma} · exp(ε), ε ~ Normal(0, σ). Longshot-bias exponent γ = {m.longshotBiasGamma}. Pool shares: {Object.entries(m.poolShares).map(([k, v]) => `${k} ${pct(v)}`).join(' · ')}.</p>
      </Card>

      <Card title="Simulation (§7)">
        <p className="muted">Discrete-time, 0.1s ticks, single 32-bit seed (mulberry32). Same inputs + seed ⇒ identical finish order, times, event log, payouts, and animation timeline (NFR-1). 1 length = 0.17 s.</p>
      </Card>
    </div>
  )
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`
}
