import { leaderboard, type RankSpec, type WireLift } from '../api/endpoints'
import type { LeaderRow } from '../gen/engine_pb'
import { ErrorState, HeaderStrip, Loading } from '../components/Shell'
import { int, kg, pctText } from '../lib/format'
import { EQUIP_LABEL, classGroup, toQuery, type Inputs } from '../lib/inputs'
import { CountUp, i as stagger } from '../lib/motion'
import { useSubmit } from '../lib/useSubmit'
import { navigate } from '../router'

// The composer's state lives in the URL like everything else, every key
// prefixed "r" -- the lifter's own inputs already use s, b, d, bw, and an
// unprefixed `b` (second operand) overwrote their bench, which emptied the page:
//   /lb?...&rank=custom&ra=deadlift&ram=pct&rop=minus&rb=squat&rbm=pct&rdir=desc
type LiftKey = 'squat' | 'bench' | 'deadlift' | 'total'
type MetricKey = 'kg' | 'pct'
type OpKey = 'none' | 'minus' | 'plus' | 'ratio'
type PresetKey = 'top' | 'dots' | 'balanced' | 'custom'

type Composer = { rank: PresetKey; a: LiftKey; am: MetricKey; op: OpKey; b: LiftKey; bm: MetricKey; dir: 'desc' | 'asc'; all: boolean }

const LIFT_WIRE: Record<LiftKey, WireLift> = {
  squat: 'LIFT_KIND_SQUAT', bench: 'LIFT_KIND_BENCH', deadlift: 'LIFT_KIND_DEADLIFT', total: 'LIFT_KIND_TOTAL',
}
const OP_WIRE = { none: 'COMBINE_NONE', minus: 'COMBINE_MINUS', plus: 'COMBINE_PLUS', ratio: 'COMBINE_RATIO' } as const
const PRESETS: [PresetKey, string][] = [['top', 'Top total'], ['dots', 'Pound for pound'], ['balanced', 'Most balanced']]

// One unit for both sides: "bench kg minus squat percentile" has no meaning,
// and a ratio over a percentile explodes near 0 (x13,980 at the top of the
// board), so a ratio is always kg/kg.
function normalise(c: Composer): Composer {
  const am = c.op === 'ratio' ? 'kg' : c.am
  return { ...c, am, bm: am }
}

function readComposer(p: URLSearchParams): Composer {
  const pick = <T extends string>(k: string, allowed: readonly T[], d: T): T => {
    const v = p.get(k) as T | null
    return v && allowed.includes(v) ? v : d
  }
  const lifts = ['squat', 'bench', 'deadlift', 'total'] as const
  return normalise({
    rank: pick('rank', ['top', 'dots', 'balanced', 'custom'] as const, 'top'),
    a: pick('ra', lifts, 'deadlift'),
    am: pick('ram', ['kg', 'pct'] as const, 'pct'),
    op: pick('rop', ['none', 'minus', 'plus', 'ratio'] as const, 'minus'),
    b: pick('rb', lifts, 'squat'),
    bm: pick('rbm', ['kg', 'pct'] as const, 'pct'),
    dir: pick('rdir', ['desc', 'asc'] as const, 'desc'),
    all: p.get('rall') === '1',
  })
}

function toSpec(c: Composer): RankSpec {
  switch (c.rank) {
    case 'top': return { preset: 'RANK_PRESET_TOP_TOTAL' }
    case 'dots': return { preset: 'RANK_PRESET_DOTS' }
    case 'balanced': return { preset: 'RANK_PRESET_BALANCED' }
    case 'custom':
      return {
        preset: 'RANK_PRESET_CUSTOM',
        a: { lift: LIFT_WIRE[c.a], metric: c.am === 'kg' ? 'METRIC_KG' : 'METRIC_PERCENTILE' },
        combine: OP_WIRE[c.op],
        b: { lift: LIFT_WIRE[c.b], metric: c.bm === 'kg' ? 'METRIC_KG' : 'METRIC_PERCENTILE' },
        ascending: c.dir === 'asc',
      }
  }
}

const term = (l: LiftKey, m: MetricKey) => `${l} ${m === 'kg' ? 'kg' : 'percentile'}`
function describe(c: Composer): string {
  switch (c.rank) {
    case 'top': return 'Ranked by best total, highest first.'
    case 'dots': return 'Ranked by DOTS, bodyweight-adjusted total, highest first.'
    case 'balanced': return 'Ranked by the spread between the best and worst lift percentile, smallest first.'
    case 'custom': {
      const ops = { none: '', minus: ' minus ', plus: ' plus ', ratio: ' divided by ' }
      const expr = c.op === 'none' ? term(c.a, c.am) : `${term(c.a, c.am)}${ops[c.op]}${term(c.b, c.bm)}`
      return `Ranked by ${expr}, ${c.dir === 'desc' ? 'highest' : 'lowest'} first.`
    }
  }
}

// The score in the units it was computed in.
function formatScore(c: Composer, v: number): string {
  if (c.rank === 'top') return `${kg(v)}`
  if (c.rank === 'dots') return v.toFixed(1)
  if (c.rank === 'balanced') return `${v.toFixed(1)} pts`
  if (c.op === 'ratio') return `×${v.toFixed(2)}`
  const pct = c.am === 'pct' && (c.op === 'none' || c.bm === 'pct')
  if (c.op === 'none') return pct ? pctText(v) : `${kg(v)}`
  const sign = v >= 0 ? '+' : '−'
  return pct ? `${sign}${Math.abs(v).toFixed(1)} pts` : `${sign}${kg(Math.abs(v))}`
}
const scoreUnit = (c: Composer) =>
  c.rank === 'top' || (c.rank === 'custom' && c.op !== 'ratio' && c.am === 'kg' && (c.op === 'none' || c.bm === 'kg')) ? 'kg' : ''

async function load(i: Inputs, c: Composer) {
  const t0 = performance.now()
  const res = await leaderboard(classGroup(i), toSpec(c), { squat: i.s, bench: i.b, deadlift: i.d, bodyweight: i.bw }, 10, c.all)
  return { res, ms: performance.now() - t0 }
}

export function Leaderboards({ inputs, params }: { inputs: Inputs; params: URLSearchParams }) {
  const c = readComposer(params)
  const key = `${toQuery(inputs)}|${JSON.stringify(c)}`
  const res = useSubmit(key, () => load(inputs, c))

  const set = (patch: Partial<Composer>) => {
    const next = normalise({ ...c, ...patch })
    navigate(`/lb?${toQuery(inputs, {
      rank: next.rank, ra: next.a, ram: next.am, rop: next.op, rb: next.b, rbm: next.bm, rdir: next.dir,
      ...(next.all ? { rall: '1' } : {}),
    })}`, true)
  }

  const you = res.state === 'ok' ? res.data.res.you : undefined
  const lifters = res.state === 'ok' ? res.data.res.lifters : 0
  const cls = res.state === 'ok' ? res.data.res.weightClass : ''
  const custom = c.rank === 'custom'
  const tabs: [PresetKey, string][] = [...PRESETS, ['custom', 'Your own rule']]

  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main board-page">
        <section className="lb-say">
          <p className="eyebrow">Leaderboards{cls ? `, ${cls} kg class` : ''}, {EQUIP_LABEL[inputs.eq].toLowerCase()}, {inputs.sex === 'm' ? 'men' : 'women'}</p>
          <h1 className="headline">
            {you && lifters > 0
              ? <>You’d rank <span className="hl">#{int(you.rank)}</span> of {int(lifters)}</>
              : 'Who’s ahead, and how.'}
          </h1>
          <p className="lede">{describe(c)} Tap anyone to compare with them lift by lift.</p>
        </section>

        <div className="lb-controls">
          <div className="seg" role="group" aria-label="Rank by">
            {tabs.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={c.rank === k} onClick={() => set({ rank: k })}>{label}</button>
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={!c.all} onChange={(e) => set({ all: !e.target.checked })} />
            <span className="track" aria-hidden />
            <span>Hide implausible lines</span>
            {res.state === 'ok' && !c.all && res.data.res.hidden > 0 && <span className="meta">{int(res.data.res.hidden)} hidden</span>}
          </label>
        </div>

        {custom && (
          <div className="lb-rule rise">
            <span>Rank by</span>
            <Select value={c.a} options={['squat', 'bench', 'deadlift', 'total']} onChange={(v) => set({ a: v as LiftKey })} />
            <Select value={c.op} options={['minus', 'plus', 'ratio', 'none']}
              labels={{ minus: 'minus', plus: 'plus', ratio: 'divided by', none: 'on its own' }}
              onChange={(v) => set({ op: v as OpKey })} />
            {c.op !== 'none' && <Select value={c.b} options={['squat', 'bench', 'deadlift', 'total']} onChange={(v) => set({ b: v as LiftKey })} />}
            <span>in</span>
            <Select value={c.am} options={c.op === 'ratio' ? ['kg'] : ['pct', 'kg']} labels={{ pct: 'percentiles', kg: 'kg' }}
              onChange={(v) => set({ am: v as MetricKey })} />
            <Select value={c.dir} options={['desc', 'asc']} labels={{ desc: 'highest first', asc: 'lowest first' }}
              onChange={(v) => set({ dir: v as 'desc' | 'asc' })} />
          </div>
        )}

        {res.state === 'loading' && <Loading shape="board" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && <Board inputs={inputs} c={c} rows={res.data.res.rows} you={res.data.res.you}
          lifters={res.data.res.lifters} hidden={res.data.res.hidden} ms={res.data.ms} />}
      </main>
    </>
  )
}

function Select({ value, options, labels, onChange }: {
  value: string; options: string[]; labels?: Record<string, string>; onChange: (v: string) => void
}) {
  return (
    <select className="lb-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o} value={o}>{labels?.[o] ?? o}</option>)}
    </select>
  )
}

const ARROW = (
  <svg className="go" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
)

// A total as its three lifts, end to end, on one kilogram scale down the board.
function Mix({ r, max }: { r: LeaderRow; max: number }) {
  const w = (v: number) => ({ width: `${(v / max) * 100}%` })
  return <span className="mix" aria-hidden="true"><i style={w(r.squat)} /><i style={w(r.bench)} /><i style={w(r.deadlift)} /></span>
}

function Board({ inputs, c, rows, you, lifters, hidden, ms }: {
  inputs: Inputs; c: Composer; rows: LeaderRow[]; you: LeaderRow | undefined; lifters: number; hidden: number; ms: number
}) {
  // "You" slots in at your rank if that's inside the board, otherwise it
  // sits under it with the rank you'd hold.
  const youAt = you && you.rank <= rows.length ? you.rank - 1 : rows.length
  const lines: (LeaderRow | 'you')[] = [...rows]
  if (you) lines.splice(youAt, 0, 'you')
  const compare = (name: string) => navigate(`/h2h?${toQuery(inputs, { vs: name })}`)
  const unit = scoreUnit(c)
  const longest = Math.max(...rows.map((r) => r.total), you?.total ?? 0)
  const custompct = c.rank === 'custom' && (c.am === 'pct' || c.bm === 'pct')
  const pcts = (r: LeaderRow) => `Percentiles ${pctText(r.squatPct)} / ${pctText(r.benchPct)} / ${pctText(r.deadliftPct)}`
  const score = (r: LeaderRow) => <><CountUp value={r.score} format={(v) => formatScore(c, v)} />{unit && <small> {unit}</small>}</>

  return (
    <>
      <h2 className="sr-only">Rankings</h2>
      <div className="lb-head" aria-hidden="true"><span>Rank</span><span>Lifter</span><span className="mixh">How it’s built</span><span>Squat / bench / deadlift</span><span>Score</span></div>
      <ol className="pick-rows lb-rows">
        {lines.map((r, k) => r === 'you' ? (
          <li key="you" className="rise lb-you" style={stagger(k)}>
            <button type="button" onClick={() => navigate(`/v?${toQuery(inputs)}`)} aria-label={`You, rank ${you!.rank}. Open your verdict`}>
              <span className="rk mono">{int(you!.rank)}</span>
              <span className="who"><b>You</b><span>{custompct ? pcts(you!) : `${c.rank === 'top' ? '' : `${kg(you!.total)}\u00a0kg total, `}${kg(you!.bodyweight)}\u00a0kg bodyweight`}</span></span>
              <Mix r={you!} max={longest} />
              <span className="sbd mono">{kg(you!.squat)}<i>/</i>{kg(you!.bench)}<i>/</i>{kg(you!.deadlift)}</span>
              <span className="tot"><b className="mono">{score(you!)}</b><span>{you!.rank <= rows.length ? 'On the board' : `${int(you!.rank - rows[rows.length - 1].rank)} places below`}</span></span>
              {ARROW}
            </button>
          </li>
        ) : (
          <li key={r.name} className="rise" style={stagger(k)}>
            <button type="button" title={`${r.name}, ${r.federation}, ${r.date}`} aria-label={`Compare with ${r.name}, rank ${r.rank}`} onClick={() => compare(r.name)}>
              <span className="rk mono">{r.rank}</span>
              <span className="who"><b>{r.name}</b><span>{custompct ? pcts(r) : `${r.federation}, ${r.date.slice(0, 4)}, ${kg(r.bodyweight)} kg bodyweight`}</span></span>
              <Mix r={r} max={longest} />
              <span className="sbd mono">{kg(r.squat)}<i>/</i>{kg(r.bench)}<i>/</i>{kg(r.deadlift)}</span>
              <span className="tot"><b className="mono">{score(r)}</b><span>{c.rank === 'top' ? '' : `${kg(r.total)} kg total`}</span></span>
              {ARROW}
            </button>
          </li>
        ))}
      </ol>
      <p className="sub lb-foot">
        Ranked across {int(lifters)} lifters in this class, one line each from their best total{ms >= 2 ? `, ${Math.round(ms)} ms round trip` : ', cached'}.{' '}
        {c.all
          ? 'Showing every line, including ones where a single lift is under 15% of the total, usually a mis-recorded meet.'
          : `${int(hidden)} lifter${hidden === 1 ? '' : 's'} hidden because one lift on their best total is under 15% of it, almost always a mis-recorded meet. Your own line is never hidden.`}
        {custompct && ' Percentiles are against every result in this class.'}
      </p>
    </>
  )
}
