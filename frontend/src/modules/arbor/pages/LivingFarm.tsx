import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  ArrowRight, Bug, Check, Droplets, HelpCircle, Minus, MoreHorizontal, PawPrint, Plus, RotateCw, Scissors, Sun, Undo2, X, type LucideIcon,
} from 'lucide-react'
import '@fontsource-variable/baloo-2'
import '../farm/farm.css'
import { checkPond, countPlants, getFarmView, placePlants, setLandmark, undoCount, type CountAnswer, type CountUndo, type FarmView, type PondLevel, type Spot } from '../api/farm'
import { createMixedBatch } from '../api/batches'
import { updateTree } from '../api/trees'
import { useHomeView } from '../../../core/phone/homeView'
import { localDate, readableDate } from '../../../core/dates'
import { deathCauseLabel } from '../../../core/constants/deathCauses'
import Spinner from '../../../core/components/Spinner'
import { byPlant, findJobs, isPlaced, mainKind, makeBeds, suggestedGap, tally, toCount, type Bed, type Job, type Work } from '../farm/beds'
import { drawFarm, movedTo, rowsAt, type Draft } from '../farm/land'
import { PATCH_PLANTS, PATCH_SPOTS, type Kind } from '../farm/kinds'
import { createFarmScene, type FarmScene } from '../farm/scene'
import { jobDetail, jobTitle, say, workWord, type Word } from '../farm/words'
import { usePrefs } from '../farm/prefs'

// Home on the phone version: the farm itself, drawn from the records. Every planting stands where the person put
// it, the round button is always the next job, and everything else opens from the thing it belongs to.

type Sheet = { is: 'next' } | { is: 'bed'; id: string } | { is: 'add' } | { is: 'more' }
type Placing =
  | { what: 'planting'; bed: string; codes: string[]; again: boolean }
  | { what: 'plant'; codes: string[]; i: number }
  | { what: 'shed' | 'pond' | 'patch' }

type Mode =
  | { at: 'farm'; sheet: Sheet | null }
  | { at: 'count'; bed: string; codes: string[]; i: number; why: boolean; seen: CountAnswer[] }
  | { at: 'work'; work: Work; codes: string[]; i: number }
  | { at: 'place'; target: Placing; spot: Spot | null; perRow: number; apart: number; turn: number }
  | { at: 'patch'; middle: Spot; picks: Record<number, string>; chosen: string; planted: string }
  | { at: 'pond' }

const HOME: Mode = { at: 'farm', sheet: null }
const CAUSES: [string, LucideIcon][] = [
  ['dried_out', Sun], ['waterlogged', Droplets], ['pest_or_disease', Bug], ['animal', PawPrint], ['damaged', Scissors], ['unknown', HelpCircle],
]
const AT_ONCE = 5
const POND_WORDS: PondLevel[] = ['full', 'half', 'low']
const NEW = 'new patch'

interface Pin { id: string; label: string; x: number; y: number; z: number; hot?: boolean; open(): void }

export default function LivingFarm({ version }: { version: number }) {
  const nav = useNavigate()
  const [query, setQuery] = useSearchParams()
  const giveUp = useHomeView(h => h.giveUp), chooseHome = useHomeView(h => h.choose)
  const [prefs, setPrefs] = usePrefs()
  const [view, setView] = useState<FarmView | null>(null)
  const [mode, setMode] = useState<Mode>(HOME)
  const [busy, setBusy] = useState(false)
  const [undos, setUndos] = useState<{ undo: CountUndo; mode: Mode }[]>([])
  const [scene, setScene] = useState<FarmScene | null>(null)

  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), panel = useRef<HTMLElement>(null), top = useRef<HTMLDivElement>(null)
  const marks = useRef(new Map<string, { el: HTMLElement; at: [number, number, number]; pin: boolean }>())
  const tap = useRef<(x: number, y: number) => void>(() => {})

  const today = localDate(), t = (w: Word, n?: number) => say(prefs.lang, w, n)

  useEffect(() => {
    let live = true
    getFarmView().then(v => { if (live) setView(v) }, () => {})
    return () => { live = false }
  }, [version])

  // ---------- the farm, worked out from the records ----------
  const beds = useMemo(() => (view ? makeBeds(view) : []), [view])
  const jobs = useMemo(() => (view ? findJobs(view, beds, today) : []), [view, beds, today])
  const waiting = jobs.filter(j => prefs.later[j.id] !== today)
  const next: Job | undefined = waiting[0]
  const bedOf = (id: string) => beds.find(b => b.id === id)

  /** Where the plants being placed would stand if the person said yes now. */
  const proposed = useMemo((): { code: string; x: number; y: number }[] => {
    if (mode.at !== 'place' || !mode.spot) return []
    const { target, spot } = mode
    if (target.what === 'plant') return [{ code: target.codes[target.i], ...spot }]
    if (target.what !== 'planting') return []
    const plants = beds.find(b => b.id === target.bed)?.plants.filter(p => target.codes.includes(p.code)) ?? []
    const places = target.again
      ? movedTo(spot, plants.map(p => ({ x: p.x!, y: p.y! })), mode.turn)
      : rowsAt(spot, plants.length, mode.perRow, mode.apart, mode.turn)
    return plants.map((p, i) => ({ code: p.code, ...places[i] }))
  }, [mode, beds])

  const lookingAt = (mode.at === 'count' || mode.at === 'work') && mode.i < mode.codes.length ? mode.codes[mode.i] : null
  const picture = useMemo(() => {
    if (!view) return null
    const draft: Draft = { places: new Map(proposed.map(p => [p.code, { x: p.x, y: p.y }])), focus: lookingAt }
    if (mode.at === 'place' && mode.spot && (mode.target.what === 'shed' || mode.target.what === 'pond')) draft.land = { [mode.target.what]: mode.spot }
    if (mode.at !== 'patch') return drawFarm(view, beds, draft)
    const blank = { scientific_name: null, batch: NEW, zone_id: null, height: null, dead: false, death_cause: null, counted_on: null, count_result: null, action: null, status: null, priority: null, notes: null, planted: null }
    const plants = Object.entries(mode.picks).map(([i, key]) => {
      const p = PATCH_PLANTS.find(q => q.key === key)!, s = PATCH_SPOTS[Number(i)]
      return { ...blank, code: `${NEW} ${i} ${key}`, name: p.name, common_name: p.name, kind: p.kind, x: mode.middle.x + s.dx, y: mode.middle.y + s.dy }
    })
    return drawFarm(view, [...beds, { id: NEW, name: NEW, batch: null, zoneId: null, plants }], draft)
  }, [view, beds, proposed, mode, lookingAt])

  // ---------- the drawing ----------
  const pinDown = useCallback((s: FarmScene) => {
    const w = box.current?.clientWidth ?? 390, taken: [number, number, number, number][] = []
    for (const { el, at, pin } of marks.current.values()) {
      const [x, y] = s.project(...at), half = el.offsetWidth / 2, px = pin ? Math.max(half + 8, Math.min(w - half - 8, x)) : x, py = pin ? y - 20 : y
      el.style.transform = `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%)`
      // Name tags never sit on top of each other: the later one steps back, and its bed can still be tapped.
      const clash = pin && taken.some(q => Math.abs(q[0] - px) < q[2] + half + 4 && Math.abs(q[1] - py) < q[3] + 21)
      el.style.visibility = clash ? 'hidden' : 'visible'
      if (pin && !clash) taken.push([px, py, half, 21])
    }
  }, [])

  useEffect(() => {
    if (!canvas.current || !box.current) return
    let made: FarmScene
    try {
      made = createFarmScene(canvas.current, { onFrame: () => pinDown(made), onTap: (x, y) => tap.current(x, y) })
    } catch {
      giveUp()
      return
    }
    setScene(made)
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => made.resize())
    sized?.observe(box.current)
    const wake = () => made.wake()
    document.addEventListener('visibilitychange', wake)
    return () => { sized?.disconnect(); document.removeEventListener('visibilitychange', wake); setScene(null); made.dispose() }
  }, [giveUp, pinDown, !view])

  useEffect(() => { if (scene && picture) scene.show(picture) }, [scene, picture])
  useEffect(() => { scene?.setEvening(prefs.evening) }, [scene, prefs.evening])
  const level = view?.pondChecks[view.pondChecks.length - 1]?.level ?? 'full'
  useEffect(() => { scene?.setWater(level) }, [scene, level])

  useLayoutEffect(() => {
    if (!scene || !picture || !box.current) return
    const area = box.current.getBoundingClientRect(), p = panel.current?.getBoundingClientRect()
    const wide = p && p.width < area.width * 0.6
    const look = { top: top.current ? top.current.getBoundingClientRect().bottom - area.top : 0, bottom: p && !wide ? Math.max(0, area.bottom - p.top) : 56 }
    const v = lookingAt ? scene.heightOf(lookingAt) : null
    scene.single(lookingAt)
    if (v) {
      scene.walkTo(v.x - 0.2 - v.h * 0.25, v.z + 0.12 + v.h * 0.2)
      scene.look({ ...look, at: { x: v.x, y: v.h * 0.45, z: v.z, distance: 2.4 + v.h * 6.5 } })
    } else if (mode.at === 'patch') {
      const [x, z] = picture.frame.toDrawing(mode.middle.x, mode.middle.y), k = picture.frame.k
      scene.look({ ...look, at: { x, y: 0.2, z, distance: 3 + k * 26, tilt: 1.05 } })
    } else if (mode.at === 'pond' && picture.pond) {
      scene.walkTo(picture.pond.x + 1.9 * picture.pond.s, picture.pond.z)
      scene.look({ ...look, at: { x: picture.pond.x, y: 0, z: picture.pond.z, distance: 4 + picture.pond.s * 7, tilt: 0.75 } })
    } else scene.look(look)
  }, [scene, picture, mode, lookingAt])

  // ---------- doing things ----------
  const go = (m: Mode) => { setUndos([]); setMode(m) }
  const open = (sheet: Sheet) => go({ at: 'farm', sheet })
  /** Runs a change; when it fails the reason is already on screen, and nothing moves on. */
  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await work() } catch { /* shown as a toast */ } finally { setBusy(false) }
  }
  const learnt = () => { if (prefs.tips === 1 || prefs.tips === 2) setPrefs({ tips: 3 }) }
  const cheerAt = (id: string) => { const b = picture?.beds.find(q => q.id === id); if (b) scene?.cheer(b.x, b.z) }

  const startCount = (bed: Bed) => go({ at: 'count', bed: bed.id, codes: toCount(bed, today).map(p => p.code), i: 0, why: false, seen: [] })
  const startPlace = (target: Placing) => {
    const plants = target.what === 'planting' ? bedOf(target.bed)?.plants.filter(p => target.codes.includes(p.code)) ?? [] : []
    go({ at: 'place', target, spot: null, perRow: Math.max(1, Math.ceil(Math.sqrt(plants.length))), apart: plants.length ? suggestedGap(plants) : 2, turn: 0 })
  }
  const placeBed = (bed: Bed) => {
    // A planting is placed whole, its dead plants too: the gap they left is part of the picture.
    const lost = bed.plants.filter(p => !isPlaced(p) && (bed.batch || !p.dead)).map(p => p.code)
    startPlace(bed.batch ? { what: 'planting', bed: bed.id, codes: lost, again: false } : { what: 'plant', codes: lost, i: 0 })
  }
  const start = (job: Job) => {
    if (prefs.tips === 1) setPrefs({ tips: 2 })
    if (job.type === 'add') open({ is: 'add' })
    else if (job.type === 'count') startCount(job.bed)
    else if (job.type === 'place') placeBed(job.bed)
    else if (job.type === 'work') go({ at: 'work', work: job.work, codes: job.plants.map(p => p.code), i: 0 })
    else go({ at: 'pond' })
  }

  // A batch that has just been added comes here to be placed.
  const wanted = query.get('place')
  useEffect(() => {
    if (!wanted || !view) return
    const bed = beds.find(b => b.batch === wanted)
    if (bed?.plants.some(p => !p.dead && !isPlaced(p))) placeBed(bed)
    setQuery({}, { replace: true })
  }, [wanted, view]) // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (n: number, saw: CountAnswer, cause?: string) => run(async () => {
    if (mode.at !== 'count') return
    const codes = mode.codes.slice(mode.i, mode.i + n), undo = await countPlants(codes, saw, cause)
    setUndos(list => [...list, { undo, mode: { ...mode, why: false } }])
    const then = { ...mode, why: false, i: mode.i + codes.length, seen: [...mode.seen, ...codes.map(() => saw)] }
    setMode(then)
    if (then.i >= then.codes.length) { learnt(); cheerAt(mode.bed) }
  })
  const takeBack = () => run(async () => {
    const last = undos[undos.length - 1]
    if (!last) return
    await undoCount(last.undo)
    setUndos(undos.slice(0, -1))
    setMode(last.mode)
  })
  const worked = (did: boolean) => run(async () => {
    if (mode.at !== 'work') return
    if (did) { await updateTree(mode.codes[mode.i], { status: 'completed' }); learnt() }
    if (mode.i + 1 < mode.codes.length) setMode({ ...mode, i: mode.i + 1 })
    else {
      // Whatever was left for now stays on the plant, and comes back tomorrow.
      setPrefs({ later: { ...prefs.later, [`work:${mode.work}`]: today } })
      open({ is: 'next' })
    }
  })
  const savePlace = () => run(async () => {
    if (mode.at !== 'place' || !mode.spot) return
    const { target, spot } = mode
    if (target.what === 'patch') return go({ at: 'patch', middle: spot, picks: {}, chosen: 'jackfruit', planted: today })
    if (target.what === 'shed' || target.what === 'pond') {
      await setLandmark(target.what, spot)
      go(HOME)
      toast.success(target.what === 'shed' ? 'The shed is on your land' : 'The pond is on your land')
      return
    }
    await placePlants(proposed)
    learnt()
    if (target.what === 'plant' && target.i + 1 < target.codes.length) return setMode({ ...mode, target: { ...target, i: target.i + 1 }, spot: null })
    const [x, z] = picture!.frame.toDrawing(spot.x, spot.y)
    scene?.cheer(x, z)
    go(HOME)
  })
  const savePatch = () => run(async () => {
    if (mode.at !== 'patch') return
    const used = new Set(beds.map(b => b.batch)), base = 'Forest patch'
    let n = 1
    while (used.has(`${base} ${n}`)) n++
    const plants = Object.entries(mode.picks).map(([i, key]) => {
      const p = PATCH_PLANTS.find(q => q.key === key)!, s = PATCH_SPOTS[Number(i)]
      return { common_name: p.name, scientific_name: p.scientific, x: Math.round((mode.middle.x + s.dx) * 10) / 10, y: Math.round((mode.middle.y + s.dy) * 10) / 10 }
    })
    await createMixedBatch({ batch: `${base} ${n}`, planting_date: mode.planted, plants })
    const [x, z] = picture!.frame.toDrawing(mode.middle.x, mode.middle.y)
    scene?.cheer(x, z)
    learnt()
    go(HOME)
    toast.success('Planted. Count it after the summer to see who lived.')
  })
  const sawPond = (l: PondLevel) => run(async () => { await checkPond(l); learnt(); go(HOME); toast.success('Saved') })

  tap.current = (px, py) => {
    const g = scene?.groundAt(px, py)
    if (!g || !picture) return
    if (mode.at === 'place') {
      const f = picture.frame
      const x = Math.max(-f.halfW, Math.min(f.halfW, g[0])), z = Math.max(-f.halfD, Math.min(f.halfD, g[1]))
      setMode({ ...mode, spot: f.toLand(x, z) })
      return
    }
    if (mode.at !== 'farm') return
    if (mode.sheet) return go(HOME)
    const near = picture.beds.map(b => ({ b, d: Math.hypot(b.x - g[0], b.z - g[1]) - b.r })).filter(q => q.d < 0.7).sort((a, b) => a.d - b.d || a.b.r - b.b.r)[0]
    if (near) open({ is: 'bed', id: near.b.id })
    else if (picture.pond && Math.hypot(picture.pond.x - g[0], picture.pond.z - g[1]) < 1.8 * picture.pond.s) go({ at: 'pond' })
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') go(HOME) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  if (!view || !picture) return <Spinner label="Opening your farm…" />

  // ---------- name tags and planting places, pinned to the land ----------
  const pic = (kind: Kind, size: number, dead = false) => (scene ? <img src={scene.portrait(kind, dead)} alt="" width={size} height={size} /> : <span style={{ width: size, height: size }} />)
  const pins: Pin[] = []
  if (mode.at === 'farm' && !mode.sheet) {
    const nextBed = next && 'bed' in next ? next.bed.id : null
    const listed = [...picture.beds].sort((a, b) => Number(b.id === nextBed) - Number(a.id === nextBed) || b.r - a.r).slice(0, 12)
    for (const b of listed) {
      const bed = bedOf(b.id)!, hot = b.id === nextBed
      if (prefs.tips === 1 && nextBed && !hot) continue
      pins.push({ id: b.id, x: b.x, y: b.top + 0.15, z: b.z, hot, label: b.placed ? bed.name : `${bed.name}: where is it?`, open: () => (hot ? open({ is: 'next' }) : open({ is: 'bed', id: b.id })) })
    }
    if (picture.pond && prefs.tips !== 1) pins.push({ id: 'pond', label: 'Pond', x: picture.pond.x, y: 0.3, z: picture.pond.z, hot: next?.type === 'pond', open: () => go({ at: 'pond' }) })
  }
  const mark = (id: string, at: [number, number, number], pin: boolean) => (el: HTMLElement | null) => { if (el) marks.current.set(id, { el, at, pin }); else marks.current.delete(id) }
  const north = mode.at === 'place'
  const metres = Math.round((picture.frame.halfW * 2) / picture.frame.k)

  const alive = view.plants.filter(p => !p.dead).length
  const tip = prefs.tips === 0 ? '' : prefs.tips === 3
    ? (mode.at === 'farm' && !mode.sheet ? 'That is all of it. The round button is always the next job.' : '')
    : mode.at === 'farm'
      ? (!mode.sheet ? 'The round button is the next job. Press it.' : mode.sheet.is === 'next' ? 'This is what the farm needs first. Press Start.' : '')
      : mode.at === 'place' && !mode.spot ? 'Tap the land where it really stands. Pinch to look closer.'
        : mode.at === 'count' && mode.i === 0 ? (mode.why ? 'Pick what you see. Not sure is a good answer.' : 'Look at the plant, then press green or brown.') : ''

  const body = panelBody()

  return (
    <div ref={box} className={`lf ${prefs.evening ? 'lf-evening' : ''}`} data-at={mode.at}>
      <div className="lf-sky" aria-hidden="true"><Hills /></div>
      <canvas ref={canvas} aria-label="Your farm, seen from above. Every planting also has a button with its name." />
      <div className="lf-marks">
        {pins.map(p => (
          <button key={p.id} ref={mark(`pin ${p.id}`, [p.x, p.y, p.z], true)} type="button" onClick={p.open} className={`lf-pin ${p.hot ? 'lf-hot' : ''}`}>
            {p.hot && <i aria-hidden="true">!</i>}<span>{p.label}</span>
          </button>
        ))}
        {north && <b ref={mark('north', [0, 0.1, -picture.frame.halfD - 0.3], true)} className="lf-north">North</b>}
        {mode.at === 'patch' && PATCH_SPOTS.map((s, i) => {
          const [x, z] = picture.frame.toDrawing(mode.middle.x + s.dx, mode.middle.y + s.dy), has = mode.picks[i], plant = PATCH_PLANTS.find(p => p.key === mode.chosen)!
          const set = (picks: Record<number, string>) => setMode({ ...mode, picks })
          if (has) {
            const { [i]: _gone, ...rest } = mode.picks
            return <button key={i} ref={mark(`spot ${i}`, [x, 0.25, z], false)} type="button" className="lf-spot lf-full" aria-label={`Take out the ${PATCH_PLANTS.find(p => p.key === has)!.name.toLowerCase()}`} onClick={() => set(rest)} />
          }
          if (plant.layer !== s.layer || (s.layer === 'climb' && !mode.picks[0])) return null
          return <button key={i} ref={mark(`spot ${i}`, [x, 0.1, z], false)} type="button" className="lf-spot" aria-label={`Plant ${plant.name.toLowerCase()} here`} onClick={() => set({ ...mode.picks, [i]: mode.chosen })}><Plus size={22} /></button>
        })}
      </div>

      {mode.at === 'farm' ? (
        <div ref={top} className="lf-top">
          <div>
            <h1>{view.name ?? 'My farm'}</h1>
            <span className={`lf-status ${next ? '' : 'lf-calm'}`}>{next ? `${waiting.length} ${waiting.length === 1 ? 'job waits' : 'jobs wait'}` : 'All is well'}</span>
          </div>
          <div className="lf-total"><b>{alive}</b><span>plants alive</span></div>
        </div>
      ) : (
        <div ref={top} className="lf-top lf-job">
          <button type="button" className="lf-round" aria-label="Close" onClick={() => go(HOME)}><X size={24} /></button>
          {(mode.at === 'count' || mode.at === 'work') && (
            <div className="lf-track"><i style={{ width: `${(mode.i / mode.codes.length) * 100}%` }} /><span>{Math.min(mode.i + 1, mode.codes.length)} / {mode.codes.length}</span></div>
          )}
          {mode.at === 'count' && undos.length > 0 && <button type="button" className="lf-round" aria-label={t('undo')} disabled={busy} onClick={takeBack}><Undo2 size={22} /></button>}
          {(mode.at === 'count' || mode.at === 'work' || mode.at === 'pond') && <button type="button" className="lf-lang" onClick={() => setPrefs({ lang: prefs.lang === 'en' ? 'hi' : 'en' })}>{t('other')}</button>}
        </div>
      )}

      {mode.at === 'farm' && !mode.sheet && (
        <>
          <button type="button" className="lf-next" onClick={() => open({ is: 'next' })} aria-label={`Next job. ${waiting.length} waiting`}><b>{waiting.length}</b>Next</button>
          <button type="button" className="lf-round lf-corner lf-left" aria-label="More" onClick={() => open({ is: 'more' })}><MoreHorizontal size={24} /></button>
          <button type="button" className="lf-round lf-corner lf-right" aria-label="Add plants" onClick={() => open({ is: 'add' })}><Plus size={26} /></button>
        </>
      )}

      {tip && (
        <div className={`lf-tip ${mode.at === 'farm' && !mode.sheet ? '' : 'lf-high'}`} role="status">
          <span>{tip}</span>
          <button type="button" onClick={() => setPrefs({ tips: 0 })}>{prefs.tips === 3 ? 'Got it' : 'Skip'}</button>
        </div>
      )}

      {body && (
        <section ref={panel} className="lf-panel" lang={mode.at === 'farm' ? undefined : prefs.lang}
          key={mode.at === 'farm' ? mode.sheet?.is : mode.at === 'count' ? `count ${mode.why}` : mode.at}>
          {body}
        </section>
      )}
    </div>
  )

  // ---------- what the panel holds ----------
  function panelBody(): ReactNode {
    if (mode.at === 'farm') {
      const s = mode.sheet
      if (!s) return null
      if (s.is === 'next') return nextSheet()
      if (s.is === 'bed') return bedSheet(bedOf(s.id))
      if (s.is === 'add') {
        return <>
          <Head title="What did you plant?" onClose={() => go(HOME)} />
          <button type="button" className="lf-row" onClick={() => nav('/trees/new/batch')}>{pic('cardamom', 60)}<span><b>Many of one plant</b><small>A bed or a row, up to 500 at once</small></span><ArrowRight size={20} /></button>
          <button type="button" className="lf-row" onClick={() => nav('/trees/new')}>{pic('broadleaf', 60)}<span><b>One tree</b><small>With its own place and record</small></span><ArrowRight size={20} /></button>
          <button type="button" className="lf-row" onClick={() => startPlace({ what: 'patch' })}>{pic('banana', 60)}<span><b>A mixed forest patch</b><small>Plants that help each other, in layers</small></span><ArrowRight size={20} /></button>
        </>
      }
      return <>
        <Head title="More" onClose={() => go(HOME)} />
        {(['shed', 'pond'] as const).map(w => (
          <div key={w} className="lf-pair">
            <button type="button" className="lf-soft" onClick={() => startPlace({ what: w })}>{view!.land[w] ? `Move the ${w}` : `Put your ${w} on the land`}</button>
            {view!.land[w] && <button type="button" className="lf-soft lf-thin" disabled={busy} onClick={() => run(async () => { await setLandmark(w, null) })}>Take it off</button>}
          </div>
        ))}
        <button type="button" className="lf-soft" onClick={() => setPrefs({ evening: !prefs.evening })}>{prefs.evening ? 'Back to daytime' : 'See it in the evening'}</button>
        <button type="button" className="lf-soft" onClick={() => setPrefs({ lang: prefs.lang === 'en' ? 'hi' : 'en' })}>{prefs.lang === 'en' ? 'Jobs in हिन्दी' : 'Jobs in English'}</button>
        <button type="button" className="lf-soft" onClick={() => { setPrefs({ tips: 1, later: {} }); go(HOME) }}>Show me how again</button>
        <button type="button" className="lf-plain" onClick={() => chooseHome('simple')}>Use the simple home, with the numbers</button>
      </>
    }
    if (mode.at === 'count') return countPanel()
    if (mode.at === 'work') {
      const p = beds.flatMap(b => b.plants).find(q => q.code === mode.codes[mode.i])
      if (!p) return null
      return <>
        <div className="lf-who">{pic(p.kind, 84, p.dead)}<div><h2>{workWord(prefs.lang, mode.work)}</h2><p>{p.name}, {p.code}</p>{p.notes && <p>{p.notes}</p>}</div></div>
        <button type="button" className="lf-big" disabled={busy} onClick={() => worked(true)}><Check size={24} />{t('done')}</button>
        <button type="button" className="lf-plain" disabled={busy} onClick={() => worked(false)}>{t('skip')}</button>
      </>
    }
    if (mode.at === 'pond') {
      const last = view!.pondChecks[view!.pondChecks.length - 1]
      return <>
        <h2 className="lf-mid">{t('water')}</h2>
        <div className="lf-three">{POND_WORDS.map(l => <button key={l} type="button" className="lf-tile" disabled={busy} onClick={() => sawPond(l)}><Level is={l} />{t(l)}</button>)}</div>
        {last && <p className="lf-mid">{t(last.level)}, {readableDate(last.on)}</p>}
      </>
    }
    if (mode.at === 'patch') return patchPanel()
    return placePanel()
  }

  function nextSheet(): ReactNode {
    if (!next) return <><Head title={t('clear')} onClose={() => go(HOME)} /><p>{t('clearSub')}</p></>
    const kind = 'bed' in next ? mainKind(next.plants) : 'cardamom'
    return <>
      <div className="lf-head"><div className="lf-who">{next.type === 'pond' ? <Level is="half" /> : pic(kind, 84)}<div><h2>{jobTitle(prefs.lang, next)}</h2><p>{jobDetail(prefs.lang, next)}</p></div></div><Close onClose={() => go(HOME)} /></div>
      <button type="button" className="lf-big" onClick={() => start(next)}>{t('start')}<ArrowRight size={24} /></button>
      {next.type !== 'add' && <button type="button" className="lf-plain" onClick={() => setPrefs({ later: { ...prefs.later, [next.id]: today } })}>{t('later')}</button>}
      {waiting.length > 1 && <p className="lf-small lf-mid">{t('then')}: {waiting.slice(1, 3).map(j => `${jobTitle(prefs.lang, j)}${j.type === 'count' || j.type === 'place' ? ` (${j.bed.name})` : ''}`).join(', ')}</p>}
    </>
  }

  function bedSheet(bed?: Bed): ReactNode {
    if (!bed) return null
    const c = tally(bed.plants), kinds = byPlant(bed.plants), days = new Set(bed.plants.map(p => p.planted)), planted = days.size === 1 ? [...days][0] : null
    const lost = bed.plants.filter(p => !p.dead && !isPlaced(p)), standing = bed.plants.filter(isPlaced)
    const causes = new Map<string, number>()
    for (const p of bed.plants) if (p.dead) { const l = deathCauseLabel(p.death_cause); causes.set(l, (causes.get(l) ?? 0) + 1) }
    return <>
      <Head title={bed.name} onClose={() => go(HOME)} />
      <p className="lf-sum"><b className="lf-ok">{c.alive} alive</b>{c.dead > 0 && <b className="lf-no">{c.dead} dead</b>}{c.unsure > 0 && <b className="lf-hm">{c.unsure} not sure</b>}</p>
      {causes.size > 0 && <p className="lf-small">{[...causes].map(([l, n]) => `${l}: ${n}`).join(', ')}</p>}
      {planted && <p className="lf-small">Planted {readableDate(planted)}</p>}
      {bed.batch && kinds.length > 1 && <>
        <h3>Which ones lived together</h3>
        <div className="lf-list">{kinds.map(k => <div key={k.name} className="lf-line">{pic(k.kind, 36)}<b>{k.name}</b><span>{k.alive} of {k.total}</span></div>)}</div>
      </>}
      {lost.length > 0 && <button type="button" className="lf-big" onClick={() => placeBed(bed)}>Show where {bed.batch ? 'it stands' : 'they stand'}</button>}
      {c.total > c.dead && <button type="button" className={lost.length ? 'lf-soft' : 'lf-big'} onClick={() => startCount(bed)}>Count them now</button>}
      <div className="lf-pair">
        <button type="button" className="lf-soft" onClick={() => nav(bed.batch ? `/trees?batch=${encodeURIComponent(bed.batch)}` : bed.zoneId ? `/trees?zone=${bed.zoneId}` : '/trees')}>See every plant</button>
        {bed.batch && standing.length > 0 && <button type="button" className="lf-soft" onClick={() => startPlace({ what: 'planting', bed: bed.id, codes: standing.map(p => p.code), again: true })}>Move it</button>}
      </div>
    </>
  }

  function countPanel(): ReactNode {
    if (mode.at !== 'count') return null
    const p = bedOf(mode.bed)?.plants.find(q => q.code === mode.codes[mode.i])
    if (!p) {
      const n = (a: CountAnswer) => mode.seen.filter(s => s === a).length
      return <>
        <h2 className="lf-mid">{t('counted')}</h2>
        <p className="lf-sum lf-mid"><b className="lf-ok">{n('alive')} {t('alive')}</b><b className="lf-no">{n('dead')} {t('dead')}</b>{n('unsure') > 0 && <b className="lf-hm">{n('unsure')} {t('unsure')}</b>}</p>
        {next && <button type="button" className="lf-big" onClick={() => open({ is: 'next' })}>{t('nextJob')}<ArrowRight size={24} /></button>}
        <button type="button" className={next ? 'lf-plain' : 'lf-big'} onClick={() => go(HOME)}>{t('close')}</button>
      </>
    }
    if (mode.why) {
      return <>
        <h2 className="lf-mid">{t('why')}</h2>
        <div className="lf-three">{CAUSES.map(([key, Icon]) => <button key={key} type="button" className="lf-tile" disabled={busy} onClick={() => answer(1, 'dead', key)}><span className={`lf-cause lf-${key}`}><Icon size={26} /></span>{t(key as Word)}</button>)}</div>
        <button type="button" className="lf-plain" onClick={() => setMode({ ...mode, why: false })}><Undo2 size={18} />{t('back')}</button>
      </>
    }
    const left = mode.codes.length - mode.i, few = Math.min(AT_ONCE, left)
    return <>
      <div className="lf-mid"><h2>{t('ask')}</h2><p>{p.name}, <b className="lf-code">{p.code}</b></p></div>
      <div className="lf-two">
        <button type="button" className="lf-yes" disabled={busy} onClick={() => answer(1, 'alive')}>{pic(p.kind, 84)}{t('alive')}</button>
        <button type="button" className="lf-dead" disabled={busy} onClick={() => setMode({ ...mode, why: true })}>{pic(p.kind, 84, true)}{t('dead')}</button>
      </div>
      <div className="lf-two">
        <button type="button" className="lf-soft" disabled={busy} onClick={() => answer(1, 'unsure')}>{t('unsure')}</button>
        {few > 1 && <button type="button" className="lf-soft" disabled={busy} onClick={() => answer(few, 'alive')}>{t('nextFew', few)}</button>}
      </div>
    </>
  }

  function placePanel(): ReactNode {
    if (mode.at !== 'place') return null
    const { target, spot } = mode, rows = target.what === 'planting' && !target.again
    const plant = target.what === 'plant' ? beds.flatMap(b => b.plants).find(p => p.code === target.codes[target.i]) : null
    const name = target.what === 'planting' ? bedOf(target.bed)?.name : target.what === 'plant' ? `${plant?.name}, ${plant?.code}` : target.what === 'patch' ? 'the new patch' : `the ${target.what}`
    const first = !view!.land.shed && !view!.plants.some(isPlaced) && target.what !== 'shed'
    if (!spot) {
      return <>
        <h2>Where is {name}?</h2>
        <p>Tap the land. The far side is north, and the land shown is about {metres} metres across. It grows as you add to it.</p>
        {first && <><p>Nothing is on it yet. With the shed down first, you can see where everything else goes.</p><button type="button" className="lf-soft" onClick={() => startPlace({ what: 'shed' })}>Put the shed first</button></>}
      </>
    }
    return <>
      <h2>Does this look right?</h2>
      <p>Tap somewhere else to move it.</p>
      {rows && target.codes.length > 1 && <div className="lf-two">
        <Stepper label="In a row" value={String(mode.perRow)} less={mode.perRow > 1 ? () => setMode({ ...mode, perRow: mode.perRow - 1 }) : undefined} more={mode.perRow < target.codes.length ? () => setMode({ ...mode, perRow: mode.perRow + 1 }) : undefined} />
        <Stepper label="Metres apart" value={String(mode.apart)} less={mode.apart > 0.5 ? () => setMode({ ...mode, apart: mode.apart - 0.5 }) : undefined} more={mode.apart < 12 ? () => setMode({ ...mode, apart: mode.apart + 0.5 }) : undefined} />
      </div>}
      {target.what === 'planting' && target.codes.length > 1 && <button type="button" className="lf-soft" onClick={() => setMode({ ...mode, turn: (mode.turn + 15) % 180 })}><RotateCw size={18} />Turn the rows</button>}
      <button type="button" className="lf-big" disabled={busy} onClick={savePlace}><Check size={24} />{target.what === 'patch' ? 'Choose its plants' : 'It stands here'}</button>
    </>
  }

  function patchPanel(): ReactNode {
    if (mode.at !== 'patch') return null
    const n = Object.keys(mode.picks).length, plant = PATCH_PLANTS.find(p => p.key === mode.chosen)!
    const has = (l: string) => Object.values(mode.picks).some(k => PATCH_PLANTS.find(p => p.key === k)!.layer === l)
    return <>
      <div className="lf-layers">{([['tall', 'Tall'], ['mid', 'Middle'], ['low', 'Ground']] as const).map(([l, w]) => <span key={l} className={has(l) ? 'lf-on' : ''}>{w}</span>)}</div>
      <p className="lf-mid">{plant.layer === 'climb' && !mode.picks[0] ? 'Pepper needs a tree to climb. Plant the tall one first.' : plant.why}</p>
      <div className="lf-hand">{PATCH_PLANTS.map(p => <button key={p.key} type="button" className="lf-card" aria-pressed={p.key === mode.chosen} onClick={() => setMode({ ...mode, chosen: p.key })}>{pic(p.kind, 74)}{p.name}</button>)}</div>
      <label className="lf-date">Planted on<input type="date" max={today} value={mode.planted} onChange={e => setMode({ ...mode, planted: e.target.value })} /></label>
      <button type="button" className="lf-big" disabled={busy || !n} onClick={savePatch}>{n ? `Save ${n === 1 ? 'this plant' : `these ${n} plants`}` : 'Tap a glowing spot to plant'}</button>
      <p className="lf-small lf-mid">Save it once they are in the ground: each becomes a record.</p>
    </>
  }
}

const Close = ({ onClose }: { onClose(): void }) => <button type="button" className="lf-round" aria-label="Close" onClick={onClose}><X size={22} /></button>
const Head = ({ title, onClose }: { title: string; onClose(): void }) => <div className="lf-head"><h2>{title}</h2><Close onClose={onClose} /></div>

function Stepper({ label, value, less, more }: { label: string; value: string; less?: () => void; more?: () => void }) {
  return (
    <div className="lf-step" role="group" aria-label={label}>
      <small>{label}</small>
      <button type="button" className="lf-round" aria-label={`${label}: less`} disabled={!less} onClick={less}><Minus size={20} /></button>
      <b aria-live="polite">{value}</b>
      <button type="button" className="lf-round" aria-label={`${label}: more`} disabled={!more} onClick={more}><Plus size={20} /></button>
    </div>
  )
}

const WATER: Record<PondLevel, string> = { full: 'M6.5 16C11 42 20 48 36 48S61 42 65.5 16Z', half: 'M11 29C15 44 23 48 36 48S57 44 61 29Z', low: 'M19 40C23 46 28 48 36 48S49 46 53 40Z' }
const Level = ({ is }: { is: PondLevel }) => (
  <svg width="72" height="56" viewBox="0 0 72 56" aria-hidden="true"><path d="M3 10C8 44 18 52 36 52S64 44 69 10" fill="#b0633f" /><path d={WATER[is]} fill="#4fb3c4" /></svg>
)

const Hills = () => (
  <svg viewBox="0 0 390 520" preserveAspectRatio="xMidYMax slice">
    <path d="M0 170C40 120 78 116 116 150C160 96 214 92 252 142C294 108 340 112 390 150V520H0Z" fill="#b5d9de" />
    <path d="M0 250C54 196 104 204 146 236C196 188 262 196 300 236C336 214 366 216 390 226V520H0Z" fill="#97c9c6" />
    <path d="M0 336C60 286 116 292 170 322C226 280 300 286 390 330V520H0Z" fill="#76b5a4" />
    <path d="M0 424C84 376 156 386 214 412C274 380 336 384 390 404V520H0Z" fill="#579c82" />
  </svg>
)
