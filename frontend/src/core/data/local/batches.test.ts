import { describe, it, expect, beforeEach } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createMemoryStore, getStore, resetStoreForTests } from './store'
import { createSpecies, createTree, createZone, getTree, getTrees } from './farm'
import { createBatch, getBatches, previewBatch } from './batches'
import { markDead } from './life'
import { exportFarm, readFarmFile } from './farmFile'

const errorOf = async (p: Promise<unknown>) => {
  try { await p } catch (e: any) { return e.response?.data?.error as string }
  throw new Error('expected a rejection')
}
const batch = (over = {}) => createBatch({ batch: 'Cardamom 2026', code_prefix: 'card', count: '3', ...over })

describe.each([
  ['memory', () => resetStoreForTests(createMemoryStore())],
  ['indexeddb', () => { globalThis.indexedDB = new IDBFactory(); resetStoreForTests() }],
])('createBatch (%s)', (_kind, fresh) => {
  beforeEach(fresh)

  it('adds every plant with its own code, id and first log entry', async () => {
    const zone = await createZone({ zone_code: 'TOP', zone_name: 'Tabletop' })
    const cardamom = await createSpecies({ common_name: 'Cardamom' })
    const made = await batch({ count: '100', zone_id: String(zone.id), species_id: String(cardamom.id), planting_date: '2026-06-10' })
    expect(made).toEqual({ batch: 'Cardamom 2026', count: 100, first: 'CARD-001', last: 'CARD-100' })

    const store = await getStore()
    const trees = await store.all<any>('trees')
    expect(trees).toHaveLength(100)
    expect(new Set(trees.map(t => t.id)).size).toBe(100)
    expect(new Set(trees.map(t => t.uid)).size).toBe(100)
    expect(await getTree('CARD-057')).toMatchObject({
      batch: 'Cardamom 2026', planting_date: '2026-06-10', status: 'pending', action: 'pending', priority: 'medium',
      species: { common_name: 'Cardamom' }, land_zones: { zone_code: 'TOP' },
    })
    const log = await store.byTree<any>('activity', 'CARD-057')
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ action_taken: 'tree_created', new_status: 'pending' })
  })

  it('carries on after the highest code in use, and leaves later ids free', async () => {
    await createTree({ tree_code: 'CARD-007' })
    await createTree({ tree_code: 'CARDX-050' })
    expect(await previewBatch('CARD', 2)).toEqual({ first: 'CARD-008', last: 'CARD-009' })
    expect(await batch({ count: 2 })).toMatchObject({ first: 'CARD-008', last: 'CARD-009' })
    const next = await createTree({ tree_code: 'T-1' })
    const ids = (await (await getStore()).all<any>('trees')).map(t => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(next.id).toBe(Math.max(...ids))
  })
})

describe('batches', () => {
  beforeEach(() => resetStoreForTests(createMemoryStore()))

  it('refuses what it cannot make sense of, and adds nothing', async () => {
    expect(await errorOf(batch({ batch: ' ' }))).toBe('Give the batch a name')
    expect(await errorOf(batch({ code_prefix: '' }))).toBe('Enter a short code for the plants, such as CARD')
    expect(await errorOf(batch({ code_prefix: 'a/b' }))).toBe('The short code can only have letters, numbers and dashes')
    for (const count of ['', '0', '-2', '2.5', 'many']) {
      expect(await errorOf(batch({ count }))).toBe('Enter how many plants there are')
    }
    expect(await errorOf(batch({ count: 501 }))).toBe('Add at most 500 plants at a time')
    expect(await errorOf(batch({ zone_id: '9' }))).toBe('Zone not found')
    expect(await errorOf(batch({ species_id: '9' }))).toBe('Species not found')
    expect((await getTrees()).total).toBe(0)
  })

  it('adds nothing when the phone is full part way', async () => {
    const base = createMemoryStore()
    resetStoreForTests({ ...base, addAll: async () => { throw new DOMException('full', 'QuotaExceededError') } })
    expect(await errorOf(batch())).toBe('Storage on this device is full. Save your farm to a file, then remove some photos.')
    expect(await base.all('trees')).toEqual([])
  })

  it('counts alive and dead per batch, and leaves single trees out', async () => {
    await createTree({ tree_code: 'T-1' })
    await batch({ planting_date: '2026-06-10' })
    await batch({ batch: 'Pepper', code_prefix: 'PEP', count: 2 })
    await markDead('CARD-002', {})
    expect(await getBatches()).toEqual([
      { batch: 'Cardamom 2026', planting_date: '2026-06-10', total: 3, alive: 2, dead: 1 },
      { batch: 'Pepper', planting_date: null, total: 2, alive: 2, dead: 0 },
    ])
  })

  it('lets later plants join a batch, and then shows no single planting date', async () => {
    await batch({ planting_date: '2026-06-10' })
    await batch({ planting_date: '2026-07-01', count: 1 })
    expect(await getBatches()).toEqual([{ batch: 'Cardamom 2026', planting_date: null, total: 4, alive: 4, dead: 0 }])
  })

  it('filters the tree list by batch and by life', async () => {
    await createTree({ tree_code: 'T-1' })
    await batch()
    await markDead('CARD-001', {})
    const codes = async (p: object) => (await getTrees(p)).trees.map((t: any) => t.tree_code)
    expect(await codes({ batch: 'Cardamom 2026' })).toEqual(['CARD-001', 'CARD-002', 'CARD-003'])
    expect(await codes({ life: 'dead' })).toEqual(['CARD-001'])
    expect(await codes({ life: 'alive' })).toEqual(['CARD-002', 'CARD-003', 'T-1'])
  })

  it('comes back from a farm file with batches and dead marks', async () => {
    await batch()
    await markDead('CARD-003', { found_dead_on: '2026-11-01', death_cause: 'dried_out' })
    const { bytes } = await exportFarm()
    resetStoreForTests(createMemoryStore())
    await (await readFarmFile(bytes)).apply()
    expect((await getBatches())[0]).toMatchObject({ total: 3, alive: 2, dead: 1 })
    expect(await getTree('CARD-003')).toMatchObject({ life_state: 'dead', found_dead_on: '2026-11-01', death_cause: 'dried_out' })
  })
})
