import { getStore, readMeta, writeMeta } from './store'
import { fail, rethrowStorageFull } from './errors'
import { findTree, isDead } from './farm'
import { localDate } from '../../dates'

// What the farm screen draws: every plant with where it stands, the zones, and the few landmarks that are not
// plants. Places are metres, coord_x to the east and coord_y to the north, as on the Land Map.

type Row = Record<string, any>

export interface Spot { x: number; y: number }

export interface FarmRow {
  code: string
  name: string
  common_name: string | null
  scientific_name: string | null
  batch: string | null
  zone_id: number | null
  x: number | null
  y: number | null
  height: number | null
  dead: boolean
  death_cause: string | null
  counted_on: string | null
  count_result: 'alive' | 'unsure' | null
  action: string | null
  status: string | null
  priority: string | null
  notes: string | null
  planted: string | null
}

export interface LandZone { id: number; zone_name: string; boundary: Spot[] | null }

export type PondLevel = 'full' | 'half' | 'low'
export const POND_LEVELS: PondLevel[] = ['full', 'half', 'low']
export interface PondCheck { on: string; level: PondLevel }

export interface Land { shed: Spot | null; pond: Spot | null }

export interface FarmView {
  name: string | null
  plants: FarmRow[]
  zones: LandZone[]
  land: Land
  /** Oldest first. */
  pondChecks: PondCheck[]
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const spot = (v: any): Spot | null => {
  const x = num(Array.isArray(v) ? v[0] : v?.x), y = num(Array.isArray(v) ? v[1] : v?.y)
  return x === null || y === null ? null : { x, y }
}

function outline(raw: unknown): Spot[] | null {
  let v = raw
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { return null } }
  if (!Array.isArray(v) || v.length < 3) return null
  const pts = v.map(spot)
  return pts.every(Boolean) ? (pts as Spot[]) : null
}

/** Landmarks and pond checks as a farm file or the phone holds them, with anything unreadable left out. */
export const cleanLand = (v: any): Land => ({ shed: spot(v?.shed), pond: spot(v?.pond) })
export const cleanPondChecks = (v: unknown): PondCheck[] => (Array.isArray(v) ? v : [])
  .filter(c => typeof c?.on === 'string' && POND_LEVELS.includes(c?.level))
  .map(c => ({ on: c.on, level: c.level }))

export async function getFarmView(): Promise<FarmView> {
  const store = await getStore()
  const [trees, species, zones, name, land, checks] = await Promise.all([
    store.all<Row>('trees'), store.all<Row>('species'), store.all<Row>('zones'),
    readMeta<string>('farmName'), readMeta('land'), readMeta('pondChecks'),
  ])
  const kinds = new Map(species.map(s => [s.id, s]))
  return {
    name: name ?? null,
    plants: trees.sort((a, b) => String(a.tree_code).localeCompare(String(b.tree_code), 'en', { numeric: true })).map(t => {
      const s = kinds.get(t.species_id)
      const x = num(t.coord_x), y = num(t.coord_y)
      return {
        code: t.tree_code, name: t.custom_common_name || s?.common_name || t.tree_code,
        common_name: s?.common_name ?? null, scientific_name: s?.scientific_name ?? null,
        batch: t.batch ?? null, zone_id: t.zone_id ?? null,
        x: y === null ? null : x, y: x === null ? null : y, height: num(t.height_m),
        dead: isDead(t), death_cause: t.death_cause ?? null, counted_on: t.counted_on ?? null, count_result: t.count_result ?? null,
        action: t.action ?? null, status: t.status ?? null, priority: t.priority ?? null,
        notes: t.action_notes ?? null, planted: t.planting_date ?? null,
      }
    }),
    zones: zones.map(z => ({ id: z.id, zone_name: z.zone_name, boundary: outline(z.boundary_coords) })),
    land: cleanLand(land),
    pondChecks: cleanPondChecks(checks),
  }
}

/** Says where plants stand, all of them or none. */
export async function placePlants(places: { code: string; x: number; y: number }[]) {
  const store = await getStore()
  const stamp = new Date().toISOString()
  const trees: Row[] = []
  for (const { code, x, y } of places) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) fail(400, 'Tap the land to choose a place')
    trees.push({ ...(await findTree(store, code)), coord_x: x, coord_y: y, updated_at: stamp })
  }
  try {
    await store.putAll({ trees })
  } catch (err) {
    rethrowStorageFull(err)
  }
  return { placed: trees.length }
}

/** Puts the shed or the pond on the land, moves it, or takes it off with null. */
export async function setLandmark(which: keyof Land, at: Spot | null) {
  const land = { ...cleanLand(await readMeta('land')), [which]: at }
  await writeMeta('land', land)
  return land
}

/** Keeps one look at the pond a day; a second look the same day replaces the first. */
export async function checkPond(level: PondLevel, on = localDate()) {
  if (!POND_LEVELS.includes(level)) fail(400, `Unknown water level: ${level}`)
  const checks = cleanPondChecks(await readMeta('pondChecks')).filter(c => c.on !== on)
  checks.push({ on, level })
  checks.sort((a, b) => a.on.localeCompare(b.on))
  await writeMeta('pondChecks', checks)
  return checks
}
