/**
 * TRS small UI primitives — presentational helpers shared across screens.
 * Kept minimal; screens compose these. (NFR-4: semantic, keyboard-operable.)
 */

import type { ReactNode } from 'react'

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="spread" style={{ marginBottom: 12 }}>
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

export function Chip({ kind, className, children }: { kind?: 'ai' | 'warn' | 'good' | 'bad'; className?: string; children: ReactNode }) {
  const cls = ['chip']
  if (kind) cls.push(kind)
  if (className) cls.push(className)
  return <span className={cls.join(' ')}>{children}</span>
}

/** A horizontal 0–100 score bar (used for component scores + confidence). */
export function ScoreBar({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div className="bar-track" role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max}>
      <div className="bar-fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

/** The persistent simulation-only disclaimer (§11, AT-16). */
export function Disclaimer({ children }: { children: ReactNode }) {
  return <div className="disclaimer" role="note">{children}</div>
}

/** Silks color swatch. */
export function Silks({ color, name }: { color: string; name: string }) {
  return (
    <span
      aria-label={`${name} silks`}
      title={name}
      style={{
        display: 'inline-block',
        width: 16,
        height: 16,
        borderRadius: 3,
        background: color,
        border: '1px solid rgba(255,255,255,0.2)',
        verticalAlign: 'middle',
      }}
    />
  )
}
