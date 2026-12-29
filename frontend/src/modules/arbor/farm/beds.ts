import { kindOf, KINDS, type Kind } from './kinds'
import type { FarmRow, FarmView } from '../../../core/data/local/farmView'

// Turns the farm's records into beds. A planting (batch) is one bed; trees outside a batch are grouped by zone.
// Nothing here is kept: the farm is worked out from the records every time, so it is never out of step with them.

export interface Plant extends FarmRow { kind: Kind }

export interface Bed {
  id: string
  name: string
  batch: string | null
  zoneId: number | null
  plants: Plant[]
}

export interface Tally { total: number; alive: number; dead: number; unsure: number }

/** A living plant is counted again after this many days: about once a season. */
export const COUNT_EVERY_DAYS = 90
export const POND_EVERY_DAYS = 7

export function makeBeds(view: FarmView): Bed[] {
  const beds = new Map<string, Bed>()
  for (const row of view.plants) {
    const zone = view.zones.find(z => z.id === row.zone_id)
    const id = row.batch ? `b:${row.batch}` : zone ? `z:${zone.id}` : 'none'
    if (!beds.has(id)) {
      beds.set(id, {
        id, name: row.batch || zone?.zone_name || 'Other plants', batch: row.batch,
        zoneId: row.batch ? null : zone?.id ?? null, plants: [],
      })
    }
    beds.get(id)!.plants.push({ ...row, kind: kindOf(row.common_name ?? `${row.name} ${row.batch ?? ''}`, row.scientific_name) })
  }
  return [...beds.values()]
}

export function tally(plants: Plant[]): Tally {
  const dead = plants.filter(p => p.dead).length
  const unsure = plants.filter(p => !p.dead && p.count_result === 'unsure').length
  return { total: plants.length, dead, unsure, alive: plants.length - dead - unsure }
}

/** The kind most of a bed's plants have. */
export function mainKind(plants: Plant[]): Kind {
  const n = new Map<Kind, number>()
  for (const p of plants) n.set(p.kind, (n.get(p.kind) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'broadleaf'
}

/** How many of each plant are alive, most planted first: which neighbours lived. */
export function byPlant(plants: Plant[]): { name: string; kind: Kind; alive: number; total: number }[] {
  const rows = new Map<string, { name: string; kind: Kind; alive: number; total: number }>()
  for (const p of plants) {
    const name = p.common_name ?? 'Unnamed plant'
    const row = rows.get(name) ?? { name, kind: p.kind, alive: 0, total: 0 }
    row.total++
    if (!p.dead) row.alive++
    rows.set(name, row)
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}

export const isPlaced = (p: { x: number | null; y: number | null }): boolean => p.x !== null && p.y !== null

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from.slice(0, 10))) / 86400000)

export const countIsDue = (p: Plant, today: string): boolean =>
  !p.dead && (!p.counted_on || daysBetween(p.counted_on, today) >= COUNT_EVERY_DAYS)

/** Who to look at when a count starts: those due, else those nobody was sure of, else every living plant. */
export function toCount(bed: Bed, today: string): Plant[] {
  const living = bed.plants.filter(p => !p.dead)
  const due = living.filter(p => countIsDue(p, today))
  if (due.length) return due
  const unsure = living.filter(p => p.count_result === 'unsure')
  return unsure.length ? unsure : living
}

// ---------- jobs ----------

const WORK = ['cut', 'trim', 'treat', 'replant'] as const
export type Work = typeof WORK[number]

export type Job =
  | { id: string; type: 'add' }
  | { id: string; type: 'place'; bed: Bed; plants: Plant[] }
  | { id: string; type: 'count'; bed: Bed; plants: Plant[] }
  /** One kind of work across the whole farm. The bed is where it starts. */
  | { id: string; type: 'work'; work: Work; bed: Bed; plants: Plant[]; urgent: boolean }
  | { id: string; type: 'pond' }

/** Work still to do on a plant. A dead one only ever needs cutting down. */
export function workOn(p: Plant): Work | null {
  const work = WORK.find(w => w === p.action)
  if (!work || p.status === 'completed' || (p.dead && work !== 'cut')) return null
  return work
}

/** Everything the farm is waiting for, the next job first. */
export function findJobs(view: FarmView, beds: Bed[], today: string): Job[] {
  if (!view.plants.length) return [{ id: 'add', type: 'add' }]
  const quick: Job[] = [], slow: Job[] = [], count: Job[] = [], urgent: Job[] = [], work: Job[] = [], pond: Job[] = []
  for (const bed of beds) {
    const lost = bed.plants.filter(p => !p.dead && !isPlaced(p))
    // A planting is placed whole with one tap, and everything else is easier to find after it. Loose trees are placed one by one, so they wait their turn.
    if (lost.length) (bed.batch ? quick : slow).push({ id: `place:${bed.id}`, type: 'place', bed, plants: lost })
    // Only plantings ask to be counted. Loose trees can be, from their own sheet.
    const due = bed.batch ? bed.plants.filter(p => countIsDue(p, today)) : []
    if (due.length) count.push({ id: `count:${bed.id}`, type: 'count', bed, plants: due })
  }
  for (const w of WORK) {
    const hurried = (p: Plant) => p.priority === 'urgent'
    const plants = beds.flatMap(b => b.plants).filter(p => workOn(p) === w).sort((a, b) => Number(hurried(b)) - Number(hurried(a)))
    if (!plants.length) continue
    const bed = beds.find(b => b.plants.includes(plants[0]))!
    ;(hurried(plants[0]) ? urgent : work).push({ id: `work:${w}`, type: 'work', work: w, bed, plants, urgent: hurried(plants[0]) })
  }
  const last = view.pondChecks[view.pondChecks.length - 1]
  if (view.land.pond && (!last || daysBetween(last.on, today) >= POND_EVERY_DAYS)) pond.push({ id: 'pond', type: 'pond' })
  return [...quick, ...urgent, ...count, ...work, ...pond, ...slow]
}

export const suggestedGap = (plants: Plant[]): number => KINDS[mainKind(plants)].apart
