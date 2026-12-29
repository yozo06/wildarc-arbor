import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryStore, resetStoreForTests } from '../../../core/data/local/store'
import { createBatch } from '../../../core/data/local/batches'
import { countPlants } from '../../../core/data/local/life'
import { getFarmView, placePlants, setLandmark } from '../../../core/data/local/farmView'
import { createTree } from '../../../core/data/local/farm'
import { setCanDraw3dForTests, useHomeView } from '../../../core/phone/homeView'

// jsdom cannot draw, so the picture is swapped for one that only remembers what it was told.
const told = vi.hoisted(() => ({ tap: (_x: number, _y: number) => {}, picture: null as any, single: null as string | null, fails: false }))
vi.mock('../farm/scene', () => ({
  createFarmScene: (_canvas: unknown, events: { onTap(x: number, y: number): void }) => {
    if (told.fails) throw new Error('no 3D')
    told.tap = events.onTap
    const quiet = () => {}
    return {
      show: (p: unknown) => { told.picture = p }, single: (c: string | null) => { told.single = c }, look: quiet, walkTo: quiet, cheer: quiet, setEvening: quiet,
      setWater: quiet, project: () => [100, 100], groundAt: (x: number, y: number) => [x, y], portrait: () => '', heightOf: () => null, resize: quiet, wake: quiet, dispose: quiet,
    }
  },
}))

import App from '../../../App'

const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const open = (path = '/home') => { window.history.pushState({}, '', path); render(<App />) }
const plants = async () => (await getFarmView()).plants

// Fetched once up front: the first screen should not wait on the module inside a test.
beforeAll(() => import('./LivingFarm'))

beforeEach(() => {
  // Toasts ask for this, and jsdom has none.
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as any
  resetStoreForTests(createMemoryStore())
  localStorage.clear()
  localStorage.setItem('arbor-farm-screen', JSON.stringify({ tips: 0 }))
  useHomeView.setState({ view: 'farm' })
  setCanDraw3dForTests(true)
  told.fails = false
})
afterEach(() => { cleanup(); setCanDraw3dForTests(null) })

describe('the living farm', () => {
  it('places a new planting where the person taps, in rows', async () => {
    await createBatch({ batch: 'Cardamom', code_prefix: 'CARD', count: 4 })
    open()
    await press(/Next job/)
    expect(await screen.findByText('Show where it stands')).toBeInTheDocument()
    await press('Start')
    expect(await screen.findByText('Where is Cardamom?')).toBeInTheDocument()
    told.tap(0, 0)
    await press('Metres apart: more')
    await press('It stands here')
    await waitFor(async () => expect((await plants())[0].x).not.toBeNull())
    const [a, b] = await plants()
    expect(Math.hypot(a.x! - b.x!, a.y! - b.y!)).toBeCloseTo(2.5)
    await waitFor(() => expect(told.picture.beds[0].placed).toBe(true))
  })

  it('comes straight to placing after a batch is added', async () => {
    await createBatch({ batch: 'Pepper, June', code_prefix: 'PEP', count: 2 })
    open('/home?place=Pepper%2C%20June')
    expect(await screen.findByText('Where is Pepper, June?')).toBeInTheDocument()
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('counts one plant at a time, takes an answer back, and saves each one', async () => {
    await createBatch({ batch: 'Cardamom', code_prefix: 'CARD', count: 3 })
    await placePlants([1, 2, 3].map(n => ({ code: `CARD-00${n}`, x: n * 2, y: 0 })))
    open()
    await press(/Next job/)
    await press('Start')
    expect(await screen.findByText('CARD-001')).toBeInTheDocument()
    expect(told.single).toBe('CARD-001')
    await press('Alive')
    expect(await screen.findByText('CARD-002')).toBeInTheDocument()
    await press('Dead')
    await press('Dried out')
    expect(await screen.findByText('CARD-003')).toBeInTheDocument()
    expect((await plants())[1]).toMatchObject({ dead: true, death_cause: 'dried_out' })
    await press('Undo')
    expect(await screen.findByText('CARD-002')).toBeInTheDocument()
    expect((await plants())[1].dead).toBe(false)
    await press('Next 2 are alive')
    expect(await screen.findByText('Counted')).toBeInTheDocument()
    expect(screen.getByText('3 Alive')).toBeInTheDocument()
    expect((await plants()).every(p => p.count_result === 'alive')).toBe(true)
    await press('Back to the farm')
    expect(await screen.findByText('All is well')).toBeInTheDocument()
  })

  it('shows the job screens in Hindi when asked', async () => {
    await createBatch({ batch: 'Cardamom', code_prefix: 'CARD', count: 1 })
    await placePlants([{ code: 'CARD-001', x: 0, y: 0 }])
    open()
    await press(/Next job/)
    await press('Start')
    await press('हिन्दी')
    expect(await screen.findByText('क्या यह पौधा ज़िंदा है?')).toBeInTheDocument()
  })

  it('finishes work on a tree, and leaves another for tomorrow', async () => {
    await createTree({ tree_code: 'T-1', action: 'trim', coord_x: 1, coord_y: 1 })
    await createTree({ tree_code: 'T-2', action: 'trim', coord_x: 4, coord_y: 1 })
    open()
    await press(/Next job/)
    await press('Start')
    await press('Done')
    await press('Leave it for now')
    expect(await screen.findByText('Nothing is waiting')).toBeInTheDocument()
    expect((await plants()).map(p => p.status)).toEqual(['completed', 'pending'])
  })

  it('plants a mixed patch: the tree before the pepper, then saves every plant with its place', async () => {
    await createTree({ tree_code: 'T-1', action: 'keep', coord_x: 0, coord_y: 0 })
    open()
    await press('Add plants')
    await press(/mixed forest patch/)
    told.tap(1, 1)
    await press('Choose its plants')
    await press('Black pepper')
    expect(screen.queryByRole('button', { name: 'Plant black pepper here' })).not.toBeInTheDocument()
    await press('Jackfruit')
    await press('Plant jackfruit here')
    await press('Black pepper')
    await press('Plant black pepper here')
    await press('Save these 2 plants')
    await waitFor(async () => expect((await plants()).filter(p => p.batch === 'Forest patch 1')).toHaveLength(2))
    expect((await plants()).every(p => p.x !== null)).toBe(true)
  })

  it('opens a planting from its name tag, with what lived beside what', async () => {
    await createBatch({ batch: 'Pepper', code_prefix: 'PEP', count: 3 })
    await placePlants([1, 2, 3].map(n => ({ code: `PEP-00${n}`, x: n, y: 0 })))
    await countPlants(['PEP-001', 'PEP-002'], 'alive')
    await countPlants(['PEP-003'], 'dead', 'waterlogged')
    open()
    await press('Pepper')
    expect(await screen.findByText('2 alive')).toBeInTheDocument()
    expect(screen.getByText('Too much water: 1')).toBeInTheDocument()
    await press('Move it')
    told.tap(2, 2)
    await press('It stands here')
    await waitFor(async () => expect((await plants())[0].y).not.toBe(0))
  })

  it('asks about the pond once a week, once there is one', async () => {
    await createTree({ tree_code: 'T-1', action: 'keep', coord_x: 0, coord_y: 0 })
    await setLandmark('pond', { x: 5, y: 5 })
    open()
    await press(/Next job/)
    await press('Start')
    await press('Half')
    await waitFor(async () => expect((await getFarmView()).pondChecks).toMatchObject([{ level: 'half' }]))
    expect(await screen.findByText('All is well')).toBeInTheDocument()
  })

  it('starts an empty farm at its first planting', async () => {
    await createTree({ tree_code: 'T-1' })
    await (await import('../../../core/data/local/sample')).clearFarm()
    open()
    await press(/Next job/)
    await press('Start')
    await press(/Many of one plant/)
    expect(await screen.findByRole('heading', { name: 'Add a batch' })).toBeInTheDocument()
  })

  it('teaches one thing at a time, and stops when told to', async () => {
    localStorage.clear()
    await createBatch({ batch: 'Cardamom', code_prefix: 'CARD', count: 1 })
    open()
    expect(await screen.findByText(/The round button is the next job/)).toBeInTheDocument()
    await press(/Next job/)
    expect(await screen.findByText(/Press Start/)).toBeInTheDocument()
    await press('Skip')
    expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument()
  })

  it('gives way to the simple home when the phone cannot draw it, or the person prefers it', async () => {
    await createTree({ tree_code: 'T-1' })
    told.fails = true
    open()
    expect(await screen.findByText('1 pending')).toBeInTheDocument()
    cleanup()
    told.fails = false
    setCanDraw3dForTests(true)
    useHomeView.setState({ view: 'farm' })
    open()
    await press('More')
    await press(/simple home/)
    expect(await screen.findByText('1 pending')).toBeInTheDocument()
    await press('Open the living farm')
    expect(await screen.findByRole('button', { name: /Next job/ })).toBeInTheDocument()
  })
})
