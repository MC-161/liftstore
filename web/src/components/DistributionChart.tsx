import { useId, useMemo, useRef, useState } from 'react'
import type { Bin, Cdf } from '../api/cdf'
import { kg, pctText } from '../lib/format'

// The class as a curve, you as a line. Everything is placed on one kilogram
// scale: the curve, the round-number ticks, and each marker's own label, so
// nothing needs a legend. The curve is the real counts, smoothed; it is not a
// fitted normal. Under THIN results a curve would invent a shape, so those
// groups are drawn as plain bars.
const THIN = 500

type Marker = { value: number; label: string; tone: 'you' | 'other' | 'mean' }
type Props = {
  cdf: Cdf
  marker: number
  mean: number
  height?: number
  extra?: { value: number; label: string }[]
}

// Weighted moving average: 2.5 kg bins alternate between common and rare plate
// loadings and would otherwise draw as a comb. Counts move to neighbouring
// bins; none are invented.
function smooth(counts: number[], reach: number): number[] {
  return counts.map((_, i) => {
    let s = 0, w = 0
    for (let j = Math.max(0, i - reach); j <= Math.min(counts.length - 1, i + reach); j++) {
      const k = reach + 1 - Math.abs(i - j)
      s += counts[j] * k
      w += k
    }
    return s / w
  })
}

function merge(bins: Bin[], width: number): Bin[] {
  const out = new Map<number, number>()
  for (const b of bins) {
    const low = Math.floor(b.low / width) * width
    out.set(low, (out.get(low) ?? 0) + b.count)
  }
  return [...out].map(([low, count]) => ({ low, high: low + width, count }))
}

const W = 400

export function DistributionChart({ cdf, marker, mean, height = 160, extra = [] }: Props) {
  const gid = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null) // 0..1 across the plot

  // The body of the class, widened to fit the fixed markers. "You" can move
  // (what-if sliders), so the scale reserves the sliders' whole reach once
  // instead of rescaling under a drag.
  const others = Math.max(0, ...extra.map((m) => m.value))
  const anchor = useRef(marker).current
  const geom = useMemo(() => {
    if (cdf.empty) return null
    const first = cdf.bins[0].low
    const last = cdf.bins[cdf.bins.length - 1].high
    const lo = Math.min(Math.max(first, cdf.valueAt(0.2) - 10), anchor - 70)
    const hi = Math.max(Math.min(last, cdf.valueAt(99.8) + 10), anchor + 70, others + 20)
    const x = (v: number) => ((v - lo) / (hi - lo)) * W
    const step = [25, 50, 100, 200].find((s) => (hi - lo) / s <= 7) ?? 250
    const ticks: number[] = []
    for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t)

    const y = (share: number) => height - share * (height - 12)
    if (cdf.n < THIN) {
      const bars = merge(cdf.bins, 10)
      const peak = Math.max(...bars.map((b) => b.count))
      return { lo, hi, x, ticks, bars: bars.map((b) => ({ x: x(b.low), w: x(b.high) - x(b.low), h: (b.count / peak) * (height - 12) })), line: '', area: '' }
    }
    const s = smooth(cdf.bins.map((b) => b.count), 7)
    const peak = Math.max(...s)
    const line = cdf.bins.map((b, i) => `${i ? 'L' : 'M'}${x((b.low + b.high) / 2).toFixed(2)},${y(s[i] / peak).toFixed(2)}`).join(' ')
    const area = `${line} L${x(last)},${height} L${x(first)},${height} Z`
    return { lo, hi, x, ticks, bars: null, line, area }
  }, [cdf, height, others, anchor])

  if (!geom) return <p className="sub">No results in this group.</p>
  const { lo, hi, x, ticks, bars, line, area } = geom
  const at = (v: number) => Math.max(0, Math.min(100, (x(v) / W) * 100))

  // "You" and the average share a row and read outwards, away from each
  // other; anyone else gets the row above.
  const youRight = marker >= mean
  const marks: (Marker & { right: boolean; row: number })[] = [
    { value: mean, label: 'Average', tone: 'mean', right: !youRight && at(mean) < 78, row: extra.length },
    { value: marker, label: 'You', tone: 'you', right: youRight ? at(marker) < 78 : at(marker) < 14, row: extra.length },
    ...extra.map((m, k) => ({ ...m, tone: 'other' as const, right: at(m.value) < 60, row: k })),
  ]
  const head = (extra.length + 1) * 36

  function onMove(e: React.PointerEvent) {
    const r = box.current!.getBoundingClientRect()
    setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)))
  }
  const hv = hover === null ? 0 : lo + hover * (hi - lo)

  return (
    <div className="dist" role="img"
      aria-label={`Totals in this group from ${Math.round(lo)} to ${Math.round(hi)} kg. Average ${kg(mean)} kg, you ${kg(marker)} kg, ${pctText(cdf.percentileAt(marker))} percentile.`}>
      <div ref={box} className="dist-plot" style={{ paddingTop: head }} onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true">
          <defs>
            <clipPath id={`clip-${gid}`}><rect x={0} y={0} width={Math.max(0, x(marker))} height={height} /></clipPath>
          </defs>
          {[false, true].map((below) => (
            <g key={String(below)} className={below ? 'below' : 'all'} clipPath={below ? `url(#clip-${gid})` : undefined}>
              {bars ? bars.map((b) => <rect key={b.x} x={b.x + 0.5} y={height - b.h} width={Math.max(0.5, b.w - 1)} height={b.h} />) : <path d={area} />}
            </g>
          ))}
          {!bars && <path d={line} className="edge" vectorEffect="non-scaling-stroke" />}
        </svg>
        {marks.map((m) => (
          <div key={m.label} className={`dist-mk ${m.tone}${m.right ? '' : ' left'}`} style={{ left: `${at(m.value)}%`, top: m.row * 36 }}>
            <span><em>{m.label}</em><b className="mono">{kg(m.value)}</b></span>
          </div>
        ))}
        {hover !== null && (
          <>
            <i className="dist-hair" style={{ left: `${hover * 100}%`, top: head }} />
            <div className="tip" style={{ left: `clamp(84px, ${hover * 100}%, calc(100% - 84px))`, top: head + 8 }}>
              <b>{Math.round(hv)} kg</b> <span className="dim">beats {pctText(cdf.percentileAt(hv)) === '<1st' ? 'under 1' : Math.floor(cdf.percentileAt(hv))} in 100</span>
            </div>
          </>
        )}
      </div>
      <div className="dist-axis mono" aria-hidden="true">
        {ticks.map((t) => <span key={t} style={{ left: `${at(t)}%` }}>{t}</span>)}
      </div>
    </div>
  )
}
