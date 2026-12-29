import { beforeEach, describe, expect, it } from 'vitest'
import { createMemoryStore, getStore, resetStoreForTests } from './store'
import { createBatch, createMixedBatch } from './batches'
import { getMapTrees, getSpecies, getTree } from './farm'
import { checkPond, getFarmView, placePlants, setLandmark } from './farmView'
import { exportFarm, readFarmFile } from './farmFile'
import { clearFarm } from './sample'
import { countPlants, undoCount } from './life'
import { localDate } from '../../dates'

beforeEach(() => resetStoreForTests(createMemoryStore()))
const pepper = (count = 3) => createBatch({ batch: 'Pepper', code_prefix: 'PEP', count })

describe('places on the land', () => {
  it('has no place for a new batch until someone says where it stands, then shares it with the Land Map', async () => {
    await pepper(2)
    expect((await getFarmView()).plants.map(p => [p.x, p.y])).toEqual([[null, null], [null, null]])
    await placePlants([{ code: 'PEP-001', x: 0, y: 4 }, { code: 'PEP-002', x: 2.5, y: 4 }])
    expect((await getFarmView()).plants.map(p => [p.x, p.y])).toEqual([[0, 4], [2.5, 4]])
    expect((await getMapTrees())[1]).toMatchObject({ coord_x: 2.5, coord_y: 4 })
  })

  it('places all of them or none', async () => {
    await pepper(1)
    await expect(placePlants([{ code: 'PEP-001', x: 1, y: 1 }, { code: 'GONE', x: 2, y: 2 }])).rejects.toThrow('Tree not found')
    expect((await getFarmView()).plants[0].x).toBeNull()
  })

  it('treats a tree with only half a place as not placed', async () => {
    await pepper(1)
    const store = await getStore()
    await store.put('trees', { ...(await store.get<any>('trees', 'PEP-001')), coord_x: 5, coord_y: null })
    expect((await getFarmView()).plants[0]).toMatchObject({ x: null, y: null })
  })

  it('keeps the shed, the pond and one look at the water a day in the farm file', async () => {
    await pepper(1)
    await setLandmark('shed', { x: 1, y: 2 })
    await setLandmark('pond', { x: 9, y: 8 })
    await checkPond('full', '2026-12-20')
    await checkPond('half', '2026-12-27')
    await checkPond('low', '2026-12-27')
    const { bytes } = await exportFarm()
    await clearFarm()
    expect((await getFarmView()).land).toEqual({ shed: null, pond: null })
    await (await readFarmFile(bytes)).apply()
    const view = await getFarmView()
    expect(view.land).toEqual({ shed: { x: 1, y: 2 }, pond: { x: 9, y: 8 } })
    expect(view.pondChecks).toEqual([{ on: '2026-12-20', level: 'full' }, { on: '2026-12-27', level: 'low' }])
  })
})

describe('counting', () => {
  it('keeps the day, the answer and a log entry for each plant', async () => {
    await pepper(3)
    await countPlants(['PEP-001', 'PEP-002'], 'alive')
    await countPlants(['PEP-003'], 'dead', 'dried_out')
    expect(await getTree('PEP-001')).toMatchObject({ life_state: 'alive', counted_on: localDate(), count_result: 'alive' })
    expect(await getTree('PEP-003')).toMatchObject({ life_state: 'dead', found_dead_on: localDate(), death_cause: 'dried_out', counted_on: localDate() })
    const log = await (await getStore()).byTree<any>('activity', 'PEP-003')
    expect(log.map(l => [l.action_taken, l.notes])).toEqual([['tree_created', null], ['marked_dead', 'Dried out']])
  })

  it('undoes an answer completely, and leaves other changes to the plant alone', async () => {
    await pepper(1)
    const before = await getTree('PEP-001')
    const undo = await countPlants(['PEP-001'], 'dead', 'animal')
    await placePlants([{ code: 'PEP-001', x: 3, y: 3 }])
    await undoCount(undo)
    const after = await getTree('PEP-001')
    expect(after).toMatchObject({ coord_x: 3 })
    for (const f of ['life_state', 'found_dead_on', 'death_cause', 'counted_on', 'count_result']) expect(after[f]).toEqual(before[f])
    expect(await (await getStore()).byTree('activity', 'PEP-001')).toHaveLength(1)
  })

  it('refuses a cause it does not know, and changes nothing', async () => {
    await pepper(1)
    await expect(countPlants(['PEP-001'], 'dead', 'bored')).rejects.toThrow('Unknown cause')
    expect((await getFarmView()).plants[0].dead).toBe(false)
  })
})

describe('a mixed patch', () => {
  it('makes a record of each plant at its own place, and adds only the plants the farm did not know', async () => {
    const plants = [{ common_name: 'Coffee', x: 1, y: 1 }, { common_name: 'coffee', x: 2, y: 1 }, { common_name: 'Ginger', scientific_name: 'Zingiber officinale', x: 3, y: 1 }]
    await createMixedBatch({ batch: 'Forest patch 1', planting_date: '2026-12-30', plants: plants.slice(0, 1) })
    const made = await createMixedBatch({ batch: 'Forest patch 2', planting_date: '2026-12-30', plants })
    expect(made).toMatchObject({ count: 3, first: 'PATCH-002', last: 'PATCH-004' })
    expect((await getSpecies()).map((s: any) => s.common_name)).toEqual(['Coffee', 'Ginger'])
    expect((await getFarmView()).plants[3]).toMatchObject({ code: 'PATCH-004', name: 'Ginger', batch: 'Forest patch 2', x: 3, y: 1, planted: '2026-12-30' })
  })
})
