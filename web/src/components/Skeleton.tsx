import { useEffect, useState, type CSSProperties } from 'react'
import { BodyMap } from './Figure'

// Loading placeholders in the shape of each screen, built from the screens'
// own layout classes so they reflow the same way on tablet and phone. The
// API scales to zero, so the first visit after a quiet spell can wait while
// the engine loads its data; after a few seconds the wait is explained.
export type SkeletonShape = 'verdict' | 'classes' | 'attempts' | 'versus' | 'board' | 'share'

const B = ({ w = '100%', h = 14, r, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) => (
  <span className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />
)

const Title = () => (
  <div className="skel-stack">
    <B w="min(520px, 80%)" h={34} />
    <B w="min(420px, 65%)" h={16} style={{ marginTop: 8 }} />
  </div>
)

function Body({ shape }: { shape: SkeletonShape }) {
  switch (shape) {
    case 'verdict':
      // Studio's layout: the sentence, the empty body, the lift rows; then
      // the two cards and the class row. The body outline is drawn for real
      // (no fill), so the page reads as itself before the numbers land.
      return (
        <div className="vstudio">
          <div className="vhero">
            <div className="say">
              <B w="min(300px, 70%)" h={13} />
              <B w="92%" h={46} style={{ marginTop: 18 }} />
              <B w="70%" h={46} style={{ marginTop: 12 }} />
              <B h={14} style={{ marginTop: 26 }} /><B h={14} style={{ marginTop: 10 }} /><B w="60%" h={14} style={{ marginTop: 10 }} />
              <B h={13} style={{ marginTop: 44 }} /><B w="75%" h={13} style={{ marginTop: 8 }} />
              <B w={130} h={40} r={999} style={{ marginTop: 18 }} />
            </div>
            <figure className="stage">
              <BodyMap percentiles={{ squat: 0, bench: 0, deadlift: 0 }} />
              <B w="min(380px, 100%)" h={52} r={12} style={{ marginTop: 16 }} /><B w="min(380px, 100%)" h={14} style={{ marginTop: 18, marginBottom: 80 }} />
            </figure>
            <div className="lifts">
              <B w={90} h={15} /><B w={200} h={12} style={{ marginTop: 10 }} />
              {[0, 1, 2].map((k) => (
                <div key={k} className="lift" style={{ paddingBottom: 18 }}>
                  <div className="t"><B w={64} h={14} /><B w={72} h={44} style={{ marginLeft: 'auto' }} /></div>
                  <B w={150} h={12} style={{ marginTop: 6 }} /><B h={14} style={{ marginTop: 12 }} /><B h={4} style={{ marginTop: 22 }} />
                </div>
              ))}
            </div>
          </div>
          <div className="vrow">
            <div className="vcard"><B w={200} h={15} /><div className="well" style={{ height: 250, marginTop: 14 }} /></div>
            <div className="vcard"><B w={110} h={15} /><B w="80%" h={64} style={{ marginTop: 22 }} /><B h={13} style={{ marginTop: 14 }} /><B h={13} style={{ marginTop: 26 }} /></div>
          </div>
          <div className="vcard build">
            <div><B w={150} h={15} /><B w="85%" h={30} style={{ marginTop: 16 }} /><B w="60%" h={30} style={{ marginTop: 8 }} /></div>
            <div>{[0, 1, 2, 3, 4].map((k) => <B key={k} h={12} style={{ margin: '20px 0 40px' }} />)}</div>
          </div>
        </div>
      )
    case 'classes':
      return (
        <>
          <Title />
          <div className="sweep skel-sweep">
            {[30, 46, 64, 82, 100, 92, 74, 56, 40].map((h, k) => (
              <div key={k} className="col" style={{ '--h': `${h * 1.6}px`, '--p': `${h * 0.6}%` } as CSSProperties}>
                <B w={40} h={18} /><span className="skel skel-stem" /><B w={36} h={18} />
              </div>
            ))}
          </div>
        </>
      )
    case 'attempts':
      // The Studio layout: question, then three lift cards of five jump rows.
      return (
        <div className="att">
          <div className="att-say skel-stack"><B w={160} h={12} /><B w="min(560px, 90%)" h={52} style={{ marginTop: 14 }} /><B w="min(520px, 80%)" h={14} style={{ marginTop: 16 }} /></div>
          <div className="att-grid">
            {[0, 1, 2].map((k) => (
              <div key={k} className="vcard rim att-lift">
                <div className="att-h"><B w={64} h={14} /><B w={110} h={12} /></div>
                <div className="att-call"><B w={150} h={44} /><B w={200} h={12} style={{ marginTop: 10 }} /></div>
                <div className="att-opts">{[0, 1, 2, 3, 4].map((c) => <B key={c} h={30} r={8} style={{ marginTop: 10 }} />)}</div>
              </div>
            ))}
          </div>
        </div>
      )
    case 'versus':
      return (
        <>
          <Title />
          <div className="skel-rows" style={{ marginTop: 28 }}>{Array.from({ length: 6 }, (_, k) => <B key={k} h={52} r={10} />)}</div>
        </>
      )
    case 'board':
      return (
        <>
          <Title />
          <div className="skel-chips">{[90, 64, 74, 64, 52, 78].map((w, k) => <B key={k} w={w} h={34} r={8} />)}</div>
          <div className="board">{Array.from({ length: 10 }, (_, k) => <div key={k} className="skel-row"><B w={24} /><B w="40%" /><B w={64} style={{ marginLeft: 'auto' }} /></div>)}</div>
        </>
      )
    case 'share':
      return (
        <div className="sharepage">
          <B w="min(380px, 80%)" h={52} /><B w={220} h={40} r={999} />
          <span className="skel sharecard" style={{ boxShadow: 'none' }} />
          <B w={240} h={40} r={999} />
        </div>
      )
  }
}

export function Skeleton({ shape }: { shape: SkeletonShape }) {
  const [slow, setSlow] = useState(false)
  // A quick answer shouldn't flash a skeleton: hold it back for a moment.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const a = setTimeout(() => setShown(true), 250)
    const t = setTimeout(() => setSlow(true), 2500)
    return () => { clearTimeout(a); clearTimeout(t) }
  }, [])
  return (
    <div className={`skeleton-screen${shown ? '' : ' held'}`} role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      {slow && <p className="skel-note">Waking the engine. The first visit after a quiet spell takes a few seconds while it loads millions of results.</p>}
      <div aria-hidden="true"><Body shape={shape} /></div>
    </div>
  )
}
