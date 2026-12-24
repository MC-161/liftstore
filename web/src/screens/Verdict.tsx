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
import { BuildCard } from '../components/BuildCard'
import { DistributionChart } from '../components/DistributionChart'
import { BodyMap, shade } from '../components/Figure'
import { type Lit } from '../lib/lifts'
import { CountUp, Roll } from '../lib/motion'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { abbreviate, int, kg, LIFT_LABEL, LIFT_WIRE, LIFTS, pctNumber, pctSuffix, pctText, signed, tier, type Lift } from '../lib/format'
import { EQUIP_LABEL, classGroup, className, equipWire, group, ipfClassIndex, toQuery, total, type Equip, type Inputs } from '../lib/inputs'
import { BEHIND } from '../lib/verdict'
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
  const k = Math.floor((100 * below) / n) // floored like every percentile, so the two agree
  if (k < 1) return `fewer than 1 in 100 of them ${verb} less`
  return `${k} in 100 of them ${verb} less`
}

// The verdict word, from the share of comparable lifters below you.
const VERDICTS = ['holding you back', 'a little behind', 'level', 'ahead'] as const
const PAST: Record<Lift, string> = { squat: 'squatted', bench: 'benched', deadlift: 'deadlifted' }
const verdictWord = (share: number) => (share < 0.25 ? VERDICTS[0] : share < BEHIND ? VERDICTS[1] : share > 0.55 ? VERDICTS[3] : VERDICTS[2])
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const PLURAL: Record<Lift, string> = { squat: 'Squats', bench: 'Bench presses', deadlift: 'Deadlifts' }
const step = (v: number) => Math.max(-20, Math.min(20, Math.round(v / 2.5) * 2.5))

// "99.9th" is not "better than 99 in 100", and nobody is better than 100 in 100.
function beats(p: number): string {
  if (p >= 100) return 'Higher than every result here'
  if (p >= 99) return `Better than ${int(Math.floor(p * 10))} in 1,000`
  return p < 1 ? 'Better than under 1 in 100' : `Better than ${Math.floor(p)} in 100`
}

function VerdictBody({ inputs, data }: { inputs: Inputs; data: Data }) {
  const [delta, setDelta] = useState<Delta>(ZERO)
  // Hovering a lift row, legend item or muscle spotlights that lift everywhere.
  const [focus, setFocus] = useState<Lift | null>(null)
  // Clicking or tapping one keeps it there until it's clicked again.
  const [picked, setPicked] = useState<Lift | null>(null)
  const pick = (l: Lift) => setPicked((p) => (p === l ? null : l))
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
  const classN = data.dt.summary?.n ?? 0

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
  const behind = cond.n > 0 && !groupMoved && share < BEHIND
  const clear = cond.n > 0 && !moved && !behind // the lowest lift holds up: say so
  // Nobody to compare with. Either the lift is past anything in the class
  // (a typo, or an honest first), or the pairing just isn't recorded.
  const strongBins = { squat: data.ds, bench: data.db, deadlift: data.dd }[strongest].bins
  const heaviest = strongBins.length ? strongBins[strongBins.length - 1].low : 0
  const beyond = cond.n === 0 && heaviest > 0 && cv > heaviest
  const gap = cond.targetMedian - now

  // The weak lift carries the accent while it is behind.
  const order = [...LIFTS].sort((a, b) => live[a] - live[b])
  const weak = behind ? weakest : null
  const low = order[0]
  const top = order[2]
  // What the figure is showing: the lift pointed at, else the one picked, else
  // the one the verdict is about.
  const active = focus ?? picked
  const shown = active ?? weak ?? low

  // The next target: 90th, or 99th once past it.
  const target = data.pt.percentile >= 90 ? { p: 99, r: data.at99 } : { p: 90, r: data.at90 }
  const localTarget = cdf.total.valueAt(target.p)
  const disagree = Math.abs(localTarget - target.r.value) > cdf.total.binWidth

  // The class's marks in kilograms: the engine's own at 90 and 99, the local
  // curve's (to the plate) below that.
  const near = (p: number) => Math.round(cdf.total.valueAt(p) / 2.5) * 2.5
  const ladder = cdf.total.empty ? [] : [
    { p: 50, v: near(50) }, { p: 75, v: near(75) },
    { p: 90, v: data.at90.n > 0 ? data.at90.value : near(90) }, { p: 99, v: data.at99.n > 0 ? data.at99.value : near(99) },
  ]
  const ahead = ladder.find((m) => m.v >= projected)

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

  const trendRows = data.trend.rows.filter((r) => r.n >= 10) // a year of three lifters isn't a mean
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
    <div className={`vstudio${active ? ` focus-${active}` : ''}`}>
      <section className="vhero">
        <div className="say">
          <p className="eyebrow">{eyebrow}</p>
          {cond.n === 0 ? (
            <h1 className="headline">
              {beyond ? <>No one here has {PAST[strongest]} {kg(cv)}{'\u00a0'}kg</> : <>No one to compare your {weakest} with</>}
            </h1>
          ) : clear ? (
            <h1 className="headline">No weak link</h1>
          ) : (
            <h1 className="headline" aria-label={`${lead} ${word}`}>
              <span aria-hidden="true">{lead} </span>
              <span className="vx" aria-hidden="true">
                {VERDICTS.map((w) => <span key={w} className={w === word ? 'on' : undefined}>{w}</span>)}
              </span>
            </h1>
          )}
          {cond.n === 0 && (
            <p className="lede">
              {beyond
                ? <>The heaviest {strongest} in this group is about <b>{kg(heaviest)}{'\u00a0'}kg</b>. If yours is right, you’re the first. If not, check the number, your class or your equipment.</>
                : <>No recorded lifter pairs a {strongest} near <b>{kg(cv)}{'\u00a0'}kg</b> with a {weakest}. Your percentiles in the class still hold.</>}
            </p>
          )}
          {clear && (
            <p className="lede">
              Your {weakest} is your lowest lift, and it still holds up. {cond.allClasses ? 'Lifters' : 'Lifters your size'} who {strongest} about{' '}
              <b>{kg(cv)}{'\u00a0'}kg</b> usually {weakest} around <b>{kg(cond.targetMedian)}{'\u00a0'}kg</b>. You {weakest} <b>{kg(mine)}{'\u00a0'}kg</b>.
            </p>
          )}
          {cond.n > 0 && !clear && (
            <p className="lede">
              {moved ? 'Today, lifters' : cond.allClasses ? 'Lifters' : 'Lifters your size'} who {strongest} about <b>{kg(cv)}{'\u00a0'}kg</b> usually {weakest} around{' '}
              <b>{kg(cond.targetMedian)}{'\u00a0'}kg</b>. You {weakest} <b>{kg(mine)}{'\u00a0'}kg</b>, and {frequency(cond.below, cond.n, weakest)}.
            </p>
          )}
          {classN > 0 && classN < 200 && (
            <p className="sub thin-note">Only {int(classN)} results in this class, so percentiles move in big steps.</p>
          )}
          <div className="pay">
            {moved ? (
              <p>
                That makes <b>{kg(projected)} kg</b> and {Math.floor(heroPct) === Math.floor(data.pt.percentile) ? 'keeps you at the' : `moves you from the ${pctText(data.pt.percentile)} to the`}{' '}
                <b>{pctText(heroPct)}</b> percentile. {cap(low)} is {low === weakest ? 'still' : 'now'} your lowest lift, at the {pctText(live[low])}.
              </p>
            ) : cond.n === 0 ? (
              <p>Your total is {kg(t)}{'\u00a0'}kg, the <b>{pctText(data.pt.percentile)}</b> percentile in the class.</p>
            ) : todayGap > 0 && behind ? (
              <p>
                {cap(weakest)} {kg(cond.targetMedian)} kg and your total moves from the <b>{pctText(data.pt.percentile)}</b> to about the{' '}
                <b>{pctText(newPct)}</b> percentile in your class.
              </p>
            ) : target.r.n > 0 && target.r.value > t ? (
              <p>
                What’s next is the total. The {target.p}th percentile starts at <b>{kg(target.r.value)}{'\u00a0'}kg</b>, {kg(target.r.value - t)}{'\u00a0'}kg more than you have now.
              </p>
            ) : (
              <p>{data.pt.percentile >= 100 ? 'No total in this class is higher than yours.' : 'Your total is in the top 1% of the class.'}</p>
            )}
            <div className="pay-acts">
              {cond.n === 0 && !moved && <button className="btn ink" type="button" onClick={() => navigate(`/?${toQuery(inputs)}`)}>Check my numbers</button>}
              {clear && <button className="btn" type="button" onClick={() => navigate(`/lb?${toQuery(inputs)}`)}>{data.pt.percentile >= 100 ? 'See the board' : 'See who’s ahead'}</button>}
              {(tried || (behind && tryTo > 0)) && (
                <button className="btn" type="button" onClick={() => put(weakest, tried ? 0 : tryTo)}>
                  {tried ? 'Undo' : `Try ${kg(mine + tryTo)} kg`}
                </button>
              )}
              <button className="btn phone-only" type="button" onClick={() => navigate(`/share?${toQuery(inputs)}`)}>Share</button>
            </div>
          </div>
        </div>

        <figure className="stage">
          <BodyMap percentiles={live} weak={weak} named={shown} focus={active} onHover={setFocus} onPick={pick} />
          <div className="picker" role="group" aria-label="Show a lift on the body">
            {LIFTS.map((l) => (
              <button key={l} type="button" className={l === shown ? 'on' : undefined} aria-pressed={l === shown} onClick={() => pick(l)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setFocus(l)} onPointerLeave={() => setFocus(null)}>
                <i style={{ background: shade(live[l], l === weak) }} />{LIFT_LABEL[l]} <b>{pctText(live[l])}</b>
              </button>
            ))}
          </div>
          <div className="reading">
            <Reading lift={shown} live={live} order={order} kgNow={value(inputs, shown) + delta[shown]} cdf={cdf[shown]} topLift={top} />
          </div>
          <figcaption className="liq">Stronger shading means a higher percentile{weak ? ', and red is your weak lift' : ''}. Muscles follow their lift; they aren’t measured one by one.</figcaption>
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
              <div key={l} className={`lift h-${l}${l === weak ? ' weak' : ''}`} role="group"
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

      <div className={`vrow${cond.n === 0 ? ' solo' : ''}`}>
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
            {moved ? `Today ${kg(t)} kg, ${pctText(data.pt.percentile)}. Now ` : `${beats(heroPct)}. `}
            {kg(Math.abs(projected - mean))}{'\u00a0'}kg {projected >= mean ? 'above' : 'below'} the class average.
          </p>
          <div className="next">
            <ol className="ladder">
              {ladder.map((m) => (
                <li key={m.p} className={projected > m.v ? 'past' : m === ahead ? 'next-up' : undefined}>
                  <span>{m.p}th</span><b className="mono">{kg(m.v)}</b>
                </li>
              ))}
            </ol>
            <p className="sub">
              {ahead ? <><b>{kg(ahead.v - projected)} kg</b> to the {ahead.p}th. </> : 'You’re past every mark. '}
              Kilograms where each percentile starts.
              {disagree && ` Local estimate ${kg(localTarget)} kg differs by more than a bin.`}
            </p>
          </div>
          {classMismatch && (
            <p className="sub" style={{ color: 'var(--danger)' }}>Server placed you in {data.pt.weightClass} kg; the client computed {clientClass} kg.</p>
          )}
        </section>
      </div>

      {cond.n > 0 && (
        <BuildCard id={`build|${toQuery(inputs)}`} inputs={inputs} moved={moved} classLabel={data.pt.weightClass}
          means={{ squat: data.ds.summary?.mean ?? 0, bench: data.db.summary?.mean ?? 0, deadlift: data.dd.summary?.mean ?? 0 }} />
      )}

      <div className="vlower">
        <section className="cls">
          <div className="ph"><h2>Totals in the {data.pt.weightClass} kg class</h2><span className="sub">{int(data.dt.summary?.n ?? 0)} results</span></div>
          <div className="well">
            <DistributionChart cdf={cdf.total} marker={projected} mean={mean} height={150} />
          </div>
          <p className="sub">The shaded part is everyone your total beats. Hover or tap the curve to read any total.</p>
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
            {swapPct !== null && data.swap.lifters >= 30 ? (
              <>
                <div className="v"><h2>In {EQUIP_LABEL[data.swapTo].toLowerCase()} you’d be</h2><strong>{pctNumber(swapPct)}<sup>{pctSuffix(swapPct)}</sup></strong></div>
                <p className="sub">Median change {signed(data.swap.medianDelta)} kg across {int(data.swap.lifters)} lifters who competed in both.{moved && ' Based on today’s total.'}</p>
              </>
            ) : (
              <><h2>In {EQUIP_LABEL[data.swapTo].toLowerCase()}</h2><p className="sub">{data.swap.lifters === 0 ? 'No one' : `Only ${int(data.swap.lifters)} lifter${data.swap.lifters === 1 ? '' : 's'}`} in this class competed in both, too few to say what you’d total.</p></>
            )}
          </section>
          {first && last && first.year !== last.year && (
            <section>
              <div className="v"><h2>Class average since {first.year}</h2><strong>{signed(last.mean - first.mean)}<small>kg</small></strong></div>
              <Trend rows={trendRows} />
              <div className="scale"><span>{first.year}: {kg(first.mean)}</span><span>{last.year}: {kg(last.mean)} kg</span></div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

// What the figure says about one lift: where it stands against the other two,
// and the kilograms that would bring it level with the best of them.
function Reading({ lift, live, order, kgNow, cdf, topLift }: { lift: Lift; live: Lit; order: Lift[]; kgNow: number; cdf: Cdf; topLift: Lift }) {
  const points = (a: Lift, b: Lift) => Math.floor(live[a]) - Math.floor(live[b])
  if (points(topLift, order[0]) === 0) return <p>All three lifts sit at about the same percentile.</p>
  if (lift === topLift) {
    const [a, b] = order
    const [ga, gb] = [points(lift, a), points(lift, b)]
    return (
      <p>
        <b>Your highest lift.</b> Your {a} sits {ga} percentile {ga === 1 ? 'point' : 'points'} below it
        {gb === 0 ? ` and your ${b} is level.` : ` and your ${b} ${gb}.`}
      </p>
    )
  }
  const behind = points(topLift, lift)
  if (behind === 0) return <p>Level with your {topLift}, your highest lift.</p>
  // Past the last few results the curve has nothing to aim at.
  const goal = cdf.empty || live[topLift] >= 99.5 ? 0 : Math.ceil(cdf.valueAt(live[topLift]) / 2.5) * 2.5
  return (
    <p>
      <b>{lift === order[0] ? 'Your lowest lift' : 'Your middle lift'},</b> {behind} percentile {behind === 1 ? 'point' : 'points'} below your {topLift}.
      {goal > kgNow && <> To rank level with it you’d {lift} <b>{kg(goal)}{'\u00a0'}kg</b>, {kg(goal - kgNow)}{'\u00a0'}kg more.</>}
    </p>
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
    <figure className={`gap${gap > 0 || frozen ? '' : ' past'}`}>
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
        {cond.n < 30 && ' That’s a small group, so read it loosely.'}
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
