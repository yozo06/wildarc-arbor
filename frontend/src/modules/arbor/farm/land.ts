import { KINDS, type Kind } from './kinds'
import { isPlaced, type Bed } from './beds'
import type { FarmView, LandZone, Spot } from '../../../core/data/local/farmView'

// Where everything stands. Records keep places in metres (coord_x to the east, coord_y to the north), the same
// numbers the Land Map uses. This file turns them into the small island on the screen and back again.

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/** Free ground kept round everything, so there is always room to plant the next thing. */
const EDGE = 6
/** The land is never drawn smaller than this, in metres. */
const SMALLEST = 40
/** The longer side of the island, in drawing units. */
const ISLAND = 14

/** The land as far as anything is known to stand on it. It grows as things are placed. */
export function landBounds(view: Pick<FarmView, 'plants' | 'zones' | 'land'>, also: Spot[] = []): Bounds {
  const pts: Spot[] = [...also]
  for (const p of view.plants) if (isPlaced(p)) pts.push({ x: p.x!, y: p.y! })
  for (const z of view.zones) pts.push(...(z.boundary ?? []))
  const { shed, pond } = view.land
  if (shed) pts.push({ x: shed.x - 3, y: shed.y - 3 }, { x: shed.x + 3, y: shed.y + 3 })
  if (pond) pts.push({ x: pond.x - 3, y: pond.y - 2 }, { x: pond.x + 3, y: pond.y + 2 })
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const side = (v: number[]): [number, number] => {
    if (!v.length) return [-SMALLEST / 2, SMALLEST / 2]
    let lo = Infinity, hi = -Infinity
    for (const n of v) { if (n < lo) lo = n; if (n > hi) hi = n }
    const spare = Math.max(0, SMALLEST - (hi - lo) - EDGE * 2) / 2
    return [lo - EDGE - spare, hi + EDGE + spare]
  }
  const [minX, maxX] = side(xs), [minY, maxY] = side(ys)
  return { minX, minY, maxX, maxY }
}

/** Turns metres on the land into the drawing's units, and back. North is away from the viewer. */
export interface Frame { k: number; halfW: number; halfD: number; toDrawing(x: number, y: number): [number, number]; toLand(X: number, Z: number): Spot }

export function frameOf(b: Bounds): Frame {
  const w = b.maxX - b.minX, d = b.maxY - b.minY, k = ISLAND / Math.max(w, d)
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2
  return {
    k, halfW: (w * k) / 2, halfD: (d * k) / 2,
    toDrawing: (x, y) => [(x - cx) * k, -(y - cy) * k],
    toLand: (X, Z) => ({ x: Math.round((X / k + cx) * 10) / 10, y: Math.round((-Z / k + cy) * 10) / 10 }),
  }
}

/** Rows of plants round a middle point, walked up one row and down the next so a count never doubles back. */
export function rowsAt(middle: Spot, n: number, perRow: number, apart: number, turn = 0): Spot[] {
  const rows = Math.ceil(n / perRow), wide = Math.min(n, perRow), a = (turn * Math.PI) / 180
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / perRow), c = r % 2 ? perRow - 1 - (i % perRow) : i % perRow
    const u = (c - (wide - 1) / 2) * apart, v = ((rows - 1) / 2 - r) * apart
    return round({ x: middle.x + u * Math.cos(a) - v * Math.sin(a), y: middle.y + u * Math.sin(a) + v * Math.cos(a) })
  })
}

/** The same planting somewhere else: every plant keeps its place among the others. */
export function movedTo(middle: Spot, places: Spot[], turn = 0): Spot[] {
  const c = middleOf(places), a = (turn * Math.PI) / 180
  return places.map(p => {
    const u = p.x - c.x, v = p.y - c.y
    return round({ x: middle.x + u * Math.cos(a) - v * Math.sin(a), y: middle.y + u * Math.sin(a) + v * Math.cos(a) })
  })
}

export function middleOf(places: Spot[]): Spot {
  const n = places.length || 1
  return { x: places.reduce((s, p) => s + p.x, 0) / n, y: places.reduce((s, p) => s + p.y, 0) / n }
}

const round = (p: Spot): Spot => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })

// ---------- the drawing ----------

export interface DrawnPlant { code: string; bed: string; kind: Kind; x: number; z: number; /** height in drawing units */ h: number; dead: boolean }
export interface DrawnBed { id: string; x: number; z: number; top: number; placed: boolean; r: number }
/** Bare soil under a planting: a box of ground, turned with its rows. */
export interface Soil { x: number; z: number; w: number; d: number; turn: number }

export interface Picture {
  frame: Frame
  plants: DrawnPlant[]
  beds: DrawnBed[]
  soils: Soil[]
  zones: { id: number; points: [number, number][] }[]
  shed: { x: number; z: number; s: number } | null
  pond: { x: number; z: number; s: number } | null
  /** The bench in front of the land, where plantings wait until someone says where they stand. Its depth, or 0. */
  bench: number
}

/** Beyond this many, plants are thinned out evenly in the picture. The records are never thinned. */
export const MOST_DRAWN = 1200
const BENCH = 2.1
const ON_BENCH = 12

export interface Draft { places: Map<string, Spot>; /** The plant being looked at, which is always drawn. */ focus?: string | null; land?: Partial<FarmView['land']>; also?: Spot[] }

export function drawFarm(view: FarmView, beds: Bed[], draft?: Draft): Picture {
  const land = { ...view.land, ...draft?.land }
  const placeOf = (p: { code: string; x: number | null; y: number | null }): Spot | null =>
    draft?.places.get(p.code) ?? (isPlaced(p) ? { x: p.x!, y: p.y! } : null)
  // While something is being placed the land stays still under the finger; it grows once the place is saved.
  const frame = frameOf(landBounds(view, draft?.also))
  const living = view.plants.length, skip = Math.max(1, Math.ceil(living / MOST_DRAWN))
  const waiting = beds.filter(b => b.plants.some(p => !p.dead && !placeOf(p)))
  const bench = waiting.length ? BENCH : 0
  const step = Math.min(2.6, (frame.halfW * 2) / Math.max(1, waiting.length))

  const plants: DrawnPlant[] = [], drawnBeds: DrawnBed[] = [], soils: Soil[] = []
  for (const bed of beds) {
    const standing = bed.plants.map(p => ({ p, at: placeOf(p) })).filter((q): q is { p: typeof q.p; at: Spot } => !!q.at)
    const lost = waiting.includes(bed) ? bed.plants.filter(p => !placeOf(p)) : []
    const gap = typicalGap(standing.map(q => q.at))
    // Different plants stand close on purpose, one above the other, so only a planting of one kind is held to its gaps.
    const room = bed.plants.some(p => p.kind !== bed.plants[0].kind) ? Infinity : gap
    let top = 0
    standing.forEach(({ p, at }, i) => {
      if (i % skip && p.code !== draft?.focus) return
      const [x, z] = frame.toDrawing(at.x, at.y), h = drawnHeight(p.kind, p.height, frame.k, room)
      top = Math.max(top, h)
      plants.push({ code: p.code, bed: bed.id, kind: p.kind, x, z, h, dead: p.dead })
    })
    if (standing.length) {
      const c = middleOf(standing.map(q => q.at)), [x, z] = frame.toDrawing(c.x, c.y)
      const r = Math.max(0.5, ...standing.map(q => Math.hypot(q.at.x - c.x, q.at.y - c.y) * frame.k))
      drawnBeds.push({ id: bed.id, x, z, top, placed: true, r })
      if (bed.batch) soils.push(soilUnder(standing.map(q => frame.toDrawing(q.at.x, q.at.y)), Math.min(gap * frame.k, 1.2)))
    }
    if (lost.length) {
      const i = waiting.indexOf(bed), cx = (i - (waiting.length - 1) / 2) * step, cz = frame.halfD + BENCH / 2 + 0.1
      // The bench holds a dozen at a time, and turns to the dozen being counted.
      const from = Math.floor(Math.max(0, lost.findIndex(p => p.code === draft?.focus)) / ON_BENCH) * ON_BENCH
      const shown = lost.slice(from, from + ON_BENCH), cols = Math.ceil(Math.sqrt(shown.length * 1.8)), s = Math.min(0.42, (step - 0.3) / cols)
      shown.forEach((p, n) => plants.push({
        code: p.code, bed: bed.id, kind: p.kind, h: Math.min(0.75, s * 1.7), dead: p.dead,
        x: cx + ((n % cols) - (Math.min(cols, shown.length) - 1) / 2) * s,
        z: cz + (Math.floor(n / cols) - (Math.ceil(shown.length / cols) - 1) / 2) * s,
      }))
      if (!standing.length) drawnBeds.push({ id: bed.id, x: cx, z: cz, top: 0.7, placed: false, r: 0.8 })
    }
  }

  const mark = (s?: Spot | null) => {
    if (!s) return null
    const [x, z] = frame.toDrawing(s.x, s.y)
    return { x, z, s: Math.max(0.42, frame.k * 3) }
  }
  return {
    frame, plants, beds: drawnBeds, soils, bench, shed: mark(land.shed), pond: mark(land.pond),
    zones: view.zones.filter((z): z is LandZone & { boundary: Spot[] } => (z.boundary?.length ?? 0) > 2)
      .map(z => ({ id: z.id, points: z.boundary.map(p => frame.toDrawing(p.x, p.y)) })),
  }
}

/** The usual distance from a plant to its nearest neighbour, in metres. */
export function typicalGap(places: Spot[]): number {
  if (places.length < 2) return 10
  const stride = Math.max(1, Math.floor(places.length / 60)), near: number[] = []
  for (let i = 0; i < places.length; i += stride) {
    let best = Infinity
    for (let j = 0; j < places.length; j++) if (j !== i) best = Math.min(best, Math.hypot(places[i].x - places[j].x, places[i].y - places[j].y))
    near.push(best)
  }
  return near.sort((a, b) => a - b)[Math.floor(near.length / 2)] || 0.5
}

const TALL: Kind[] = ['pepper', 'palm', 'slim', 'broadleaf']
const GROUND: Kind[] = ['pineapple', 'clump', 'cover']

/** Real height, drawn a little large so it can be seen, but not so large that neighbours of one kind merge. */
function drawnHeight(kind: Kind, height: number | null, k: number, gap: number): number {
  const real = Math.min(18, height && height > 0 ? height : KINDS[kind].height)
  const least = GROUND.includes(kind) ? 0.13 : 0.34
  return Math.min(Math.max(0.3, gap * k * (TALL.includes(kind) ? 2.4 : 1.5)), Math.max(least, real * k * 1.6))
}

/** The smallest turned box of ground that holds a planting: tries each quarter of 15 degrees and keeps the tightest. */
function soilUnder(pts: [number, number][], pad: number): Soil {
  let best: Soil | null = null
  for (let deg = 0; deg < 90; deg += 15) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const [x, z] of pts) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v) }
    const w = u1 - u0 + pad, d = v1 - v0 + pad, u = (u0 + u1) / 2, v = (v0 + v1) / 2
    if (!best || w * d < best.w * best.d - 1e-6) best = { x: u * c - v * s, z: u * s + v * c, w, d, turn: a }
  }
  return best!
}
