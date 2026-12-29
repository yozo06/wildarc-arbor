import { getStore, newUid, type LocalStore } from './store'
import { fail, rethrowStorageFull } from './errors'
import { checkChoices, coerceTreeInput, isDead } from './farm'

// A batch is a set of the same plant added in one go. There is no batch record: every tree carries its batch's
// name, so a batch lives in the farm file without a new list for older versions of Arbor to trip over.

type Row = Record<string, any>

export const MAX_BATCH = 500
/** What each tree in a batch may be given. The rest (health, height, position) belongs to one tree at a time. */
const SHARED_FIELDS = ['species_id', 'zone_id', 'planting_date', 'action', 'priority', 'action_notes']

export interface BatchInput {
  batch: string
  code_prefix: string
  count: number | string
  species_id?: number | string
  zone_id?: number | string
  planting_date?: string
  action?: string
  priority?: string
  action_notes?: string
}

export interface BatchSummary {
  batch: string
  /** The day they were planted, when the whole batch shares one. */
  planting_date: string | null
  total: number
  alive: number
  dead: number
}

/** Codes end up in web addresses and on tags, so a prefix is letters and digits, with single dashes between. */
function cleanPrefix(raw: unknown): string {
  const prefix = String(raw ?? '').trim().toUpperCase().replace(/-+$/, '')
  if (!prefix) fail(400, 'Enter a short code for the plants, such as CARD')
  if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(prefix)) fail(400, 'The short code can only have letters, numbers and dashes')
  return prefix
}

function cleanCount(raw: unknown): number {
  const n = raw === '' || raw == null ? NaN : Number(raw)
  if (!Number.isInteger(n) || n < 1) fail(400, 'Enter how many plants there are')
  if (n > MAX_BATCH) fail(400, `Add at most ${MAX_BATCH} plants at a time`)
  return n
}

/** The next run of codes for a prefix, after the highest one in use: CARD-001 to CARD-100, then CARD-101. */
async function codesFor(store: LocalStore, prefix: string, count: number): Promise<string[]> {
  const lead = `${prefix}-`
  const highest = (await store.all<Row>('trees'))
    .map(t => String(t.tree_code))
    .filter(c => c.startsWith(lead) && /^\d+$/.test(c.slice(lead.length)))
    .reduce((max, c) => Math.max(max, Number(c.slice(lead.length))), 0)
  return Array.from({ length: count }, (_, i) => lead + String(highest + 1 + i).padStart(3, '0'))
}

/** The first and last code a batch would get, so tags can be written before it is saved. */
export async function previewBatch(code_prefix: string, count: number | string) {
  const codes = await codesFor(await getStore(), cleanPrefix(code_prefix), cleanCount(count))
  return { first: codes[0], last: codes[codes.length - 1] }
}

/** Adds every plant of a batch, each with its own code and first log entry, or none of them. */
export async function createBatch(data: BatchInput) {
  const store = await getStore()
  const batch = String(data?.batch ?? '').trim()
  if (!batch) fail(400, 'Give the batch a name')
  const prefix = cleanPrefix(data.code_prefix)
  const count = cleanCount(data.count)
  const picked: Row = {}
  for (const f of SHARED_FIELDS) if (data[f as keyof BatchInput] !== undefined) picked[f] = data[f as keyof BatchInput]
  const shared = coerceTreeInput(picked)
  checkChoices(shared)
  if (shared.species_id != null && !(await store.get('species', shared.species_id))) fail(400, 'Species not found')
  if (shared.zone_id != null && !(await store.get('zones', shared.zone_id))) fail(400, 'Zone not found')

  const codes = await codesFor(store, prefix, count)
  const treeId = await store.nextId('trees', count)
  const logId = await store.nextId('activity', count)
  const stamp = new Date().toISOString()
  const trees = codes.map((tree_code, i) => ({
    status: 'pending', action: 'pending', priority: 'medium', ...shared, tree_code, batch, id: treeId + i, uid: newUid(),
    added_by: 1, created_at: stamp, updated_at: stamp, completed_at: null,
  }))
  const activity = codes.map((tree_code, i) => ({
    id: logId + i, uid: newUid(), tree_code, action_taken: 'tree_created', previous_status: null, new_status: 'pending',
    notes: null, logged_at: stamp, logged_by: 1,
  }))
  try {
    await store.addAll({ trees, activity })
  } catch (err) {
    rethrowStorageFull(err)
  }
  return { batch, count, first: codes[0], last: codes[codes.length - 1] }
}

export interface MixedPlant { common_name: string; scientific_name?: string | null; x: number; y: number }

/** A planting of several kinds together, each plant at its own place. Kinds new to the farm are added to its list. */
export async function createMixedBatch(data: { batch: string; planting_date?: string | null; plants: MixedPlant[] }) {
  const store = await getStore()
  const batch = String(data?.batch ?? '').trim()
  if (!batch) fail(400, 'Give the patch a name')
  if (!data.plants?.length) fail(400, 'Choose at least one plant')
  if (data.plants.length > MAX_BATCH) fail(400, `Add at most ${MAX_BATCH} plants at a time`)
  if (data.plants.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) fail(400, 'Tap the land to choose a place')

  const known = new Map((await store.all<Row>('species')).map(s => [String(s.common_name).trim().toLowerCase(), s.id as number]))
  const fresh = [...new Map(data.plants.map(p => [p.common_name.trim().toLowerCase(), p])).entries()].filter(([k]) => !known.has(k))
  const species: Row[] = []
  if (fresh.length) {
    const first = await store.nextId('species', fresh.length)
    fresh.forEach(([key, p], i) => {
      known.set(key, first + i)
      species.push({ id: first + i, uid: newUid(), common_name: p.common_name.trim(), scientific_name: p.scientific_name || null, description: null, fun_fact: null })
    })
  }
  const codes = await codesFor(store, 'PATCH', data.plants.length)
  const treeId = await store.nextId('trees', codes.length), logId = await store.nextId('activity', codes.length)
  const stamp = new Date().toISOString()
  const trees = data.plants.map((p, i) => ({
    status: 'pending', action: 'pending', priority: 'medium', species_id: known.get(p.common_name.trim().toLowerCase()), zone_id: null,
    planting_date: data.planting_date || null, coord_x: p.x, coord_y: p.y, tree_code: codes[i], batch, id: treeId + i,
    uid: newUid(), added_by: 1, created_at: stamp, updated_at: stamp, completed_at: null,
  }))
  const activity = codes.map((tree_code, i) => ({
    id: logId + i, uid: newUid(), tree_code, action_taken: 'tree_created', previous_status: null, new_status: 'pending',
    notes: null, logged_at: stamp, logged_by: 1,
  }))
  try {
    await store.addAll({ species, trees, activity })
  } catch (err) {
    rethrowStorageFull(err)
  }
  return { batch, count: codes.length, first: codes[0], last: codes[codes.length - 1] }
}

/** Every batch on the farm with how many of its plants are alive and dead, by name. */
export async function getBatches(): Promise<BatchSummary[]> {
  const byName = new Map<string, Row[]>()
  for (const t of await (await getStore()).all<Row>('trees')) {
    if (!t.batch) continue
    byName.set(t.batch, [...(byName.get(t.batch) ?? []), t])
  }
  return [...byName].map(([batch, trees]) => {
    const dead = trees.filter(isDead).length
    const days = new Set(trees.map(t => t.planting_date ?? null))
    return { batch, planting_date: days.size === 1 ? [...days][0] : null, total: trees.length, alive: trees.length - dead, dead }
  }).sort((a, b) => a.batch.localeCompare(b.batch))
}
