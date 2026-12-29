import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { createMemoryStore, getStore, resetStoreForTests } from './store'
import { createTree, createZone, getDashboardStats, getMapTrees, getTree, getTrees, getZones } from './farm'
import { markAlive, markDead } from './life'
import { getActivity } from './logs'

const errorOf = async (p: Promise<unknown>) => {
  try { await p } catch (e: any) { return e.response?.data?.error as string }
  throw new Error('expected a rejection')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 4, 20, 9) })
  resetStoreForTests(createMemoryStore())
})
afterEach(() => vi.useRealTimers())

describe('markDead', () => {
  it('keeps the tree, with a date and a cause, and logs it', async () => {
    await createTree({ tree_code: 'T-1', health_score: 6 })
    await markDead('t-1', { found_dead_on: '2027-05-18', death_cause: 'dried_out', notes: ' No mulch ' })
    expect(await getTree('T-1')).toMatchObject({
      life_state: 'dead', found_dead_on: '2027-05-18', death_cause: 'dried_out', health_score: 6,
    })
    expect((await getActivity('T-1')).find((l: any) => l.action_taken === 'marked_dead')).toMatchObject({ notes: 'Dried out. No mulch' })
  })

  it('takes today and "not sure" when nothing is given', async () => {
    await createTree({ tree_code: 'T-1' })
    expect(await markDead('T-1')).toMatchObject({ found_dead_on: '2027-05-20', death_cause: 'unknown' })
  })

  it('refuses an impossible date, an unknown cause and a second mark', async () => {
    await createTree({ tree_code: 'T-1', planting_date: '2026-06-10' })
    expect(await errorOf(markDead('T-1', { found_dead_on: '2027-05-21' }))).toBe('The date cannot be in the future')
    expect(await errorOf(markDead('T-1', { found_dead_on: '2026-06-09' }))).toBe('The date is before this tree was planted')
    expect(await errorOf(markDead('T-1', { found_dead_on: 'soon' }))).toBe('Enter the date as a day, month and year')
    expect(await errorOf(markDead('T-1', { death_cause: 'magic' }))).toBe('Unknown cause: magic')
    await markDead('T-1')
    expect(await errorOf(markDead('T-1'))).toBe('T-1 is already marked dead')
    expect(await errorOf(markDead('T-9'))).toBe('Tree not found')
  })

  it('leaves the tree alive when the log entry cannot be written', async () => {
    const base = createMemoryStore()
    resetStoreForTests(base)
    await createTree({ tree_code: 'T-1' })
    resetStoreForTests({ ...base, put: async (s, v) => {
      if (s === 'activity') throw new DOMException('full', 'QuotaExceededError')
      return base.put(s, v)
    } })
    expect(await errorOf(markDead('T-1'))).toMatch(/^Storage on this device is full/)
    expect((await base.get<any>('trees', 'T-1')).life_state).toBeUndefined()
  })

  it('can be taken back, and the log keeps both', async () => {
    await createTree({ tree_code: 'T-1' })
    expect(await errorOf(markAlive('T-1'))).toBe('T-1 is not marked dead')
    await markDead('T-1')
    expect(await markAlive('T-1')).toMatchObject({ life_state: 'alive', found_dead_on: null, death_cause: null })
    const log = (await (await getStore()).byTree<any>('activity', 'T-1')).map(l => l.action_taken)
    expect(log).toEqual(['tree_created', 'marked_dead', 'marked_alive'])
  })
})

describe('a dead tree elsewhere', () => {
  beforeEach(async () => {
    const zone = await createZone({ zone_code: 'TOP', zone_name: 'Top' })
    await createTree({ tree_code: 'A', zone_id: zone.id })
    await createTree({ tree_code: 'B', zone_id: zone.id, priority: 'urgent', action: 'treat' })
    await createTree({ tree_code: 'C', zone_id: zone.id, priority: 'urgent', action: 'cut' })
    await markDead('B')
    await markDead('C')
  })

  it('is counted apart from the living, except where it still has to be cut', async () => {
    expect((await getDashboardStats()).stats).toMatchObject({ total: 1, pending: 1, dead: 2, toCut: 1, urgent: 1 })
    expect((await getZones())[0]).toMatchObject({ total_trees: 1 })
    const urgent = await getTrees({ priority: 'urgent', needs_work: true })
    expect(urgent.trees.map((t: any) => t.tree_code)).toEqual(['C'])
  })

  it('stays in the list and on the map, marked dead', async () => {
    expect((await getTrees()).trees.map((t: any) => [t.tree_code, t.life_state])).toEqual([['A', 'alive'], ['B', 'dead'], ['C', 'dead']])
    expect((await getMapTrees()).map((t: any) => t.life_state)).toEqual(['alive', 'dead', 'dead'])
  })
})
