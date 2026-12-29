import { getStore, newUid, type LocalStore } from './store'
import { fail, rethrowStorageFull } from './errors'
import { findTree, logActivity } from './farm'
import { DEATH_CAUSES, deathCauseLabel } from '../../constants/deathCauses'
import { localDate } from '../../dates'

// Whether a tree is alive. A tree with no life_state is alive, which is how every farm saved before this
// existed reads. A dead tree keeps its record and its history; deleting is only for entries made by mistake.

type Row = Record<string, any>

/** Saves the tree and its log entry together, or neither. */
async function saveWithLog(store: LocalStore, before: Row, after: Row, entry: Row): Promise<Row> {
  try {
    await store.put('trees', after)
    await logActivity(store, { tree_code: before.tree_code, ...entry })
  } catch (err) {
    await store.put('trees', before).catch(() => {})
    rethrowStorageFull(err)
  }
  return after
}

export async function markDead(code: string, data: { found_dead_on?: string; death_cause?: string; notes?: string } = {}) {
  const store = await getStore()
  const tree = await findTree(store, code)
  if (tree.life_state === 'dead') fail(409, `${tree.tree_code} is already marked dead`)
  const day = data.found_dead_on || localDate()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) fail(400, 'Enter the date as a day, month and year')
  if (day > localDate()) fail(400, 'The date cannot be in the future')
  if (tree.planting_date && day < String(tree.planting_date).slice(0, 10)) fail(400, 'The date is before this tree was planted')
  const cause = data.death_cause || 'unknown'
  if (!DEATH_CAUSES.some(c => c.key === cause)) fail(400, `Unknown cause: ${cause}`)
  const notes = [deathCauseLabel(cause), data.notes?.trim()].filter(Boolean).join('. ')
  return saveWithLog(store, tree, {
    ...tree, life_state: 'dead', found_dead_on: day, death_cause: cause, updated_at: new Date().toISOString(),
  }, { action_taken: 'marked_dead', notes })
}

/** Takes a dead mark back off. The log keeps both entries. */
export async function markAlive(code: string) {
  const store = await getStore()
  const tree = await findTree(store, code)
  if (tree.life_state !== 'dead') fail(409, `${tree.tree_code} is not marked dead`)
  return saveWithLog(store, tree, {
    ...tree, life_state: 'alive', found_dead_on: null, death_cause: null, updated_at: new Date().toISOString(),
  }, { action_taken: 'marked_alive' })
}

// ---------- counting ----------

export type CountAnswer = 'alive' | 'unsure' | 'dead'
/** What a count changes on a tree. Undo puts exactly these back and leaves the rest of the record alone. */
const COUNTED_FIELDS = ['life_state', 'found_dead_on', 'death_cause', 'counted_on', 'count_result'] as const

export interface CountUndo { before: Row[]; logged: number[] }

/**
 * Records what someone saw when they looked at some plants, and the day they looked. Saved for all of them or
 * none. Gives back what is needed to undo it.
 */
export async function countPlants(codes: string[], answer: CountAnswer, death_cause = 'unknown'): Promise<CountUndo> {
  const store = await getStore()
  if (answer === 'dead' && !DEATH_CAUSES.some(c => c.key === death_cause)) fail(400, `Unknown cause: ${death_cause}`)
  const day = localDate(), stamp = new Date().toISOString()
  const before: Row[] = [], trees: Row[] = [], activity: Row[] = []
  for (const code of codes) {
    const tree = await findTree(store, code)
    before.push(Object.fromEntries([['tree_code', tree.tree_code], ...COUNTED_FIELDS.map(f => [f, tree[f]])]))
    trees.push({
      ...tree, counted_on: day, updated_at: stamp,
      ...(answer === 'dead'
        ? { life_state: 'dead', found_dead_on: day, death_cause, count_result: null }
        : { life_state: 'alive', found_dead_on: null, death_cause: null, count_result: answer }),
    })
    activity.push({
      tree_code: tree.tree_code, previous_status: null, new_status: null, logged_at: stamp, logged_by: 1, uid: newUid(),
      action_taken: answer === 'dead' ? 'marked_dead' : answer === 'alive' ? 'counted_alive' : 'counted_unsure',
      notes: answer === 'dead' ? deathCauseLabel(death_cause) : null,
    })
  }
  if (!trees.length) return { before, logged: [] }
  const first = await store.nextId('activity', activity.length)
  activity.forEach((row, i) => { row.id = first + i })
  try {
    await store.putAll({ trees, activity })
  } catch (err) {
    rethrowStorageFull(err)
  }
  return { before, logged: activity.map(r => r.id) }
}

/** Takes the last answer back, with its log entries, as if the button had not been pressed. */
export async function undoCount({ before, logged }: CountUndo): Promise<void> {
  const store = await getStore()
  const trees: Row[] = []
  for (const old of before) {
    const tree: Row = { ...(await findTree(store, old.tree_code)), updated_at: new Date().toISOString() }
    for (const f of COUNTED_FIELDS) {
      if (old[f] === undefined) delete tree[f]
      else tree[f] = old[f]
    }
    trees.push(tree)
  }
  await store.putAll({ trees })
  for (const id of logged) await store.remove('activity', id)
}
