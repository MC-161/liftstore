import { useMemo, useState } from 'react'
import { Cdf } from '../api/cdf'
import { classChange, classSweep, distribution } from '../api/endpoints'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { int, kg, pctText, signed } from '../lib/format'
import { CLASS_COUNT, classBodyweight, classGroup, className, group, ipfClassIndex, toQuery, total, type Inputs } from '../lib/inputs'
import { useSubmit } from '../lib/useSubmit'
import { CountUp, i as stagger } from '../lib/motion'
import { navigate } from '../router'

// Classes with fewer results than this are drawn faint and can't be "best":
// a percentile over a few hundred results is too easy to top (spec 3.4 --
// grey them, don't remove them).
const THIN = 500
// The measured rate comes from ONE-class moves (median bodyweight change ~5 kg).
// Applying it to a three-class cut is extrapolation, so those classes are drawn
// faint and can't be "best". Without this, 0 kg/kg puts an 83 kg lifter's
// total in the 53 kg class at the 100th percentile.
const REACH = 1

const num = (v: number) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1)

async function load(i: Inputs) {
  const g = group(i)
  const t = total(i)
  // Nine Distributions, one CDF per class for the LIVE slider, in one Promise.all.
  const [dists, sweep, down, up] = await Promise.all([
    Promise.all(Array.from({ length: CLASS_COUNT }, (_, c) => distribution(classGroup(i, c), 'LIFT_KIND_TOTAL'))),
    classSweep(g, 'LIFT_KIND_TOTAL', t),
    classChange(g, -1),
    classChange(g, 1),
  ])
  return { dists, sweep, down, up }
}

export function WeightClass({ inputs, params }: { inputs: Inputs; params: URLSearchParams }) {
  const key = toQuery(inputs)
  const res = useSubmit(key, () => load(inputs))
  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main">
        {res.state === 'loading' && <Loading shape="classes" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && <Body key={key} inputs={inputs} data={res.data} initialLoss={params.get('loss')} />}
      </main>
    </>
  )
}

function Body({ inputs, data, initialLoss }: { inputs: Inputs; data: Awaited<ReturnType<typeof load>>; initialLoss: string | null }) {
  // Measured, not assumed: the median of (total change / bodyweight change)
  // over lifters who actually moved DOWN a class.
  const measured = Math.round(data.down.medianTotalPerBwKg * 10) / 10
  const parsed = initialLoss === null ? NaN : Number(initialLoss)
  const [loss, setLoss] = useState(Number.isFinite(parsed) ? parsed : measured)
  // Click a bar or a table row to pin that class and see how its number is made.
  const [pinned, setPinned] = useState<number | null>(null)

  const cdfs = useMemo(() => data.dists.map((d) => new Cdf(d.bins)), [data])
  const t = total(inputs)
  const own = ipfClassIndex(inputs.sex, inputs.bw)

  const rows = data.sweep.rows.map((r, c) => {
    const s = r.summary!
    const targetBw = classBodyweight(inputs.sex, c, inputs.bw)
    const projected = t - (inputs.bw - targetBw) * loss
    // Own class: the server's exact percentile. Elsewhere: the class's CDF at
    // the projected total, so the slider stays local.
    const pct = s.n === 0 ? null : c === own && r.hasPercentile ? r.percentile : cdfs[c].percentileAt(projected)
    return { c, label: className(inputs.sex, c), n: s.n, mean: s.mean, targetBw, projected, pct, diff: projected - s.mean }
  })

  const reachable = (c: number) => Math.abs(c - own) <= REACH
  const eligible = rows.filter((r) => r.pct !== null && r.n >= THIN && reachable(r.c))
  const best = eligible.reduce<(typeof rows)[number] | null>((a, r) => (a === null || r.pct! > a.pct! ? r : a), null)
  const current = rows[own]

  function onLoss(v: number) {
    setLoss(v)
    navigate(`/wc?${toQuery(inputs, { loss: v.toFixed(1) })}`, true) // URL is the state; replace, no history spam
  }

  const lo = Math.min(-2, measured - 1)
  const hi = Math.max(6, measured + 1)
  const markerAt = ((measured - lo) / (hi - lo)) * 100

  const moveTo = best && best.c !== own && best.pct !== null && current.pct !== null && best.pct > current.pct ? best : null
  const cut = moveTo ? inputs.bw - moveTo.targetBw : 0
  // The rate is measured on the moves people made. A cut well past theirs is a
  // different thing to ask of it, and of the lifter.
  const usual = Math.abs(data.down.medianBwDelta)
  const bigCut = cut > 0 && usual > 0 && cut > usual * 1.3

  return (
    <div className="wc">
      <section className="wc-say">
        <p className="eyebrow">Weight class, {current.label} kg now, {kg(inputs.bw)} kg bodyweight</p>
        <h1 className="headline">
          {moveTo
            ? <>At {moveTo.label}{'\u00a0'}kg you’d rank <span className="hl">{pctText(moveTo.pct!)}</span></>
            : <>Stay at {current.label}{'\u00a0'}kg</>}
        </h1>
        <p className="lede">
          {moveTo ? (
            <>
              That’s {cut > 0 ? `${kg(cut)} kg of bodyweight to cut` : `${kg(-cut)} kg of bodyweight to gain`}{bigCut && <>, and lifters who moved down a class usually dropped about {kg(usual)} kg</>}.{' '}
              {Math.abs(loss) < 0.05
                ? <>Lifters who made that move typically kept their total, so the same <b>{kg(t)} kg</b> that ranks {current.pct === null ? '—' : pctText(current.pct)} here would rank higher there.</>
                : <>At {loss.toFixed(1)} kg of total per kg, your {kg(t)} kg becomes <b>{kg(moveTo.projected)} kg</b>, against the {current.pct === null ? '—' : pctText(current.pct)} percentile where you are now.</>}
            </>
          ) : (
            <>Your {kg(t)} kg ranks {current.pct === null ? '—' : <b>{pctText(current.pct)}</b>} here, and no class one step away ranks you higher at {loss.toFixed(1)} kg of total per kg.</>
          )}
        </p>
      </section>

      <section className="vcard rim wc-chart rise">
        <div className="ph">
          <h2>Your percentile in each class</h2>
          <span className="sub">Tap a class to see how its number is made</span>
        </div>
        <div className="sweep">
          {rows.map((r) => {
            const h = r.pct === null ? 0 : 16 + (r.pct / 100) * 240
            const cls = `col${best?.c === r.c ? ' best' : ''}${r.c === own ? ' own' : ''}${r.n < THIN || !reachable(r.c) ? ' thin' : ''}${pinned === r.c ? ' pinned' : ''}`
            return (
              <button type="button" key={r.c} className={cls} title={`n = ${int(r.n)}`} aria-pressed={pinned === r.c}
                onClick={() => setPinned(pinned === r.c ? null : r.c)}>
                <span className="marker">{best?.c === r.c ? 'Best' : r.c === own ? 'You' : ''}</span>
                <span className="pct">{r.pct === null ? '—' : <CountUp value={r.pct} format={pctText} />}</span>
                {/* --h: bar height on desktop; --p: bar width when it lies flat on a phone. */}
                <span className="stem grow-y" style={{ '--h': `${h}px`, '--p': `${r.pct ?? 0}%`, ...stagger(r.c) } as React.CSSProperties} />
                <span className="cls">{r.label}</span>
                <span className="meta mono">{kg(r.projected)}</span>
              </button>
            )
          })}
        </div>
        {pinned !== null && (() => {
          const r = rows[pinned]
          const diff = inputs.bw - r.targetBw
          return (
            <div className="well wc-detail rise">
              <div className="ph"><h2>{r.label} kg{r.c === own ? ', your class' : ''}</h2><b className="mono">{r.pct === null ? '—' : pctText(r.pct)}</b></div>
              <p className="sub">
                {r.c === own
                  ? <>You compete at {kg(inputs.bw)} kg. Your {kg(t)} kg total, ranked by the engine against {int(r.n)} results.</>
                  : <>Compete at {kg(r.targetBw)} kg ({signed(-diff)} kg bodyweight). At {loss.toFixed(1)} kg of total per kg,
                    your total becomes {kg(r.projected)} kg, read against {int(r.n)} results in the class.</>}
                {r.n > 0 && <> The class averages {kg(r.mean)} kg, {kg(Math.abs(r.diff))} kg {r.diff >= 0 ? 'less' : 'more'} than that.</>}
              </p>
            </div>
          )
        })()}
        <p className="sub wc-foot">Kilograms under each bar are your total there. Faint classes are more than one move away or have under {int(THIN)} results, so treat them as a sketch.</p>
      </section>

      <section className="vcard rim wc-rate rise">
        <div className="ph">
          <h2><label htmlFor="loss">What a kilo of bodyweight is worth</label></h2>
          <span className="wc-val"><b className="mono">{num(loss)}</b> kg of total per kg</span>
        </div>
        <div className="wc-slider">
          <input id="loss" type="range" min={lo} max={hi} step={0.1} value={loss}
            style={{ '--fill': `${((loss - lo) / (hi - lo)) * 100}%` } as React.CSSProperties}
            onChange={(e) => onLoss(Number(e.target.value))} />
          <span className="wc-mark" style={{ left: `${markerAt}%` }} aria-hidden="true"><i />Measured, {measured.toFixed(1)}</span>
        </div>
        <div className="wc-ends sub"><span>{num(lo)}</span><span>{num(hi)}</span></div>
        <p className="sub">
          Lighter classes: your total minus {loss.toFixed(1)} kg for each kg cut to the class limit. Heavier: plus, per kg gained.
          The measured {measured.toFixed(1)} is the median over {int(data.down.transitions)} moves down one class by {int(data.down.lifters)} lifters
          (median bodyweight change {signed(data.down.medianBwDelta)} kg). Lifters moving up gained a median {data.up.medianTotalPerBwKg.toFixed(1)} kg
          per kg, which includes the training between meets.
        </p>
      </section>

      <section className="wc-table">
        <div className="ph"><h2>Every class</h2><span className="sub">Your total there, against each class’s results</span></div>
        <table className="pop">
          <thead>
            <tr>
              {['Class', 'Results', 'Average', 'Your total there', 'vs average', 'Percentile'].map((x) => <th key={x} scope="col">{x}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.c} className={`${r.c === own ? 'current' : ''}${pinned === r.c ? ' pinned' : ''}${r.n < THIN || !reachable(r.c) ? ' thin' : ''}`}
                onClick={() => setPinned(pinned === r.c ? null : r.c)}>
                <td>{r.label} kg {r.c === own && <span className="you">You</span>}</td>
                <td className="mono">{int(r.n)}</td>
                <td className="mono">{r.n ? kg(r.mean) : '—'}</td>
                <td className="mono">{kg(r.projected)}</td>
                <td className="mono">{r.n ? signed(r.diff) : '—'}</td>
                <td className="mono">{r.pct === null ? '—' : pctText(r.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
