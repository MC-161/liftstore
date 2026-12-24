import { leaderboard, type RankSpec, type WireLift } from '../api/endpoints'
import { LIFT_LABEL, LIFT_WIRE, LIFTS, type Lift } from './format'
import { classGroup, total, type Inputs } from './inputs'

// How a lifter is built, ranked against everyone in their class: how much of
// the total each lift carries, how even the three are, and the total for their
// bodyweight. All of it is the leaderboard query asked about "you".
export type Measure = {
  id: Lift | 'even' | 'dots'
  label: string
  value: number
  above: number // % of the class's lifters you are above on this measure
}
export type Build = { lifters: number; measures: Measure[] }

const share = (lift: WireLift): RankSpec => ({
  preset: 'RANK_PRESET_CUSTOM',
  a: { lift, metric: 'METRIC_KG' }, combine: 'COMBINE_RATIO', b: { lift: 'LIFT_KIND_TOTAL', metric: 'METRIC_KG' },
  ascending: false,
})

export async function loadBuild(i: Inputs): Promise<Build | null> {
  if (total(i) <= 0) return null
  const you = { squat: i.s, bench: i.b, deadlift: i.d, bodyweight: i.bw }
  const specs: { id: Measure['id']; label: string; spec: RankSpec }[] = [
    ...LIFTS.map((l) => ({ id: l, label: `${LIFT_LABEL[l]} share`, spec: share(LIFT_WIRE[l]) })),
    { id: 'even', label: 'Evenness', spec: { preset: 'RANK_PRESET_BALANCED' } },
    { id: 'dots', label: 'For your bodyweight', spec: { preset: 'RANK_PRESET_DOTS' } },
  ]
  const res = await Promise.all(specs.map((s) => leaderboard(classGroup(i), s.spec, you, 1)))
  const lifters = res[0].lifters
  const measures = specs.flatMap(({ id, label }, k): Measure[] => {
    const r = res[k]
    if (!r.you || r.lifters === 0) return []
    // rank 1 = nobody ahead. Ties count as not ahead, as on the leaderboard.
    const above = (100 * Math.max(0, r.lifters - (r.you.rank - 1))) / r.lifters
    return [{ id, label, value: r.you.score, above: Math.min(100, above) }]
  })
  return { lifters, measures }
}

export const rarity = (m: Measure) => Math.abs(m.above - 50)

// The one sentence: what is most unusual about how this total is made. Only
// the three shares can name a lift; if none is in the outer quarter, the
// honest answer is that nothing is.
export function headline(b: Build): { text: string; id: Measure['id'] | null } {
  const shares = b.measures.filter((m) => (LIFTS as readonly string[]).includes(m.id))
  const top = [...shares].sort((a, c) => rarity(c) - rarity(a))[0]
  if (top && rarity(top) >= 25) {
    const lift = top.id as Lift
    const rare = rarity(top) >= 40
    if (top.above > 50) return { id: top.id, text: rare ? `Few lifters lean on their ${lift} like you do` : `You lean on your ${lift} more than most` }
    return { id: top.id, text: rare ? `Few lifters get so little from their ${lift}` : `Your ${lift} carries less than most` }
  }
  const even = b.measures.find((m) => m.id === 'even')
  if (even && even.above >= 75) return { id: 'even', text: 'Your three lifts are unusually even' }
  return { id: null, text: 'You’re built like the rest of your class' }
}
