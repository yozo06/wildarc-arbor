import { getStore, type LocalStore } from './store'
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
