import { headline, loadBuild, type Measure } from '../lib/build'
import { int, LIFTS, type Lift } from '../lib/format'
import type { Inputs } from '../lib/inputs'
import { useSubmit } from '../lib/useSubmit'

// Five measures on one shared scale: the class runs left to right, the band is
// its middle half, the dot is you. A dot outside the band is what makes this
// lifter different, and the biggest one is the headline.
function show(m: Measure): string {
  if (m.id === 'even') return `${m.value.toFixed(0)} pts apart`
  if (m.id === 'dots') return `${m.value.toFixed(0)} DOTS`
  return `${(m.value * 100).toFixed(1)}%`
}
function against(m: Measure): string {
  const n = Math.round(m.above)
  const word = m.id === 'even' ? ['More even', 'Less even'] : m.id === 'dots' ? ['Stronger', 'Lighter total'] : ['More', 'Less']
  const k = m.above >= 50 ? n : 100 - n
  return k >= 100 ? `${word[m.above >= 50 ? 0 : 1]} than 99+ in 100` : `${word[m.above >= 50 ? 0 : 1]} than ${k} in 100`
}

export function BuildCard({ inputs, id, means, classLabel, moved }: {
  inputs: Inputs; id: string; means: Record<Lift, number>; classLabel: string; moved: boolean
}) {
  const res = useSubmit(id, () => loadBuild(inputs))
  if (res.state === 'error' || (res.state === 'ok' && (!res.data || res.data.lifters < 20))) return null // an extra, never a blocker
  const sum = means.squat + means.bench + means.deadlift
  const ok = res.state === 'ok' ? res.data : null
  const say = ok && headline(ok)
  return (
    <section className="vcard rim build" aria-busy={!ok}>
      <div className="build-say">
        <h2>How your total is built</h2>
        {ok && say ? (
          <>
            <p className="build-line">{say.text}</p>
            <p className="sub">
              Against {int(ok.lifters)} lifters in the {classLabel} kg class, each at their best total.
              {ok.lifters < 200 && ' That’s a small group, so read it loosely.'}
              {moved && ' Based on today’s lifts.'}
            </p>
          </>
        ) : (
          <><span className="skel" style={{ width: '90%', height: 28, marginTop: 14 }} /><span className="skel" style={{ width: '60%', height: 28, marginTop: 8 }} /></>
        )}
      </div>
      <div className="build-rows">
        <div className="build-key" aria-hidden="true"><span>Less</span><span>Middle half of the class</span><span>More</span></div>
        <ul>
          {(ok?.measures ?? Array.from({ length: 5 }, () => null)).map((m, k) => m ? (
            <li key={m.id} className={m.id === say?.id ? 'top' : undefined}>
              <span className="n">{m.label}</span>
              <span className="v mono">{show(m)}</span>
              <span className="rail" aria-hidden="true"><i /><b style={{ left: `${m.above}%` }} /></span>
              <span className="r">
                {against(m)}
                {(LIFTS as readonly string[]).includes(m.id) && sum > 0 && <small>Average {((means[m.id as Lift] / sum) * 100).toFixed(1)}%</small>}
              </span>
            </li>
          ) : <li key={k}><span className="skel" style={{ height: 14, gridColumn: '1 / -1' }} /></li>)}
        </ul>
      </div>
    </section>
  )
}
