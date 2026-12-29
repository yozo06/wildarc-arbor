import { describe, expect, it } from 'vitest'
import type { FarmRow, FarmView } from '../../../core/data/local/farmView'
import { byPlant, findJobs, makeBeds, tally, toCount } from './beds'
import { kindOf } from './kinds'
import { drawFarm, landBounds, middleOf, movedTo, rowsAt, MOST_DRAWN } from './land'

const TODAY = '2027-01-03'
const plant = (code: string, o: Partial<FarmRow> = {}): FarmRow => ({
  code, name: 'Cardamom', common_name: 'Cardamom', scientific_name: null, batch: 'June', zone_id: null, x: null, y: null, height: null, dead: false,
  death_cause: null, counted_on: null, count_result: null, action: 'pending', status: 'pending', priority: 'medium', notes: null, planted: null, ...o,
})
const farm = (plants: FarmRow[], o: Partial<FarmView> = {}): FarmView => ({ name: null, plants, zones: [], land: { shed: null, pond: null }, pondChecks: [], ...o })
const jobsOf = (v: FarmView) => findJobs(v, makeBeds(v), TODAY).map(j => j.id)

describe('which drawing stands for a plant', () => {
  it.each([
    ['Cardamom', 'cardamom'], ['Black pepper', 'pepper'], ['Robusta coffee', 'coffee'], ['Areca nut', 'palm'], ['Pineapple', 'pineapple'],
    ['Nagpur mandarin', 'citrus'], ['Silver oak', 'slim'], ['Vanilla', 'pepper'], ['Pinto peanut', 'cover'], ['Something new', 'broadleaf'],
  ])('%s is drawn as %s', (name, kind) => expect(kindOf(name)).toBe(kind))
  it('uses the scientific name when the common one says nothing', () => expect(kindOf('Yelakki', 'Elettaria cardamomum')).toBe('cardamom'))
})

describe('beds', () => {
  it('makes a bed of each batch, and groups the other trees by zone', () => {
    const v = farm([plant('A'), plant('B'), plant('C', { batch: null, zone_id: 1 }), plant('D', { batch: null })], { zones: [{ id: 1, zone_name: 'Top', boundary: null }] })
    expect(makeBeds(v).map(b => [b.name, b.plants.length])).toEqual([['June', 2], ['Top', 1], ['Other plants', 1]])
  })

  it('counts the living, the dead and the unsure apart, and says which neighbours lived', () => {
    const [bed] = makeBeds(farm([plant('A'), plant('B', { dead: true }), plant('C', { count_result: 'unsure', common_name: 'Coffee' })]))
    expect(tally(bed.plants)).toEqual({ total: 3, alive: 1, dead: 1, unsure: 1 })
    expect(byPlant(bed.plants).map(r => [r.name, r.alive, r.total])).toEqual([['Cardamom', 1, 2], ['Coffee', 1, 1]])
  })

  it('counts those due first, then those nobody was sure of, then everyone living', () => {
    const codes = (plants: FarmRow[]) => toCount(makeBeds(farm(plants))[0], TODAY).map(p => p.code)
    const seen = { counted_on: '2027-01-01', count_result: 'alive' as const }
    expect(codes([plant('A', seen), plant('B'), plant('C', { dead: true })])).toEqual(['B'])
    expect(codes([plant('A', seen), plant('B', { ...seen, count_result: 'unsure' })])).toEqual(['B'])
    expect(codes([plant('A', seen), plant('B', seen), plant('C', { dead: true })])).toEqual(['A', 'B'])
    expect(codes([plant('A', { ...seen, counted_on: '2026-09-01' }), plant('B', seen)])).toEqual(['A'])
  })
})

describe('the next job', () => {
  it('starts an empty farm with its first plants', () => expect(jobsOf(farm([]))).toEqual(['add']))

  it('puts placing a planting first, then urgent work, counting, other work and the pond', () => {
    const v = farm([
      plant('A'), plant('B', { batch: null, x: 1, y: 1, action: 'cut', priority: 'urgent' }), plant('C', { batch: null, x: 1, y: 2, action: 'trim' }), plant('D', { batch: null }),
    ], { land: { shed: null, pond: { x: 0, y: 0 } } })
    expect(jobsOf(v)).toEqual(['place:b:June', 'work:cut', 'count:b:June', 'work:trim', 'pond', 'place:none'])
  })

  it('asks for nothing that is done: placed, counted, finished work and a pond seen this week', () => {
    const v = farm([plant('A', { x: 1, y: 1, counted_on: '2026-12-30', count_result: 'alive', action: 'trim', status: 'completed' }), plant('B', { dead: true, action: 'treat' })],
      { land: { shed: null, pond: { x: 0, y: 0 } }, pondChecks: [{ on: '2027-01-01', level: 'half' }] })
    expect(jobsOf(v)).toEqual([])
  })
})

describe('the land', () => {
  it('grows as plantings are placed further out', () => {
    const near = landBounds(farm([plant('A', { x: 0, y: 0 })])), far = landBounds(farm([plant('A', { x: 0, y: 0 }), plant('B', { x: 90, y: 0 })]))
    expect(near.maxX - near.minX).toBe(40)
    expect(far.maxX).toBeGreaterThan(90)
    expect(far.maxX - far.minX).toBeGreaterThan(90)
  })

  it('turns a tap back into the same metres, with north away from the viewer', () => {
    const { frame } = drawFarm(farm([plant('A', { x: 10, y: 20 }), plant('B', { x: 70, y: -5 })]), [])
    const [X, Z] = frame.toDrawing(12.5, 7)
    expect(frame.toLand(X, Z)).toEqual({ x: 12.5, y: 7 })
    expect(frame.toDrawing(0, 10)[1]).toBeLessThan(frame.toDrawing(0, 0)[1])
  })

  it('lays rows that turn at the end instead of going back, and keeps their shape when moved', () => {
    expect(rowsAt({ x: 0, y: 0 }, 4, 2, 2)).toEqual([{ x: -1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: -1 }])
    const moved = movedTo({ x: 30, y: 10 }, rowsAt({ x: 0, y: 0 }, 9, 3, 2))
    expect(middleOf(moved)).toEqual({ x: 30, y: 10 })
    expect(Math.hypot(moved[0].x - moved[1].x, moved[0].y - moved[1].y)).toBeCloseTo(2)
  })

  it('keeps plantings nobody has placed on the bench, never on the land', () => {
    const v = farm([plant('A', { x: 0, y: 0 }), plant('B', { batch: 'New' })]), pic = drawFarm(v, makeBeds(v))
    expect(pic.bench).toBeGreaterThan(0)
    expect(pic.plants.find(p => p.code === 'B')!.z).toBeGreaterThan(pic.frame.halfD)
    expect(pic.beds.map(b => b.placed)).toEqual([true, false])
  })

  it('turns the bench to the dozen being counted', () => {
    const v = farm(Array.from({ length: 30 }, (_, i) => plant(`P${i}`))), beds = makeBeds(v)
    expect(drawFarm(v, beds).plants).toHaveLength(12)
    expect(drawFarm(v, beds, { places: new Map(), focus: 'P25' }).plants.map(p => p.code)).toContain('P25')
  })

  it('thins a very large farm evenly, but always draws the plant being looked at', () => {
    const v = farm(Array.from({ length: 5000 }, (_, i) => plant(`P${i}`, { x: i % 100, y: Math.floor(i / 100) }))), beds = makeBeds(v)
    const pic = drawFarm(v, beds, { places: new Map(), focus: 'P4999' })
    expect(pic.plants.length).toBeLessThanOrEqual(MOST_DRAWN + 1)
    expect(pic.plants.some(p => p.code === 'P4999')).toBe(true)
  })
})
