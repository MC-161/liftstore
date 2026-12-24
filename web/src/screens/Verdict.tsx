import { useMemo, useState } from 'react'
import { Cdf } from '../api/cdf'
import {
  classTrend,
  conditionalPercentile,
  distribution,
  equipmentSwap,
  percentile,
  valueAtPercentile,
} from '../api/endpoints'
import { DistributionChart } from '../components/DistributionChart'
import { BodyFill, type Tone } from '../components/Figure'
import { type Lit } from '../lib/lifts'
import { CountUp, Roll } from '../lib/motion'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { abbreviate, int, kg, LIFT_LABEL, LIFT_WIRE, LIFTS, pctNumber, pctSuffix, pctText, signed, tier, type Lift } from '../lib/format'
import { EQUIP_LABEL, classGroup, className, equipWire, group, ipfClassIndex, toQuery, total, type Equip, type Inputs } from '../lib/inputs'
import { useSubmit } from '../lib/useSubmit'
import { navigate } from '../router'

const value = (i: Inputs, l: Lift) => (l === 'squat' ? i.s : l === 'bench' ? i.b : i.d)

async function load(i: Inputs) {
  const g = group(i)
  const cg = classGroup(i)
  const t = total(i)
  const swapTo: Equip = i.eq === 'raw' ? 'wraps' : 'raw'

  // Stage 1: everything that depends only on the inputs, in parallel.
  const [ps, pb, pd, pt, ds, db, dd, dt, at90, at99, swap, swapDist, trend] = await Promise.all([
    percentile(g, i.bw, 'LIFT_KIND_SQUAT', i.s),
    percentile(g, i.bw, 'LIFT_KIND_BENCH', i.b),
    percentile(g, i.bw, 'LIFT_KIND_DEADLIFT', i.d),
    percentile(g, i.bw, 'LIFT_KIND_TOTAL', t),
    distribution(cg, 'LIFT_KIND_SQUAT'),
    distribution(cg, 'LIFT_KIND_BENCH'),
    distribution(cg, 'LIFT_KIND_DEADLIFT'),
    distribution(cg, 'LIFT_KIND_TOTAL'),
    valueAtPercentile(g, i.bw, 'LIFT_KIND_TOTAL', 90),
    valueAtPercentile(g, i.bw, 'LIFT_KIND_TOTAL', 99),
    equipmentSwap(g.sex, equipWire(i.eq), equipWire(swapTo), cg.ipf_class, 'LIFT_KIND_TOTAL'),
    distribution({ ...cg, equipment: equipWire(swapTo) }, 'LIFT_KIND_TOTAL'),
    classTrend(cg, 'LIFT_KIND_TOTAL', 2014),
  ])

  // Stage 2: the verdict sentence needs to know which lift is strongest and
  // which weakest, and that comes from stage 1. One extra round trip.
  const lit: Lit = { squat: ps.percentile, bench: pb.percentile, deadlift: pd.percentile }
  const order = [...LIFTS].sort((a, b) => lit[a] - lit[b])
  const weakest = order[0]
  const strongest = order[2] === weakest ? order[1] : order[2]
  const cond = await conditionalPercentile(g, LIFT_WIRE[strongest], value(i, strongest), LIFT_WIRE[weakest], value(i, weakest), cg.ipf_class)

  return { ps, pb, pd, pt, ds, db, dd, dt, at90, at99, swap, swapTo, swapDist, trend, cond, weakest, strongest }
}

const toCdf = (d: { bins: { low: number; high: number; count: number }[] }) => new Cdf(d.bins)

export function Verdict({ inputs }: { inputs: Inputs }) {
  const key = toQuery(inputs)
  const res = useSubmit(key, () => load(inputs))
  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main">
        {res.state === 'loading' && <Loading shape="verdict" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && <VerdictBody key={key} inputs={inputs} data={res.data} />}
      </main>
    </>
  )
}

type Data = Awaited<ReturnType<typeof load>>
type Delta = Record<Lift, number>
const ZERO: Delta = { squat: 0, bench: 0, deadlift: 0 }

// "Less than all 3,272 of them" reads; "below the 1st percentile" doesn't.
function frequency(below: number, n: number, verb: string): string {
  if (below === 0) return `less than all ${int(n)} of them`
  if (below === n) return `more than all ${int(n)} of them`
  const k = Math.round((100 * below) / n)
  if (k < 1) return `fewer than 1 in 100 of them ${verb} less`
  if (k > 99) return `more than 99 in 100 of them`
  return `${k} in 100 of them ${verb} less`
}

// The verdict word, from the share of comparable lifters below you.
const VERDICTS = ['holding you back', 'a little behind', 'level', 'ahead'] as const
const verdictWord = (share: number) => (share < 0.25 ? VERDICTS[0] : share < 0.449 ? VERDICTS[1] : share > 0.55 ? VERDICTS[3] : VERDICTS[2])
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const PLURAL: Record<Lift, string> = { squat: 'Squats', bench: 'Bench presses', deadlift: 'Deadlifts' }
const step = (v: number) => Math.max(-20, Math.min(20, Math.round(v / 2.5) * 2.5))

function VerdictBody({ inputs, data }: { inputs: Inputs; data: Data }) {
  const [delta, setDelta] = useState<Delta>(ZERO)
  // Hovering a lift row, legend item or muscle spotlights that lift everywhere.
  const [focus, setFocus] = useState<Lift | null>(null)
  const put = (l: Lift, v: number) => setDelta((d) => ({ ...d, [l]: v }))

  const cdf = useMemo(
    () => ({
      squat: toCdf(data.ds), bench: toCdf(data.db), deadlift: toCdf(data.dd), total: toCdf(data.dt), swap: toCdf(data.swapDist),
      target: new Cdf(data.cond.targetBins),
    }),
    [data],
  )
  const server: Lit = { squat: data.ps.percentile, bench: data.pb.percentile, deadlift: data.pd.percentile }

  // LIVE: no request. At zero delta the server's exact number; once dragged,
  // the local CDF's.
  const moved = delta.squat !== 0 || delta.bench !== 0 || delta.deadlift !== 0
  const live: Lit = {
    squat: delta.squat ? cdf.squat.percentileAt(inputs.s + delta.squat) : server.squat,
    bench: delta.bench ? cdf.bench.percentileAt(inputs.b + delta.bench) : server.bench,
    deadlift: delta.deadlift ? cdf.deadlift.percentileAt(inputs.d + delta.deadlift) : server.deadlift,
  }
  const t = total(inputs)
  const projected = t + delta.squat + delta.bench + delta.deadlift
  const heroPct = moved ? cdf.total.percentileAt(projected) : data.pt.percentile
  const mean = data.dt.summary?.mean ?? 0
  const sd = data.dt.summary?.sd ?? 0
  const z = sd > 0 ? (projected - mean) / sd : 0

  // The verdict: the weak lift against lifters with the same strong lift.
  // Dragging the weak lift re-reads the same group; moving the strong lift
  // changes the group itself, so the sentence keeps today's reading.
  const { cond, weakest, strongest } = data
  const mine = value(inputs, weakest)
  const cv = value(inputs, strongest)
  const groupMoved = delta[strongest] !== 0
  const now = mine + (groupMoved ? 0 : delta[weakest])
  const todayShare = cond.n > 0 ? cond.below / cond.n : 0
  const share = !groupMoved && delta[weakest] && !cdf.target.empty ? cdf.target.percentileAt(now) / 100 : todayShare
  const word = verdictWord(share)
  const behind = !groupMoved && share < 0.449
  const gap = cond.targetMedian - now

  // Tones by live rank: weakest, middle, strongest; the weak lift carries the
  // accent while it is behind.
  const order = [...LIFTS].sort((a, b) => live[a] - live[b])
  const rankTone: Tone[] = ['tone-1', 'tone-3', 'tone-2']
  const tones = Object.fromEntries(order.map((l, k) => [l, l === weakest && behind ? 'acc' : rankTone[k]])) as Record<Lift, Tone>
  const roleOf = (l: Lift) => (tones[l] === 'acc' && order[0] !== l ? 'Behind typical' : ['Weakest', 'Middle', 'Strongest'][order.indexOf(l)])
  const low = order[0]

  // The next target: 90th, or 99th once past it.
  const target = data.pt.percentile >= 90 ? { p: 99, r: data.at99 } : { p: 90, r: data.at90 }
  const localTarget = cdf.total.valueAt(target.p)
  const disagree = Math.abs(localTarget - target.r.value) > cdf.total.binWidth

  // Client and server must agree on the class; if not, say so rather than
  // render numbers for a class the user isn't in.
  const clientClass = className(inputs.sex, ipfClassIndex(inputs.sex, inputs.bw))
  const classMismatch = data.pt.weightClass !== clientClass

  // Nearest: server returns 2 below + 3 at-or-above. Keep 2 each side and put
  // the user between them: five rows.
  const nb = data.pt.neighbours
  const below = nb.filter((n) => n.value < t).slice(-2)
  const above = nb.filter((n) => n.value >= t).slice(0, 2)
  const nearest = [
    ...above.slice().reverse().map((n) => ({ name: n.name, value: n.value, you: false })),
    { name: 'You', value: t, you: true },
    ...below.slice().reverse().map((n) => ({ name: n.name, value: n.value, you: false })),
  ]

  const trendRows = data.trend.rows.filter((r) => r.n > 0)
  const first = trendRows[0]
  const last = trendRows[trendRows.length - 1]
  const swapPct = data.swap.lifters > 0 ? cdf.swap.percentileAt(t + data.swap.medianDelta) : null

  // "Try": put the weak lift at typical (to the nearest plate, within reach).
  const tryTo = step(cond.targetMedian - mine)
  const tried = delta[weakest] === tryTo && tryTo !== 0
  const todayGap = cond.targetMedian - mine
  const newPct = cdf.total.percentileAt(t + todayGap)

  const eyebrow = `${data.pt.weightClass} kg class, ${EQUIP_LABEL[inputs.eq].toLowerCase()}, ${inputs.sex === 'm' ? 'men' : 'women'}, ${kg(inputs.bw)} kg bodyweight`
  const lead = groupMoved ? `Today your ${weakest} is` : delta[weakest] ? `At ${kg(now)}\u00a0kg your ${weakest} is` : `Your ${weakest} is`

  return (
    <div className={`vstudio${focus ? ` focus-${focus}` : ''}`}>
      <section className="vhero">
        <div className="say">
          <p className="eyebrow">{eyebrow}</p>
          {cond.n === 0 ? (
            <h1 className="headline">Nobody in the data {strongest}s {kg(cv)} kg with a recorded {weakest}.</h1>
          ) : (
            <h1 className="headline" aria-label={`${lead} ${word}`}>
              <span aria-hidden="true">{lead} </span>
              <span className="vx" aria-hidden="true">
                {VERDICTS.map((w) => <span key={w} className={w === word ? 'on' : undefined}>{w}</span>)}
              </span>
            </h1>
          )}
          {cond.n > 0 && (
            <p className="lede">
              {moved ? 'Today, lifters' : cond.allClasses ? 'Lifters' : 'Lifters your size'} who {strongest} about <b>{kg(cv)} kg</b> usually {weakest} around{' '}
              <b>{kg(cond.targetMedian)} kg</b>. You {weakest} <b>{kg(mine)} kg</b>, and {frequency(cond.below, cond.n, weakest)}.
            </p>
          )}
          <div className="pay">
            {moved ? (
              <p>
                That makes <b>{kg(projected)} kg</b> and {Math.floor(heroPct) === Math.floor(data.pt.percentile) ? 'keeps you at the' : `moves you from the ${pctText(data.pt.percentile)} to the`}{' '}
                <b>{pctText(heroPct)}</b> percentile. {cap(low)} is {low === weakest ? 'still' : 'now'} your lowest lift, at the {pctText(live[low])}.
              </p>
            ) : todayGap > 0 ? (
              <p>
                {cap(weakest)} {kg(cond.targetMedian)} kg and your total moves from the <b>{pctText(data.pt.percentile)}</b> to about the{' '}
                <b>{pctText(newPct)}</b> percentile in your class.
              </p>
            ) : (
              <p>Your {weakest} is at or past typical for lifters with your {strongest}.</p>
            )}
            <div className="pay-acts">
              {tryTo !== 0 && (
                <button className="btn" type="button" onClick={() => put(weakest, tried ? 0 : tryTo)}>
                  {tried ? 'Undo' : `Try ${kg(mine + tryTo)} kg`}
                </button>
              )}
              <button className="btn phone-only" type="button" onClick={() => navigate(`/share?${toQuery(inputs)}`)}>Share</button>
            </div>
          </div>
        </div>

        <figure className="stage">
          <BodyFill percentiles={live} tones={tones} focus={focus} onHover={setFocus} />
          <ol className="leg">
            {order.map((l) => (
              <li key={l} className={`h-${l}`} onMouseEnter={() => setFocus(l)} onMouseLeave={() => setFocus(null)}>
                <i style={{ background: `var(--${tones[l]})` }} />{LIFT_LABEL[l]} <b>{pctText(live[l])}</b> <span>{roleOf(l)}</span>
              </li>
            ))}
          </ol>
          <figcaption className="liq">Each muscle group fills to its percentile</figcaption>
        </figure>

        <div className="lifts">
          <div className="ph">
            <h2>Your lifts</h2>
            <button className="btn sm" type="button" disabled={!moved} onClick={() => setDelta(ZERO)}>Reset</button>
          </div>
          <p className="hint">Percentile in your class, 0 to 100</p>
          {LIFTS.map((l) => {
            const fl = 50 + (Math.min(0, delta[l]) / 40) * 100
            const fw = (Math.abs(delta[l]) / 40) * 100
            return (
              <div key={l} className={`lift h-${l}${tones[l] === 'acc' ? ' weak' : ''}`} role="group"
                aria-label={`${LIFT_LABEL[l]} ${kg(value(inputs, l) + delta[l])} kg, ${pctText(live[l])} percentile`}
                onMouseEnter={() => setFocus(l)} onMouseLeave={() => setFocus(null)}>
                <div className="t">
                  <span className="n">{LIFT_LABEL[l]}</span>
                  <span className="pc"><CountUp value={live[l]}>{(v) => <>{pctNumber(v)}<sup>{pctSuffix(v)}</sup></>}</CountUp></span>
                </div>
                <div className="meta"><span className="mono">{kg(value(inputs, l) + delta[l])} kg</span><span>{tier(live[l])}</span></div>
                <span className="ticks" aria-hidden="true">
                  <u style={{ width: `${Math.max(0, Math.min(100, live[l])).toFixed(1)}%` }} />
                  <i style={{ left: `${Math.max(0, Math.min(100, server[l])).toFixed(1)}%` }} />
                </span>
                <div className="try">
                  <label htmlFor={`d-${l}`}>What if</label>
                  <span className="sl">
                    <u style={{ left: `${fl}%`, width: `${fw}%` }} />
                    <input id={`d-${l}`} type="range" min={-20} max={20} step={2.5} value={delta[l]}
                      onChange={(e) => put(l, Number(e.target.value))}
                      aria-valuetext={`${kg(value(inputs, l) + delta[l])} kg, ${signed(delta[l])}`} />
                  </span>
                  <output htmlFor={`d-${l}`} className="mono">{delta[l] ? signed(delta[l]) : '0.0'} kg</output>
                </div>
                <div className="rng" aria-hidden="true"><span>&minus;20</span><span>+20 kg</span></div>
              </div>
            )
          })}
        </div>
      </section>

      <div className="vrow">
        {cond.n > 0 && cond.targetBins.length > 0 && (
          <section className="vcard rim">
            <h2>{PLURAL[weakest]} of lifters like you</h2>
            <GapChart cond={cond} mine={mine} delta={delta[weakest]} frozen={groupMoved} weakest={weakest} strongest={strongest} cv={cv}
              share={share} todayShare={todayShare} gap={gap} classLabel={data.pt.weightClass} inputs={inputs} onDelta={(v) => put(weakest, v)} />
          </section>
        )}
        <section className="vcard rim proj">
          <h2>{moved ? 'Projected total' : 'Your total'}</h2>
          <dl className="big">
            <div><dt>Total</dt><dd><Roll text={kg(projected)} /><small>kg</small></dd></div>
            <div><dt>Overall percentile</dt><dd><Roll text={pctNumber(heroPct)} /><sup>{pctSuffix(heroPct)}</sup></dd></div>
          </dl>
          <p className="sub">
            {moved ? `Today ${kg(t)} kg, ${pctText(data.pt.percentile)}. Projected ` : `Better than ${Math.floor(heroPct)} in 100. `}
            {signed(z, 2)} sd {moved ? 'vs' : 'from the'} class mean
          </p>
          <div className="next">
            <div><span>For the {target.p}th you need</span><b className="mono">{target.r.n > 0 ? `${kg(target.r.value)} kg` : '—'}</b></div>
            {target.r.n > 0 && (
              <p className="sub">
                {target.r.value > projected ? `${kg(target.r.value - projected)} kg to go. ` : 'You would be past the mark. '}
                Ties at {kg(target.r.value)} kg show as the {pctText(target.r.actualPercentile)}.
                {disagree && ` Local estimate ${kg(localTarget)} kg differs by more than a bin.`}
              </p>
            )}
          </div>
          {classMismatch && (
            <p className="sub" style={{ color: 'var(--danger)' }}>Server placed you in {data.pt.weightClass} kg; the client computed {clientClass} kg.</p>
          )}
        </section>
      </div>

      <div className="vlower">
        <section className="cls">
          <div className="ph"><h2>Totals in the {data.pt.weightClass} kg class</h2><span className="sub">{int(data.dt.summary?.n ?? 0)} results, mean {kg(mean)} kg, sd {kg(sd)} kg</span></div>
          <div className="well">
            <DistributionChart cdf={cdf.total} marker={projected} mean={mean} sd={sd} height={150} />
          </div>
          <p className="sub">Share of the class below each mark, read from the data.</p>
        </section>
        <section className="near">
          <h2>Nearest lifters by total</h2>
          <ol>
            {nearest.map((r, k) => (
              <li key={k} className={r.you ? 'you' : undefined}>
                <span title={r.you ? undefined : r.name}>{r.you ? 'You' : abbreviate(r.name)}</span>
                <span className="mono">{kg(r.value)}</span>
              </li>
            ))}
          </ol>
          {moved && <p className="sub">Based on today’s {kg(t)} kg</p>}
        </section>
        <div className="ctx">
          <section>
            {swapPct !== null ? (
              <>
                <div className="v"><h2>In {EQUIP_LABEL[data.swapTo].toLowerCase()} you’d be</h2><strong>{pctNumber(swapPct)}<sup>{pctSuffix(swapPct)}</sup></strong></div>
                <p className="sub">Median change {signed(data.swap.medianDelta)} kg across {int(data.swap.lifters)} lifters who competed in both.{moved && ' Based on today’s total.'}</p>
              </>
            ) : (
              <p className="sub">No lifters in this class competed in both {EQUIP_LABEL[inputs.eq]} and {EQUIP_LABEL[data.swapTo]}.</p>
            )}
          </section>
          {first && last && first.year !== last.year && (
            <section>
              <div className="v"><h2>Class mean since {first.year}</h2><strong>{signed(last.mean - first.mean)}<small>kg</small></strong></div>
              <Trend rows={trendRows} />
              <div className="scale"><span>{first.year}: {kg(first.mean)}</span><span>{last.year}: {kg(last.mean)} kg</span></div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

// The weak lift across lifters with the same strong lift: 5 kg bins, typical
// dashed, you solid, the stretch between you and typical in the accent. The
// handle under the chart drags the same what-if as the lift's slider.
function GapChart({ cond, mine, delta, frozen, weakest, strongest, cv, share, todayShare, gap, classLabel, inputs, onDelta }: {
  cond: Data['cond']; mine: number; delta: number; frozen: boolean; weakest: Lift; strongest: Lift; cv: number
  share: number; todayShare: number; gap: number; classLabel: string; inputs: Inputs; onDelta: (v: number) => void
}) {
  // Show the body of the group (1st to 99th percentile), always wide enough
  // for the ±20 kg handle; the long tails would squeeze the bars to slivers.
  const all = cond.targetBins
  const n = all.reduce((s, b) => s + b.count, 0)
  let acc = 0
  let from = all[0].low
  let to = all[all.length - 1].high
  for (const b of all) {
    if (acc / n < 0.01) from = b.low
    acc += b.count
    if (acc / n <= 0.99) to = b.high
  }
  const lo = Math.min(from, mine - 20, cond.targetMedian - 10)
  const hi = Math.max(to + 5, mine + 20, cond.targetMedian + 10)
  const bins = all.filter((b) => b.low >= lo && b.high <= hi)
  const x = (v: number) => ((v - lo) / (hi - lo)) * 100
  const peak = Math.max(...bins.map((b) => b.count))
  const you = frozen ? mine : mine + delta
  const typ = cond.targetMedian
  const a = Math.min(x(you), x(typ))
  const b = Math.max(x(you), x(typ))
  const youRight = x(you) > x(typ)
  const group = [
    cond.allClasses ? 'all weight classes' : `${classLabel} kg`,
    EQUIP_LABEL[inputs.eq].toLowerCase(),
    inputs.sex === 'm' ? 'men' : 'women',
    `${strongest} ${kg(cv - cond.tolUsed)} to ${kg(cv + cond.tolUsed)} kg`,
    `${int(cond.n)} results`,
  ].join(', ')
  const lead = frozen ? null : gap > 0 ? <><Roll text={kg(gap)} /> kg short of typical.</> : gap === 0 ? <>Level with typical.</> : <><Roll text={kg(-gap)} /> kg past typical.</>
  return (
    <figure className="gap">
      <div className="well">
        <div className="plot">
          <div className="bars" role="img" aria-label={`${int(cond.n)} ${weakest} results in 5 kg steps from ${kg(bins[0].low)} to ${kg(bins[bins.length - 1].high)} kg`}>
            {bins.map((bn) => (
              <i key={bn.low} style={{ left: `${x(bn.low)}%`, width: `${x(bn.high) - x(bn.low)}%`, height: `${(bn.count / peak) * 100}%` }} />
            ))}
          </div>
          <div className="bars hot" aria-hidden="true" style={{ clipPath: `inset(0 ${100 - b}% 0 ${a}%)` }}>
            {bins.map((bn) => (
              <i key={bn.low} style={{ left: `${x(bn.low)}%`, width: `${x(bn.high) - x(bn.low)}%`, height: `${(bn.count / peak) * 100}%` }} />
            ))}
          </div>
          <span className="mk typ" style={{ left: `${x(typ)}%` }} />
          <span className="mk" style={{ left: `${x(you)}%` }} />
          <span className="lb" style={youRight ? { left: `calc(${x(you)}% + 6px)` } : { right: `calc(${100 - x(you)}% + 6px)`, textAlign: 'right' }}>
            <em>{delta && !frozen ? 'What if' : 'You'}</em><span className="mono">{kg(you)} kg</span>
          </span>
          <span className="lb" style={youRight ? { right: `calc(${100 - x(typ)}% + 6px)`, textAlign: 'right' } : { left: `calc(${x(typ)}% + 6px)` }}>
            <em>Typical</em><span className="mono">{kg(typ)} kg</span>
          </span>
          {!frozen && (
            <div className="drag" style={{ left: `calc(${x(mine - 20)}% - 11px)`, width: `calc(${x(mine + 20) - x(mine - 20)}% + 22px)` }}>
              <input type="range" min={-20} max={20} step={2.5} value={delta} onChange={(e) => onDelta(Number(e.target.value))}
                aria-label={`What if: ${weakest}`} aria-valuetext={`${kg(mine + delta)} kg, ${signed(delta)}`} />
            </div>
          )}
        </div>
        <div className="axis mono"><span style={{ left: '0%' }}>{kg(lo)}</span><span style={{ left: '100%' }}>{kg(hi)} kg</span></div>
      </div>
      <figcaption>
        {lead ? <b className={`gapline${gap > 0 ? '' : ' even'}`} aria-label={gap > 0 ? `${kg(gap)} kg short of typical.` : gap === 0 ? 'Level with typical.' : `${kg(-gap)} kg past typical.`}>{lead}</b>
          : <b className="gapline">Typical is for a {kg(cv)} kg {strongest}.</b>}
        {frozen || !delta
          ? `You are at the ${pctText(todayShare * 100)} percentile. `
          : `You would be around the ${pctText(share * 100)} percentile; today you are at the ${pctText(todayShare * 100)}. `}
        {cap(weakest)} results from {group}.
        {cond.allClasses && ` Too few ${classLabel} kg results at this ${strongest} to compare fairly, so the group spans every class.`}
      </figcaption>
    </figure>
  )
}

function Trend({ rows }: { rows: { year: number; mean: number }[] }) {
  const lo = Math.min(...rows.map((r) => r.mean))
  const hi = Math.max(...rows.map((r) => r.mean))
  const W = 120, H = 32
  const pts = rows.map((r, k) => [(k / Math.max(1, rows.length - 1)) * W, H - 2 - ((r.mean - lo) / Math.max(1e-9, hi - lo)) * (H - 4)])
  const d = pts.map(([px, py], k) => `${k ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ')
  return (
    <svg className="trend" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Class mean total by year, ${rows[0].year} to ${rows[rows.length - 1].year}`}>
      <path d={d} fill="none" stroke="var(--text)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
