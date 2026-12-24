import { useEffect } from 'react'
import { Footer, MissingInputs, TopNav } from './components/Shell'
import { fromQuery } from './lib/inputs'
import { useRoute } from './router'
import { Attempts } from './screens/Attempts'
import { HeadToHead } from './screens/HeadToHead'
import { Leaderboards } from './screens/Leaderboards'
import { Entry } from './screens/Entry'
import { Share } from './screens/Share'
import { Verdict } from './screens/Verdict'
import { WeightClass } from './screens/WeightClass'

const TITLES: Record<string, string> = {
  '/v': 'Verdict', '/wc': 'Weight class', '/at': 'Attempts', '/h2h': 'Head to head', '/lb': 'Leaderboards', '/share': 'Share',
}

export default function App() {
  const { path, params } = useRoute()
  const inputs = fromQuery(params)
  const title = TITLES[path]
    ? `${TITLES[path]}${inputs ? `, ${inputs.s}/${inputs.b}/${inputs.d}` : ''} · Weak Link`
    : 'Weak Link: which lift is holding you back?'
  useEffect(() => { document.title = title }, [title])

  if (path === '/' || path === '') return <Entry initial={inputs} />

  const screens = {
    '/v': ['verdict', Verdict],
    '/wc': ['weight-class', WeightClass],
    '/at': ['attempts', Attempts],
    '/h2h': ['head-to-head', HeadToHead],
    '/lb': ['leaderboards', Leaderboards],
    '/share': ['verdict', Share],
  } as const
  const hit = screens[path as keyof typeof screens]
  if (!hit) return <Entry initial={inputs} />
  const [active, Screen] = hit

  return (
    <div className="page">
      <TopNav active={active} inputs={inputs} />
      {inputs ? <Screen inputs={inputs} params={params} /> : <main className="main"><MissingInputs /></main>}
      <Footer />
    </div>
  )
}
