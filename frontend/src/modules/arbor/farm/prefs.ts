import { useState } from 'react'
import type { Lang } from './words'

// How this phone likes the farm shown: tips, language, evening light, and jobs put off until tomorrow. None of it
// is about the farm itself, so it stays out of the farm file.

export interface Prefs {
  /** 1: find the next job. 2: doing it. 3: it is done. 0: the tips are over. */
  tips: 0 | 1 | 2 | 3
  lang: Lang
  evening: boolean
  /** Job id to the day it was put off. */
  later: Record<string, string>
}

const KEY = 'arbor-farm-screen'
const FRESH: Prefs = { tips: 1, lang: 'en', evening: false, later: {} }

function read(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return {
      tips: [0, 1, 2, 3].includes(p.tips) ? p.tips : 1, lang: p.lang === 'hi' ? 'hi' : 'en', evening: p.evening === true,
      later: p.later && typeof p.later === 'object' ? p.later : {},
    }
  } catch { return FRESH }
}

export function usePrefs(): [Prefs, (change: Partial<Prefs>) => void] {
  const [prefs, setPrefs] = useState(read)
  return [prefs, change => setPrefs(old => {
    const next = { ...old, ...change }
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* kept until the page is closed */ }
    return next
  })]
}
