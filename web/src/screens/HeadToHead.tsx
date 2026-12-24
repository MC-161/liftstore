import { useMemo } from 'react'
import { ApiError } from '../api/client'
import { Cdf } from '../api/cdf'
import { distribution, leaderboard, lifterByName, percentile } from '../api/endpoints'
import { DistributionChart } from '../components/DistributionChart'
import { BodyFill, type Tone } from '../components/Figure'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { abbreviate, int, kg, LIFT_LABEL, LIFTS, pctText, type Lift } from '../lib/format'
import { classGroup, className, group, ipfClassIndex, toQuery, total, type Inputs } from '../lib/inputs'
import { type Lit } from '../lib/lifts'
import { CountUp, i as stagger } from '../lib/motion'
import { dots } from '../lib/dots'
import { useSubmit } from '../lib/useSubmit'
import { navigate, onLinkClick } from '../router'

const WIRE = { squat: 'LIFT_KIND_SQUAT', bench: 'LIFT_KIND_BENCH', deadlift: 'LIFT_KIND_DEADLIFT', total: 'LIFT_KIND_TOTAL' } as const
const yours = (i: Inputs) => ({ squat: i.s, bench: i.b, deadlift: i.d, total: total(i) })

// No name search yet (by request): opponents are picked from lifters the
// engine already put in front of you -- the top of your class, and the
// results just above your total.
async function loadPicker(i: Inputs) {
  const [board, pt] = await Promise.all([
    leaderboard(classGroup(i), { preset: 'RANK_PRESET_TOP_TOTAL' }, undefined, 6),
    percentile(group(i), i.bw, 'LIFT_KIND_TOTAL', total(i)),
  ])
  const above = pt.neighbours.filter((n) => n.value >= total(i)).slice(0, 3)
  return { board, above }
}

type Scope = 'class' | 'any'

async function loadVs(i: Inputs, vs: string, scope: Scope) {
  const g = group(i)
  // Default: their best IN YOUR CLASS -- John Haack's best overall is a
  // 105 kg total, and against an 83 kg cohort that reads 100th everywhere,
  // which compares nothing. If they never lifted in your class, fall back.
  let fellBack = false
  const them = scope === 'any'
    ? await lifterByName(g, vs)
    : await lifterByName(g, vs, ipfClassIndex(i.sex, i.bw)).catch((e) => {
        if (e instanceof ApiError && e.status === 404) { fellBack = true; return lifterByName(g, vs) }
        throw e
      })
  const their = { squat: them.squat, bench: them.bench, deadlift: them.deadlift, total: them.total }
  // Both lifters measured against YOUR cohort: same class, same bodyweight input.
  const pctOf = (v: number, l: keyof typeof WIRE) =>
    v > 0 ? percentile(g, i.bw, WIRE[l], v).then((r) => r.percentile) : Promise.resolve(NaN)
  const mine = yours(i)
  const [ys, yb, yd, yt, ts, tb, td, tt, dist] = await Promise.all([
    pctOf(mine.squat, 'squat'), pctOf(mine.bench, 'bench'), pctOf(mine.deadlift, 'deadlift'), pctOf(mine.total, 'total'),
    pctOf(their.squat, 'squat'), pctOf(their.bench, 'bench'), pctOf(their.deadlift, 'deadlift'), pctOf(their.total, 'total'),
    distribution(classGroup(i), 'LIFT_KIND_TOTAL'),
  ])
  return {
    them, their, fellBack,
    youPct: { squat: ys, bench: yb, deadlift: yd, total: yt },
    themPct: { squat: ts, bench: tb, deadlift: td, total: tt },
    dist,
  }
}

export function HeadToHead({ inputs, params }: { inputs: Inputs; params: URLSearchParams }) {
  const vs = params.get('vs')
  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main">
        {vs ? <Versus key={`${vs}|${params.get('scope')}`} inputs={inputs} vs={vs} scope={params.get('scope') === 'any' ? 'any' : 'class'} />
          : <Picker inputs={inputs} />}
      </main>
    </>
  )
}

const choose = (i: Inputs, name: string | null) =>
  navigate(`/h2h?${toQuery(i, name ? { vs: name } : {})}`)

function Picker({ inputs }: { inputs: Inputs }) {
  const res = useSubmit(`pick|${toQuery(inputs)}`, () => loadPicker(inputs))
  const cls = className(inputs.sex, ipfClassIndex(inputs.sex, inputs.bw))
  const mine = yours(inputs)
  const ahead = (v: number) => {
    const d = v - mine.total
    return d > 0 ? `${kg(d)} kg ahead` : d === 0 ? 'Level with you' : `${kg(-d)} kg behind`
  }
  const rival = res.state === 'ok' ? res.data.above[0] : undefined
  return (
    <div className="pick">
      <section className="pick-say">
        <p className="eyebrow">Head to head, {cls} kg class</p>
        <h1 className="headline">Who do you want to measure against?</h1>
        <p className="lede">Pick a lifter. You’re both read against the same {cls} kg results, lift by lift, so you see exactly where the gap is.</p>
        <div className="pick-you">
          <div className="ph"><h2>You</h2><a className="btn sm" href={`/?${toQuery(inputs)}`} onClick={onLinkClick}>Edit</a></div>
          <div className="pick-total"><span>{kg(mine.total)}</span><small>kg total</small></div>
          <dl className="pick-lifts">
            {LIFTS.map((l) => <div key={l}><dt>{LIFT_LABEL[l]}</dt><dd className="mono">{kg(mine[l])}</dd></div>)}
            <div><dt>Bodyweight</dt><dd className="mono">{kg(inputs.bw)}</dd></div>
          </dl>
        </div>
      </section>

      <section className="pick-list">
        {res.state === 'loading' && <Loading shape="versus" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && (
          <>
            {rival && (
              <button type="button" className="vcard rim rival rise" onClick={() => choose(inputs, rival.name)}>
                <span className="rival-k">Closest rival</span>
                <span className="rival-n">{rival.name}</span>
                <span className="rival-m">
                  <span className="mono">{kg(rival.value)} kg</span>
                  <span>{rival.value === mine.total ? 'Same total as you' : `${kg(rival.value - mine.total)} kg above you`}</span>
                </span>
                <span className="rival-go">Compare<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg></span>
              </button>
            )}

            <div className="ph pick-h"><h2>Top of the {cls} kg class</h2><span className="sub">Best totals, all federations</span></div>
            <ol className="pick-rows">
              {res.data.board.rows.map((r, k) => (
                <li key={r.name} className="rise" style={stagger(k)}>
                  <button type="button" onClick={() => choose(inputs, r.name)}>
                    <span className="rk mono">{r.rank || k + 1}</span>
                    <span className="who"><b title={r.name}>{r.name}</b><span>{r.federation}, {r.date.slice(0, 4)}, {kg(r.bodyweight)} kg bodyweight</span></span>
                    <span className="sbd mono">{kg(r.squat)}<i>/</i>{kg(r.bench)}<i>/</i>{kg(r.deadlift)}</span>
                    <span className="tot"><b className="mono">{kg(r.total)}</b><span>{ahead(r.total)}</span></span>
                    <svg className="go" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
                  </button>
                </li>
              ))}
            </ol>

            {res.data.above.length > 1 && (
              <>
                <div className="ph pick-h"><h2>Just above your total</h2><span className="sub">The next lifters to catch</span></div>
                <ol className="pick-rows">
                  {res.data.above.slice(1).map((n, k) => (
                    <li key={n.name} className="rise" style={stagger(k + 6)}>
                      <button type="button" onClick={() => choose(inputs, n.name)}>
                        <span className="who"><b title={n.name}>{n.name}</b></span>
                        <span className="tot"><b className="mono">{kg(n.value)}</b><span>{ahead(n.value)}</span></span>
                        <svg className="go" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <p className="sub pick-foot">Or open <a href={`/lb?${toQuery(inputs)}`} onClick={onLinkClick}>Leaderboards</a> and pick anyone from a row.</p>
          </>
        )}
      </section>
    </div>
  )
}

function Versus({ inputs, vs, scope }: { inputs: Inputs; vs: string; scope: Scope }) {
  const res = useSubmit(`vs|${toQuery(inputs)}|${vs}|${scope}`, () => loadVs(inputs, vs, scope))
  if (res.state === 'loading') return <Loading shape="versus" />
  if (res.state === 'error') {
    return (
      <>
        <ErrorState error={res.error} />
        <div style={{ textAlign: 'center' }}><button className="btn" onClick={() => choose(inputs, null)}>Pick someone else</button></div>
      </>
    )
  }
  return <VersusBody inputs={inputs} data={res.data} scope={scope} vs={vs} />
}

function VersusBody({ inputs, data, scope, vs }: { inputs: Inputs; data: Awaited<ReturnType<typeof loadVs>>; scope: Scope; vs: string }) {
  const { them, their, youPct, themPct } = data
  const mine = yours(inputs)
  const short = abbreviate(them.name)
  const cdf = useMemo(() => new Cdf(data.dist.bins), [data])
  const cls = className(inputs.sex, ipfClassIndex(inputs.sex, inputs.bw))
  const myDots = dots(inputs.sex, inputs.bw, mine.total)

  // The sentence: the single lift with the biggest percentile gap, in
  // whichever direction the totals point.
  const ahead = mine.total >= their.total
  const gaps = LIFTS.filter((l) => !Number.isNaN(themPct[l]))
    .map((l) => ({ l, d: ahead ? youPct[l] - themPct[l] : themPct[l] - youPct[l] }))
    .sort((a, b) => b.d - a.d)
  const key = gaps[0]?.l as Lift | undefined
  const youLit: Lit = { squat: youPct.squat, bench: youPct.bench, deadlift: youPct.deadlift }
  const themLit: Lit = {
    squat: Number.isNaN(themPct.squat) ? 0 : themPct.squat,
    bench: Number.isNaN(themPct.bench) ? 0 : themPct.bench,
    deadlift: Number.isNaN(themPct.deadlift) ? 0 : themPct.deadlift,
  }
  // Both bodies in the same quiet tone; the deciding lift carries the accent.
  const tones = (l: Lift): Tone => (l === key ? 'acc' : 'tone-3')
  const toneMap = { squat: tones('squat'), bench: tones('bench'), deadlift: tones('deadlift') }
  const mean = data.dist.summary?.mean ?? 0
  const sd = data.dist.summary?.sd ?? 0
  const diffTotal = mine.total - their.total
  const liftMax = Math.max(...LIFTS.map((l) => Math.max(mine[l], their[l])))

  const rows: [Lift | 'total', number, number][] = [
    ['squat', mine.squat, their.squat], ['bench', mine.bench, their.bench],
    ['deadlift', mine.deadlift, their.deadlift], ['total', mine.total, their.total],
  ]

  return (
    <div className="duel">
      <section className="duel-head">
        <div className="duel-say">
          <p className="eyebrow">Head to head, {cls} kg class</p>
          <h1 className="headline">
            {ahead
              ? <>You out-total {short} by <span className="hl">{kg(diffTotal)} kg</span></>
              : <>You’re at <span className="hl">{Math.round((mine.total / their.total) * 100)}%</span> of {short}’s total</>}
          </h1>
          <p className="lede">
            {key ? (
              <>The biggest gap is the {key}: your <b>{pctText(youPct[key])}</b> percentile against their <b>{pctText(themPct[key])}</b>. </>
            ) : <>No lift-by-lift numbers are recorded for {short}’s best total. </>}
            Both of you are read against the same {int(data.dist.summary?.n ?? 0)} results in the {cls} kg class.
            {data.fellBack && ` ${short} has no results at ${cls} kg, so this is their best anywhere.`}
            {!data.fellBack && them.weightClass !== cls && ` This total came in the ${them.weightClass} kg class.`}
          </p>
        </div>
        <div className="duel-acts">
          <div className="seg" role="group" aria-label="Which of their totals">
            <button type="button" aria-pressed={scope === 'class'} onClick={() => navigate(`/h2h?${toQuery(inputs, { vs })}`, true)}>Best at {cls} kg</button>
            <button type="button" aria-pressed={scope === 'any'} onClick={() => navigate(`/h2h?${toQuery(inputs, { vs, scope: 'any' })}`, true)}>Best anywhere</button>
          </div>
          <button type="button" className="btn" onClick={() => choose(inputs, null)}>Change opponent</button>
        </div>
      </section>

      <section className="duel-main">
        <figure className="duel-side">
          <figcaption><b>You</b><span>{kg(inputs.bw)} kg bodyweight</span></figcaption>
          <BodyFill percentiles={youLit} tones={toneMap} />
          <div className="duel-total"><span><CountUp value={mine.total} format={kg} /></span><small>kg</small></div>
          <p className="sub">{pctText(youPct.total)} percentile, DOTS {myDots.toFixed(1)}</p>
        </figure>

        <div className="duel-rows">
          <div className="duel-intro">
            <h2>Lift by lift</h2>
            <p className="sub">Bars are kilograms, drawn to the same scale. The striped part is the gap between you.</p>
          </div>
          {rows.map(([l, a, b], k) => {
            // One kg scale for the three lifts so rows compare with each other;
            // the total gets its own, since it is roughly three times longer.
            const scale = l === 'total' ? Math.max(a, b) : liftMax
            const w = (v: number) => `${(v / scale) * 100}%`
            const pa = l === 'total' ? youPct.total : youPct[l]
            const pb = l === 'total' ? themPct.total : themPct[l]
            const has = b > 0 && !Number.isNaN(pb)
            const diff = a - b
            const verdict = !has ? 'No result recorded' : diff === 0 ? 'Level' : diff > 0 ? `You lead by ${kg(diff)} kg` : `${kg(-diff)} kg behind`
            return (
              <div key={l} className={`duel-row rise${l === key ? ' key' : ''}${l === 'total' ? ' tot' : ''}`} style={stagger(k)}>
                <div className="duel-top">
                  <span className="n">{l === 'total' ? 'Total' : LIFT_LABEL[l]}{l === key && <em>Biggest gap</em>}</span>
                  <span className={`d${has && diff < 0 ? ' neg' : ''}`}>{verdict}</span>
                </div>
                <div className="duel-bar">
                  <span className="who">You</span>
                  <span className="bar">
                    <i className="you" style={{ width: w(a) }} />
                    {has && diff < 0 && <b className="gap" style={{ left: w(a), width: w(-diff) }} />}
                  </span>
                  <span className="val mono">{kg(a)} kg<small>{pctText(pa)}</small></span>
                </div>
                <div className="duel-bar">
                  <span className="who" title={them.name}>{short}</span>
                  <span className="bar">
                    {b > 0 && <i className="them" style={{ width: w(b) }} />}
                    {has && diff > 0 && <b className="gap" style={{ left: w(b), width: w(diff) }} />}
                  </span>
                  <span className="val mono">{b > 0 ? `${kg(b)} kg` : '—'}<small>{has ? pctText(pb) : ''}</small></span>
                </div>
              </div>
            )
          })}
          {key && (
            <div className="duel-next">
              <p>
                {ahead
                  ? <>Your {key} is your edge. Check which lift is holding your own total back.</>
                  : <>Start with your {key}: it’s where {short} pulls furthest ahead. See what adding to it does to your standing.</>}
              </p>
              <a className="btn ink" href={`/v?${toQuery(inputs)}`} onClick={onLinkClick}>
                {ahead ? 'Open my verdict' : `Try a bigger ${key}`}
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
              </a>
            </div>
          )}
        </div>

        <figure className="duel-side">
          <figcaption><b title={them.name}>{them.name}</b><span>{kg(them.bodyweight)} kg bodyweight, {them.federation}</span></figcaption>
          <BodyFill percentiles={themLit} tones={toneMap} />
          <div className="duel-total"><span><CountUp value={their.total} format={kg} /></span><small>kg</small></div>
          <p className="sub">{pctText(themPct.total)} percentile, DOTS {them.dots > 0 ? them.dots.toFixed(1) : '—'}</p>
        </figure>
      </section>

      <section className="vcard rim duel-dist">
        <div className="ph"><h2>Totals in the {cls} kg class</h2><span className="sub">{int(data.dist.summary?.n ?? 0)} results, mean {kg(mean)} kg, sd {kg(sd)} kg</span></div>
        <div className="well">
          <DistributionChart cdf={cdf} marker={mine.total} mean={mean} sd={sd} height={170}
            extra={[{ value: their.total, color: 'var(--text)', label: `${short} ${kg(their.total)}` }]} />
        </div>
        <p className="sub">
          {them.meet}, {them.date}. {int(them.results)} placed results {scope === 'class' && !data.fellBack ? `in the ${cls} kg class` : 'in this category'}; this is their best total.
        </p>
      </section>
    </div>
  )
}
