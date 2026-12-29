import { useState } from 'react'
import toast from 'react-hot-toast'
import { markAlive, markDead, type Tree } from '../api/trees'
import { DEATH_CAUSES, deathCauseLabel } from '../../../core/constants/deathCauses'
import { localDate, readableDate } from '../../../core/dates'

const CARD = 'rounded-[2rem] p-6 shadow-[0_4px_20px_-10px_rgba(0,0,0,0.05)] border'
const INPUT = 'w-full mt-1 bg-white border border-gray-200 rounded-2xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-forest-300'

/** Marks a tree dead with a date and a cause, or takes the mark back. The record stays either way. */
export default function LifeCard({ tree, onChange }: { tree: Tree; onChange: (tree: Tree) => void }) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ found_dead_on: localDate(), death_cause: 'unknown', notes: '' })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const run = async (change: () => Promise<unknown>, done: string) => {
    setSaving(true)
    try {
      onChange(await change() as Tree)
      setOpen(false)
      toast.success(done)
    } catch {
      // The reason is already on screen as a toast.
    } finally { setSaving(false) }
  }

  if (tree.life_state === 'dead') {
    return (
      <div className={`${CARD} order-1 bg-gray-100 border-gray-200`}>
        <p className="text-base font-bold text-gray-800">Dead</p>
        <p className="text-sm text-gray-600 mt-1">
          {tree.found_dead_on && `Found on ${readableDate(tree.found_dead_on)}. `}Cause: {deathCauseLabel(tree.death_cause).toLowerCase()}.
        </p>
        <button onClick={() => run(() => markAlive(tree.tree_code), `${tree.tree_code} is alive again`)} disabled={saving}
          className="mt-4 h-11 px-4 bg-white border border-gray-200 rounded-2xl text-sm font-semibold text-gray-700 disabled:opacity-60">
          Marked by mistake
        </button>
      </div>
    )
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        className="order-4 w-full h-12 bg-white border border-gray-200 rounded-2xl text-sm font-semibold text-gray-700">
        Mark as dead
      </button>
    )
  }

  return (
    <div className={`${CARD} order-4 bg-white border-gray-100`}>
      <p className="text-base font-bold text-gray-800">Mark {tree.tree_code} as dead</p>
      <p className="text-sm text-gray-500 mt-1 mb-4">Its record and history stay.</p>
      <div className="space-y-3">
        <div>
          <label htmlFor="found-dead-on" className="text-xs font-medium text-gray-500">Date you found it dead</label>
          <input id="found-dead-on" type="date" max={localDate()} value={form.found_dead_on} onChange={set('found_dead_on')} className={INPUT} />
        </div>
        <div>
          <label htmlFor="death-cause" className="text-xs font-medium text-gray-500">Likely cause</label>
          <select id="death-cause" value={form.death_cause} onChange={set('death_cause')} className={INPUT}>
            {DEATH_CAUSES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="death-notes" className="text-xs font-medium text-gray-500">Note (optional)</label>
          <input id="death-notes" value={form.notes} onChange={set('notes')} className={INPUT} placeholder="e.g. No mulch on this side" />
        </div>
        <div className="flex gap-3 pt-1">
          <button onClick={() => setOpen(false)} disabled={saving} className="flex-1 h-12 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-600">Cancel</button>
          <button onClick={() => run(() => markDead(tree.tree_code, form), `${tree.tree_code} marked dead`)} disabled={saving}
            className="flex-1 h-12 bg-gray-800 text-white rounded-2xl text-sm font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Mark dead'}</button>
        </div>
      </div>
    </div>
  )
}
