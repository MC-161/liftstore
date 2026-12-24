import { useRef, useState } from 'react'
import { conditionalPercentile, percentile } from '../api/endpoints'
import { BodyMapGroup } from '../components/Figure'
import { QrCode } from '../components/QrCode'
import { ErrorState, HeaderStrip, Loading, MARK_PLATES } from '../components/Shell'
import { int, kg, LIFT_WIRE, LIFTS, pctNumber, pctSuffix, pctText, type Lift } from '../lib/format'
import { EQUIP_LABEL, classGroup, group, toQuery, total, type Inputs } from '../lib/inputs'
import { type Lit } from '../lib/lifts'
import { BEHIND } from '../lib/verdict'
import { shareTarget } from '../lib/publicUrl'
import { useSubmit } from '../lib/useSubmit'
import { navigate } from '../router'

// The share card is one SVG, so it scales to any width and the same markup
// is what "Save PNG" rasterises. Its requests are the Verdict's own and come
// out of the query cache when arriving from there.
const value = (i: Inputs, l: Lift) => (l === 'squat' ? i.s : l === 'bench' ? i.b : i.d)

async function load(i: Inputs) {
  const g = group(i)
  const [ps, pb, pd, pt] = await Promise.all([
    percentile(g, i.bw, 'LIFT_KIND_SQUAT', i.s),
    percentile(g, i.bw, 'LIFT_KIND_BENCH', i.b),
    percentile(g, i.bw, 'LIFT_KIND_DEADLIFT', i.d),
    percentile(g, i.bw, 'LIFT_KIND_TOTAL', total(i)),
  ])
  // Same call, same arguments as Verdict's sentence -> same cache entry.
  const lit: Lit = { squat: ps.percentile, bench: pb.percentile, deadlift: pd.percentile }
  const order = [...LIFTS].sort((a, b) => lit[a] - lit[b])
  const weakest = order[0]
  const strongest = order[2] === weakest ? order[1] : order[2]
  const cond = await conditionalPercentile(g, LIFT_WIRE[strongest], value(i, strongest), LIFT_WIRE[weakest],
    value(i, weakest), classGroup(i).ipf_class)
  return { lit, pt, weakest, strongest, cond }
}

// The exported PNG is drawn from the SVG outside the page, where web fonts
// don't load. Fetch Satoshi and JetBrains Mono once and inline them as data
// URLs; if that fails the card still exports, in the system font.
let fontCss: Promise<string> | null = null
const FONT_SHEETS = [
  'https://api.fontshare.com/v2/css?f[]=satoshi@500,700&display=swap',
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500&display=swap',
]
async function inlineFonts(): Promise<string> {
  const toData = (b: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b) })
  const one = async (href: string) => {
    let css = await (await fetch(href)).text()
    // Latin only: the card has no other glyphs, and every subset is ~25 kB.
    css = css.split('}').filter((rule) => !/unicode-range/.test(rule) || /U\+0000-00FF/.test(rule)).join('}')
    const urls = [...new Set([...css.matchAll(/url\((['"]?)([^)'"]+)\1\)/g)].map((m) => m[2]))]
    for (const u of urls) {
      const abs = new URL(u.startsWith('//') ? `https:${u}` : u, href).href
      css = css.split(u).join(await toData(await (await fetch(abs)).blob()))
    }
    return css
  }
  return (await Promise.all(FONT_SHEETS.map((s) => one(s).catch(() => '')))).join('\n')
}

type Look = 'light' | 'dark'

export function Share({ inputs }: { inputs: Inputs }) {
  const key = toQuery(inputs)
  const res = useSubmit(key, () => load(inputs))
  const ref = useRef<HTMLDivElement>(null)
  const target = shareTarget()
  const [look, setLook] = useState<Look>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'))
  const [saving, setSaving] = useState(false)

  async function render(): Promise<Blob | null> {
    const svg = ref.current?.querySelector('svg')
    if (!svg) return null
    fontCss ??= inlineFonts()
    const clone = svg.cloneNode(true) as SVGSVGElement
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = await fontCss
    clone.insertBefore(style, clone.firstChild)
    const xml = new XMLSerializer().serializeToString(clone)
    const img = new Image()
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 1080
    c.getContext('2d')!.drawImage(img, 0, 0, 1080, 1080)
    return new Promise((ok) => c.toBlob(ok, 'image/png'))
  }

  // Phones get the system share sheet with the image attached; everywhere
  // else, and if the sheet refuses, the file is saved.
  const canSend = typeof navigator.canShare === 'function' && window.matchMedia('(pointer: coarse)').matches
    && navigator.canShare({ files: [new File([], 'x.png', { type: 'image/png' })] })
  async function save(send: boolean) {
    setSaving(true)
    try {
      const png = await render()
      if (!png) return
      if (send) {
        try {
          await navigator.share({ files: [new File([png], 'weak-link-verdict.png', { type: 'image/png' })] })
          return
        } catch (e) {
          if ((e as Error).name === 'AbortError') return // closed the sheet
        }
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(png)
      a.download = 'weak-link-verdict.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    } finally {
      setSaving(false)
    }
  }

  const [copied, setCopied] = useState(false)
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${target?.base ?? window.location.origin}/v?${key}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* clipboard blocked: the address bar still has it */ }
  }

  return (
    <>
      <HeaderStrip inputs={inputs} compact />
      <main className="main">
        {res.state === 'loading' && <Loading shape="share" />}
        {res.state === 'error' && <ErrorState error={res.error} />}
        {res.state === 'ok' && (
          <div className="sharepage">
            <div className="share-say">
              <h1 className="headline">Share your verdict</h1>
              <p className="lede">A square card for a post or a story. {target ? 'The QR code opens this verdict on any phone.' : ''}</p>
            </div>
            <div className="seg" role="group" aria-label="Card colour">
              <button type="button" aria-pressed={look === 'light'} onClick={() => setLook('light')}>Light card</button>
              <button type="button" aria-pressed={look === 'dark'} onClick={() => setLook('dark')}>Dark card</button>
            </div>
            <div className="sharecard" ref={ref}>
              <Card inputs={inputs} data={res.data} look={look} href={target ? `${target.base}/v?${key}` : null} label={target?.label ?? null} />
            </div>
            <div className="actions">
              <button className="btn" onClick={() => navigate(`/v?${key}`)}>Back to verdict</button>
              <button className="btn" onClick={copyLink} aria-live="polite">{copied ? 'Link copied' : 'Copy link'}</button>
              <button className="btn ink" onClick={() => save(canSend)} disabled={saving}>{saving ? 'Drawing…' : canSend ? 'Share image' : 'Save image'}</button>
            </div>
            {import.meta.env.DEV && target && !target.label && (
              <p className="sub share-note">
                The QR code opens this verdict on any phone on your Wi-Fi ({target.base}). Set <code>VITE_PUBLIC_URL</code> in{' '}
                <code>web/.env</code> to point it, and the printed link, at the deployed site.
              </p>
            )}
          </div>
        )}
      </main>
    </>
  )
}

// Hard-coded colours, not CSS variables: the PNG export rasterises this SVG
// outside the page, where var(--x) resolves to nothing. Same values as the
// Studio tokens in index.css.
const LOOKS = {
  light: { bg: '#f2efec', card: '#fcfbfa', line: '#e0dbd6', text: '#191514', dim: '#5b534e', faint: '#6e6560', accent: '#b3202f', accentText: '#a01b2b',
    track: '#e1dcd7', tone1: '#c9c2bc', tone2: '#5f5651', tone3: '#a0968f', empty: '#d3ccc6', sil: '#e3deda', off: '#e3deda' },
  dark: { bg: '#141110', card: '#1c1918', line: '#2d2927', text: '#f4f0ee', dim: '#b4aca7', faint: '#90877f', accent: '#cf3542', accentText: '#f56d72',
    track: '#332e2c', tone1: '#534c48', tone2: '#cbc3be', tone3: '#877e78', empty: '#3a3532', sil: '#2a2624', off: '#2a2624' },
} as const
const F = "Satoshi, 'Satoshi Variable', system-ui, -apple-system, sans-serif"
const MONO = "'JetBrains Mono', ui-monospace, monospace"
const NAME: Record<Lift, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' }

function Card({ inputs, data, look, href, label }: {
  inputs: Inputs; data: Awaited<ReturnType<typeof load>>; look: Look; href: string | null; label: string | null
}) {
  const { lit, pt, weakest, cond } = data
  const C = LOOKS[look]
  const share = cond.n > 0 ? cond.below / cond.n : 0.5
  const behind = share < BEHIND

  // First person: it's the lifter's card, posted by the lifter.
  const lines = share < 0.25 ? [`My ${weakest} is`, 'holding me back.']
    : behind ? [`My ${weakest} is`, 'a little behind.'] : ['No weak link', 'in my total.']

  // Same tones as Verdict: by rank, the weakest in the accent when it's behind.
  const order = [...LIFTS].sort((a, b) => lit[a] - lit[b])
  const tone: Record<Lift, string> = { squat: C.tone1, bench: C.tone1, deadlift: C.tone1 }
  tone[order[1]] = C.tone3
  tone[order[2]] = C.tone2
  if (behind) tone[weakest] = C.accent

  const who = `${pt.weightClass} kg class, ${EQUIP_LABEL[inputs.eq].toLowerCase()}, ${inputs.sex === 'm' ? 'men' : 'women'}`

  return (
    <svg viewBox="0 0 1080 1080" xmlns="http://www.w3.org/2000/svg" fontFamily={F}>
      <rect width="1080" height="1080" fill={C.bg} />

      {/* wordmark */}
      <g transform="translate(72 70) scale(1.3)" fill={C.text}>
        <rect x="0" y="11" width="40" height="2" rx="1" />
        {MARK_PLATES.map((p) => <rect key={p.x} x={p.x} y={p.y} width="3" height={p.h} rx="1" />)}
      </g>
      <text x="138" y="95" fill={C.text} fontSize="27" fontWeight="700" letterSpacing="-0.4">Weak Link</text>
      <text x="72" y="182" fill={C.dim} fontSize="26" fontWeight="500">{who}</text>

      {/* QR, top right */}
      {href && (
        <>
          <QrCode text={href} x={884} y={52} size={124} />
          <text x="946" y="206" fill={C.faint} fontSize="18" fontWeight="500" textAnchor="middle">Scan for yours</text>
        </>
      )}

      {/* the verdict, first person */}
      <text fill={C.text} fontSize={share < 0.25 ? 70 : 78} fontWeight="700" letterSpacing="-3">
        <tspan x="68" y="300">{lines[0]}</tspan>
        <tspan x="68" y="386" fill={behind ? C.accentText : C.text}>{lines[1]}</tspan>
      </text>

      {/* overall */}
      <text x="72" y="540" fill={C.text} fontSize="132" fontWeight="700" letterSpacing="-3">
        {pctNumber(pt.percentile)}<tspan fontSize="48" fontWeight="500" dx="6" dy="-62" letterSpacing="0">{pctSuffix(pt.percentile)}</tspan>
      </text>
      <text x="76" y="590" fill={C.dim} fontSize="26" fontWeight="500">percentile overall</text>
      <text x="76" y="626" fill={C.dim} fontSize="26" fontWeight="500">
        <tspan fill={C.text} fontFamily={MONO} fontSize="24">{kg(total(inputs))} kg</tspan> total
      </text>

      {/* the body, each lift's muscles shaded by its percentile */}
      <g transform="translate(640 226) scale(1.1) translate(-34 -4)">
        <ellipse cx="100" cy="408" rx="44" ry="6" fill={C.line} />
        <ellipse cx="300" cy="408" rx="44" ry="6" fill={C.line} />
        <BodyMapGroup percentiles={lit} weak={behind ? weakest : null}
          colors={{ full: C.tone2, accent: C.accent, sil: C.sil, empty: C.empty, off: C.off, edge: C.bg }} />
      </g>

      {/* the three lifts */}
      <line x1="72" x2="1008" y1="700" y2="700" stroke={C.line} strokeWidth="2" />
      {LIFTS.map((l, k) => {
        const y = 768 + k * 74
        const w = (Math.max(0, Math.min(100, lit[l])) / 100) * 470
        const weak = l === weakest && behind
        return (
          <g key={l}>
            <text x="72" y={y} fill={weak ? C.accentText : C.text} fontSize="30" fontWeight="700">{NAME[l]}</text>
            <text x="250" y={y} fill={C.dim} fontSize="24" fontFamily={MONO}>{kg(value(inputs, l))} kg</text>
            <rect x="420" y={y - 14} width="470" height="12" rx="6" fill={C.track} />
            <rect x="420" y={y - 14} width={Math.max(12, w)} height="12" rx="6" fill={tone[l]} />
            <text x="1008" y={y} fill={weak ? C.accentText : C.text} fontSize="28" fontWeight="700" textAnchor="end">{pctText(lit[l])}</text>
          </g>
        )
      })}

      {/* footer */}
      <line x1="72" x2="1008" y1="972" y2="972" stroke={C.line} strokeWidth="2" />
      <text x="72" y="1022" fill={C.text} fontSize="24" fontWeight="500">{label ?? 'Weak Link'}</text>
      <text x="1008" y="1022" fill={C.faint} fontSize="22" fontWeight="500" textAnchor="end">
        Measured against {int(pt.n)} results
      </text>
    </svg>
  )
}
