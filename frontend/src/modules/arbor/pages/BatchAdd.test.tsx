import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createMemoryStore, getStore, resetStoreForTests } from '../../../core/data/local/store'
import { createSpecies } from '../../../core/data/local/farm'
import { useAuthStore } from '../../../core/store/auth.store'
import BatchAdd from './BatchAdd'
import TreeList from './TreeList'
import TreeDetail from './TreeDetail'

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }))

// These screens run against the real phone store, from the batch form to the dead mark.
beforeEach(async () => {
  resetStoreForTests(createMemoryStore())
  useAuthStore.setState({ user: { id: 1, name: 'Asha', email: '', role: 'owner' }, token: 'x' })
  await createSpecies({ common_name: 'Cardamom', scientific_name: 'Elettaria cardamomum' })
})

const open = () => render(
  <MemoryRouter initialEntries={['/trees/new/batch']}>
    <Routes>
      <Route path="/trees/new/batch" element={<BatchAdd />} />
      <Route path="/trees" element={<TreeList />} />
      <Route path="/trees/:code" element={<TreeDetail />} />
    </Routes>
  </MemoryRouter>,
)
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('adding a batch', () => {
  it('suggests a code, shows the run, adds the plants and lists all of them', async () => {
    open()
    await screen.findByRole('option', { name: /Cardamom/ })
    type(/Batch name/, 'Cardamom 2026')
    type(/^Species$/, '1')
    expect(screen.getByLabelText(/Short code/)).toHaveValue('CARD')
    type(/How many/, '130')
    expect(await screen.findByText('CARD-130')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add batch' }))

    expect(await screen.findByText('130 trees')).toBeInTheDocument()
    expect(screen.getByText('CARD-100')).toBeInTheDocument()
    expect(screen.queryByText('CARD-101')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show 30 more' }))
    expect(await screen.findByText('CARD-130')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /more$/ })).not.toBeInTheDocument()
  })

  it('keeps a code the person typed when they change the plant', async () => {
    open()
    await screen.findByRole('option', { name: /Cardamom/ })
    type(/Short code/, 'ELA')
    type(/^Species$/, '1')
    expect(screen.getByLabelText(/Short code/)).toHaveValue('ELA')
  })

  it('stays on the form when something is missing', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Add batch' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add batch' })).toBeEnabled())
    expect(await (await getStore()).all('trees')).toEqual([])
  })

  it('marks one plant dead and takes it back', async () => {
    open()
    type(/Batch name/, 'Pepper')
    type(/Short code/, 'PEP')
    type(/How many/, '2')
    fireEvent.click(screen.getByRole('button', { name: 'Add batch' }))
    await screen.findByText('2 trees')
    fireEvent.click(screen.getByText('PEP-002'))

    fireEvent.click(await screen.findByRole('button', { name: 'Mark as dead' }))
    type(/Likely cause/, 'dried_out')
    fireEvent.click(screen.getByRole('button', { name: 'Mark dead' }))
    expect(await screen.findByText(/Cause: dried out/)).toBeInTheDocument()
    expect(screen.queryByText('Update Progress')).not.toBeInTheDocument()
    expect((await (await getStore()).get<any>('trees', 'PEP-002')).life_state).toBe('dead')

    fireEvent.click(screen.getByRole('button', { name: 'Marked by mistake' }))
    expect(await screen.findByRole('button', { name: 'Mark as dead' })).toBeInTheDocument()
  })
})
