// The body map, front and back. Each muscle belongs to the lift it does most of
// the work in, and is shaded by that lift's percentile: darker (lighter, on the
// dark theme) is higher. Whole muscles, never part-filled, because half a
// muscle would claim something about the muscle that the data doesn't know.
// The accent marks the weak lift.
//   squat    -> quads, inner thighs
//   bench    -> chest, front delts, triceps
//   deadlift -> hamstrings, glutes, lower back, lats, traps
// Everything else is neutral: no lift here is scored on it.

import type { Lift } from '../lib/format'
import type { Lit } from '../lib/lifts'

type Part = { d: string; lift: Lift | null }

const mirror = (d: string) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${200 - Number(x)} ${y}`)
const both = (lift: Lift | null, d: string): Part[] => [{ d, lift }, { d: mirror(d), lift }]
const one = (lift: Lift | null, d: string): Part[] => [{ d, lift }]

const HEAD = 'M100 12 Q118 12 118 34 Q118 56 100 56 Q82 56 82 34 Q82 12 100 12 Z'
const NECK = 'M92 54 L108 54 L110 66 L90 66 Z'
const FOOT = 'M78 386 L92 386 L95 400 L72 400 Q72 392 78 386 Z'
const FOREARM = 'M54 141 Q47 166 50 192 L59 192 Q67 166 66 141 Z'
const UPPER_ARM = 'M56 100 Q51 120 55 138 L66 137 Q70 118 68 104 Z'
const KNEE = 'M80 291 Q87 286 94 291 Q94 300 87 302 Q80 300 80 291 Z'

const FRONT: Part[] = [
  ...one(null, HEAD), ...one(null, NECK),
  ...one('deadlift', 'M90 64 Q100 70 110 64 L122 71 Q100 76 78 71 Z'),
  ...both('bench', 'M78 72 Q62 74 56 92 Q58 104 69 102 Q72 88 84 80 Z'),
  ...both('bench', 'M99 78 L85 80 Q73 90 74 104 Q86 113 99 109 Z'),
  ...both(null, UPPER_ARM),
  ...both(null, FOREARM),
  ...one(null, 'M88 113 Q100 117 112 113 L114 168 Q100 179 86 168 Z'),
  ...both(null, 'M75 108 Q85 113 87 117 L85 166 Q78 160 76 140 Q73 122 75 108 Z'),
  ...both('squat', 'M86 178 Q74 183 72 212 Q70 252 80 288 L94 288 Q101 242 98 186 Z'),
  ...both('squat', 'M99 181 L99 238 Q97 250 95 248 Q93 214 98 186 Z'),
  ...both(null, KNEE),
  ...both(null, 'M79 305 Q74 342 80 382 L91 382 Q97 342 93 305 Z'),
  ...both(null, FOOT),
]

const BACK: Part[] = [
  ...one(null, HEAD), ...one(null, NECK),
  ...one('deadlift', 'M100 56 L124 71 Q113 92 100 112 Q87 92 76 71 Z'),
  ...both(null, 'M76 72 Q62 74 56 92 Q58 104 69 102 Q72 88 80 79 Z'),
  ...both('bench', UPPER_ARM),
  ...both(null, FOREARM),
  ...both('deadlift', 'M77 82 Q70 116 80 150 L95 142 Q92 112 88 96 Q84 88 77 82 Z'),
  ...one('deadlift', 'M94 114 L106 114 L109 170 L91 170 Z'),
  ...both('deadlift', 'M99 173 Q80 172 75 191 Q78 210 98 209 Z'),
  ...both('deadlift', 'M76 212 Q72 252 80 288 L94 288 Q99 252 98 213 Z'),
  ...both(null, KNEE),
  ...both(null, 'M78 304 Q70 334 80 366 L92 366 Q99 334 93 304 Z'),
  ...both(null, 'M81 369 L91 369 L91 384 L81 384 Z'),
  ...both(null, FOOT),
]

// Names for the muscles of one lift, set in the gap between the two bodies.
// x, y: the point on the muscle; ly: the label's line. 400-wide units.
type Tag = { name: string; x: number; y: number; ly: number; side: 'front' | 'back' }
const TAGS: Record<Lift, Tag[]> = {
  squat: [
    { name: 'Inner thighs', x: 103, y: 206, ly: 206, side: 'front' },
    { name: 'Quads', x: 119, y: 240, ly: 240, side: 'front' },
  ],
  bench: [
    { name: 'Front delts', x: 137, y: 84, ly: 74, side: 'front' },
    { name: 'Chest', x: 113, y: 98, ly: 98, side: 'front' },
    { name: 'Triceps', x: 261, y: 122, ly: 122, side: 'back' },
  ],
  deadlift: [
    { name: 'Traps', x: 291, y: 80, ly: 74, side: 'back' },
    { name: 'Lats', x: 281, y: 118, ly: 112, side: 'back' },
    { name: 'Lower back', x: 296, y: 150, ly: 150, side: 'back' },
    { name: 'Glutes', x: 286, y: 192, ly: 192, side: 'back' },
    { name: 'Hamstrings', x: 285, y: 248, ly: 248, side: 'back' },
  ],
}
const EDGE = { front: 160, back: 240 }

// How far from empty (0) to full tone (1) a percentile sits. Never quite empty:
// a scored muscle always reads as scored.
export const depth = (percentile: number) => 0.12 + 0.88 * (Math.max(0, Math.min(100, percentile)) / 100)
export const shade = (percentile: number, weak = false) =>
  weak ? 'var(--accent-fill)' : `color-mix(in oklab, var(--tone-2) ${Math.round(depth(percentile) * 100)}%, var(--empty))`

function View({ parts, percentiles, weak, active, onHover, onPick }: {
  parts: Part[]; percentiles: Lit; weak: Lift | null; active: Lift | null
  onHover?: (l: Lift | null) => void; onPick?: (l: Lift) => void
}) {
  return (
    <>
      <g className="sil">{parts.map((p, k) => <path key={k} d={p.d} />)}</g>
      {parts.map(({ d, lift }, k) => lift ? (
        <path key={k} d={d} className={`m lit${lift === active ? ' on' : ''}`} style={{ fill: shade(percentiles[lift], lift === weak) }}
          onPointerEnter={onHover && ((e) => e.pointerType === 'mouse' && onHover(lift))}
          onPointerLeave={onHover && (() => onHover(null))}
          onClick={onPick && (() => onPick(lift))} />
      ) : <path key={k} d={d} className="m off" />)}
    </>
  )
}

// `named` labels one lift's muscles; `focus` also dims the other two.
export function BodyMap({ percentiles, weak = null, named = null, focus = null, onHover, onPick }: {
  percentiles: Lit; weak?: Lift | null; named?: Lift | null; focus?: Lift | null
  onHover?: (l: Lift | null) => void; onPick?: (l: Lift) => void
}) {
  const label = `Muscles shaded by percentile: squat ${Math.floor(percentiles.squat)}, bench ${Math.floor(percentiles.bench)}, deadlift ${Math.floor(percentiles.deadlift)}`
  const view = { percentiles, weak, active: focus, onHover, onPick }
  return (
    <div className={`bodyfill${onPick ? ' tappable' : ''}`} data-focus={focus ?? undefined}>
      <svg viewBox="34 4 332 420" role="img" aria-label={label}>
        <ellipse className="floor" cx="100" cy="408" rx="44" ry="6" />
        <ellipse className="floor" cx="300" cy="408" rx="44" ry="6" />
        <g><View parts={FRONT} {...view} /></g>
        <g transform="translate(200 0)"><View parts={BACK} {...view} /></g>
        {named && (
          <g key={named} className="tag">
            {TAGS[named].map((t) => (
              <g key={t.name}>
                <line x1={t.x} y1={t.y} x2={EDGE[t.side]} y2={t.ly} />
                <circle cx={t.x} cy={t.y} r={2.6} />
                <text x={EDGE[t.side] + (t.side === 'front' ? 4 : -4)} y={t.ly} dy="0.35em" textAnchor={t.side === 'front' ? 'start' : 'end'}>{t.name}</text>
              </g>
            ))}
          </g>
        )}
      </svg>
      <div className="fb"><span>Front</span><span>Back</span></div>
    </div>
  )
}

// The same body for the share card, in plain hex: the PNG export rasterises
// the card outside the page, where CSS variables and color-mix() don't resolve.
export type MapColors = { full: string; accent: string; sil: string; empty: string; off: string; edge: string }

function hexMix(hue: string, k: number, off: string): string {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const a = rgb(off), b = rgb(hue)
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * k))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

export function BodyMapGroup({ percentiles, weak, colors }: { percentiles: Lit; weak: Lift | null; colors: MapColors }) {
  const fill = (l: Lift | null) => !l ? colors.off : l === weak ? colors.accent : hexMix(colors.full, depth(percentiles[l]), colors.empty)
  const view = (parts: Part[]) => (
    <>
      <g fill={colors.sil} stroke={colors.sil} strokeWidth={7} strokeLinejoin="round">{parts.map((p, k) => <path key={k} d={p.d} />)}</g>
      <g stroke={colors.edge} strokeWidth={1.4} strokeLinejoin="round">{parts.map((p, k) => <path key={k} d={p.d} fill={fill(p.lift)} />)}</g>
    </>
  )
  return (
    <g>
      <g>{view(FRONT)}</g>
      <g transform="translate(200 0)">{view(BACK)}</g>
    </g>
  )
}
