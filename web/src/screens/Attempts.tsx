import { attempts } from '../api/endpoints'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { int, kg, LIFT_LABEL, LIFT_WIRE, LIFTS, type Lift } from '../lib/format'
import { EQUIP_LABEL, classGroup, className, ipfClassIndex, toQuery, total, type Inputs } from '../lib/inputs'
import { useState } from 'react'
import { useSubmit } from '../lib/useSubmit'
import { Roll, i as stagger } from '../lib/motion'

const JUMPS = [2.5, 5, 7.5, 10, 12.5]
const THRESHOLD = 0.6
const MIN_COUNT = 30 // below this a bucket's rate is shown but never picked

const value = (i: Inputs, l: Lift) => (l === 'squat' ? i.s : l === 'bench' ? i.b : i.d)

async function load(i: Inputs) {
  const cg = classGroup(i)
  const [squat, bench, deadlift] = await Promise.all(LIFTS.map((l) => attempts(cg, LIFT_WIRE[l])))
  return { squat, bench, deadlift }
}

export function Attempts({ inputs }: { inputs: Inputs }) {
  const key = toQuery(inputs)
  const res = useSubmit(key, () => load(inputs))
  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main">
        {res.state === 'loading' && <Loading shape="attempts" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && <Body inputs={inputs} data={res.data} />}
      </main>
    </>
  )
}

type Option = { j: number; count: number; rate: number | null }

function Body({ inputs, data }: { inputs: Inputs; data: Awaited<ReturnType<typeof load>> }) {
  const n = data.squat.n + data.bench.n + data.deadlift.n
  const cls = className(inputs.sex, ipfClassIndex(inputs.sex, inputs.bw))
  // The jump the user clicked, per lift. Starts on the pick.
  const [chosen, setChosen] = useState<Partial<Record<Lift, number>>>({})

  const lifts = LIFTS.map((l) => {
    const r = data[l]
    // Select the five buckets by their lower edge; a missing one renders
    // empty rather than shifting the others (spec, Attempts).
    const opts: Option[] = JUMPS.map((j) => {
      const b = r.jumpBins.find((x) => Math.abs(x.low - j) < 1e-3)
      return { j, count: b?.count ?? 0, rate: b && b.count > 0 ? b.successes / b.count : null }
    })
    const pick = [...opts].reverse().find((c) => c.rate !== null && c.count >= MIN_COUNT && c.rate >= THRESHOLD)
    const j = chosen[l] ?? pick?.j
    const call = opts.find((c) => c.j === j)
    return { l, r, opts, pick, call, second: value(inputs, l) }
  })
  const allCalled = lifts.every((x) => x.call)
  const thirds = lifts.map((x) => (x.call ? x.second + x.call.j : x.second))
  const totalThirds = thirds.reduce((s, v) => s + v, 0)

  return (
    <div className="att">
      <section className="att-say">
        <p className="eyebrow">Third attempts, {cls} kg class</p>
        <h1 className="headline">
          {allCalled
            ? <>Call {thirds.slice(0, 2).map(kg).join(', ')} and {kg(thirds[2])}{'\u00a0'}kg</>
            : 'What should you call for your thirds?'}
        </h1>
        <p className="lede">
          Your lifts are read as second attempts. For each one, the call is the biggest jump that at least 60% of {cls} kg lifters made.
          {allCalled && <> Land all three and you total <b>{kg(totalThirds)} kg</b>, {kg(totalThirds - total(inputs))} kg more than now.</>}
        </p>
      </section>

      <div className="att-grid">
        {lifts.map(({ l, r, opts, pick, call, second }, k) => (
          <section key={l} className="vcard rim att-lift rise" style={stagger(k)}>
            <div className="att-h">
              <h2>{LIFT_LABEL[l]}</h2>
              <span className="sub">Second <span className="mono">{kg(second)} kg</span></span>
            </div>
            <div className="att-call">
              {call ? (
                <>
                  <div className="att-big"><Roll text={kg(second + call.j)} /><small>kg</small></div>
                  <p className="sub">
                    +{call.j.toFixed(1)} kg, made by {call.rate === null ? 'no one yet' : `${Math.round(call.rate * 100)}% of ${int(call.count)}`}
                    {pick?.j === call.j ? <em className="tag">The pick</em> : <em className="tag own">Your choice</em>}
                  </p>
                </>
              ) : (
                <p className="sub att-none">No jump here was made by 60% of the lifters who chose it. Pick one below to call it anyway.</p>
              )}
            </div>

            <div className="att-opts" role="radiogroup" aria-label={`${LIFT_LABEL[l]} third attempt`}>
              <div className="att-axis" aria-hidden="true"><span>Jump</span><span>Made by</span></div>
              {opts.map((c) => {
                const on = call?.j === c.j
                return (
                  <button type="button" role="radio" aria-checked={on} key={c.j}
                    className={`att-opt${on ? ' on' : ''}${pick?.j === c.j ? ' best' : ''}${c.rate === null ? ' empty' : ''}`}
                    title={`${int(c.count)} lifters jumped this much`}
                    onClick={() => setChosen({ ...chosen, [l]: c.j })}>
                    <span className="j mono">+{c.j.toFixed(1)}</span>
                    <span className="w mono">{kg(second + c.j)}</span>
                    <span className="bar"><i style={{ width: `${(c.rate ?? 0) * 100}%` }} /><b style={{ left: `${THRESHOLD * 100}%` }} /></span>
                    <span className="p mono">{c.rate === null ? '—' : `${Math.round(c.rate * 100)}%`}</span>
                    <span className="n">{int(c.count)} tried</span>
                  </button>
                )
              })}
            </div>
            <p className="sub att-foot">{int(r.n)} third attempts recorded. The line marks 60%.</p>
          </section>
        ))}
      </div>

      <p className="sub att-note">
        Based on {int(n)} third attempts in the {cls} kg class ({inputs.sex === 'm' ? 'men' : 'women'}, {EQUIP_LABEL[inputs.eq].toLowerCase()},
        full power) with both the second and third recorded. These are the rates for the jumps lifters chose. A bigger jump tends to be
        chosen on a better day, so a rate is not the odds for a jump you pick.
      </p>
    </div>
  )
}
