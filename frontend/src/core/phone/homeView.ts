import { create } from 'zustand'
import { isLocal } from '../data/mode'

// Home on the phone version is the living farm, drawn in 3D. A phone that cannot draw it, or a person who would
// rather have the numbers, gets the simple home instead. The choice belongs to this phone, not to the farm.

const KEY = 'arbor-home'
let able: boolean | null = null

/** Whether this browser can draw the 3D farm. Asked once: phones allow only a few drawings at a time. */
export function canDraw3d(): boolean {
  if (able === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2')
      able = !!gl
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      able = false
    }
  }
  return able
}

const chosen = (): 'farm' | 'simple' => {
  try { return localStorage.getItem(KEY) === 'simple' ? 'simple' : 'farm' } catch { return 'farm' }
}

interface HomeView {
  view: 'farm' | 'simple'
  choose(view: 'farm' | 'simple'): void
  /** The farm could not be drawn after all: show the simple home for now, without changing the person's choice. */
  giveUp(): void
}

export const useHomeView = create<HomeView>(set => ({
  view: chosen(),
  choose(view) {
    try { localStorage.setItem(KEY, view) } catch { /* the choice lasts until the page is closed */ }
    set({ view })
  },
  giveUp() { able = false; set({ view: 'simple' }) },
}))

export const useLivingFarm = (): boolean => useHomeView(h => h.view) === 'farm' && isLocal() && canDraw3d()

/** Tests only. */
export function setCanDraw3dForTests(value: boolean | null): void { able = value }
