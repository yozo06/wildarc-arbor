import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ArrowLeft, Plus } from 'lucide-react'
import { createBatch, getBatches, previewBatch, type BatchSummary } from '../api/batches'
import { getSpecies, getZones } from '../api/species'
import { useLivingFarm } from '../../../core/phone/homeView'
import SpeciesModal from '../components/SpeciesModal'
import ZoneModal from '../components/ZoneModal'

interface Species { id: number; common_name: string; scientific_name?: string | null }
interface Zone { id: number; zone_code: string; zone_name: string }

const INPUT = 'w-full mt-1 border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-forest-300'
const LABEL = 'text-xs font-medium text-gray-500 uppercase'
const NEW = 'text-[11px] font-semibold text-forest-600 flex items-center gap-1 hover:text-forest-700 min-h-[24px]'

/** A first suggestion for the short code: the plant's own first letters, such as CARD for Cardamom. */
const suggestPrefix = (name = '') => name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)

/** Many plants of one kind, added in one go. Each still gets its own code, so each can be followed alone. */
export default function BatchAdd() {
  const nav = useNavigate()
  const living = useLivingFarm()
  const [species, setSpecies] = useState<Species[]>([])
  const [zones, setZones] = useState<Zone[]>([])
  const [batches, setBatches] = useState<BatchSummary[]>([])
  const [codes, setCodes] = useState<{ first: string; last: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [modal, setModal] = useState<'species' | 'zone' | null>(null)
  const [form, setForm] = useState({
    batch: '', species_id: '', zone_id: '', count: '', code_prefix: '', planting_date: '', action_notes: '',
  })

  useEffect(() => {
    getSpecies().then(setSpecies).catch(() => {})
    getZones().then(setZones).catch(() => {})
    getBatches().then(setBatches).catch(() => {})
  }, [])

  // Shows the codes before saving, so tags can be written first. Half-typed values simply show nothing.
  useEffect(() => {
    let live = true
    previewBatch(form.code_prefix, form.count).then(c => { if (live) setCodes(c) }, () => { if (live) setCodes(null) })
    return () => { live = false }
  }, [form.code_prefix, form.count])

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  /** Choosing a plant fills in the short code, unless the person has typed one of their own. */
  const chooseSpecies = (id: string, list = species) => setForm(f => {
    const nameOf = (sid: string) => list.find(s => String(s.id) === sid)?.common_name
    const untouched = !f.code_prefix || f.code_prefix === suggestPrefix(nameOf(f.species_id))
    return { ...f, species_id: id, code_prefix: untouched ? suggestPrefix(nameOf(id)) : f.code_prefix }
  })

  const submit = async () => {
    setSaving(true)
    try {
      const made = await createBatch(form)
      toast.success(made.count === 1 ? `Added ${made.first}` : `Added ${made.first} to ${made.last}`)
      // On the living farm the next thing is to say where they stand.
      nav(living ? `/home?place=${encodeURIComponent(made.batch)}` : `/trees?batch=${encodeURIComponent(made.batch)}`, { replace: true })
    } catch {
      // The reason is already on screen as a toast; the form stays as typed.
    } finally { setSaving(false) }
  }

  const joining = batches.find(b => b.batch === form.batch.trim())

  return (
    <div className="px-4 pt-12 pb-8 lg:px-0 lg:pt-0 lg:pb-0 lg:max-w-3xl lg:mx-auto">
      <button onClick={() => nav(-1)} className="mb-4 flex items-center gap-1 text-gray-500"><ArrowLeft size={16} /> Back</button>
      <h1 className="text-2xl font-bold text-gray-800">Add a batch</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">Many plants of one kind. Each gets its own code, so you can follow it alone.</p>
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-5 lg:space-y-0 lg:items-start">
        <div>
          <label htmlFor="batch-name" className={LABEL}>Batch name *</label>
          <input id="batch-name" value={form.batch} onChange={set('batch')} maxLength={60} className={INPUT} placeholder="e.g. Cardamom, June 2026" />
          {joining && <p className="text-xs text-gray-500 mt-1.5">You already have this batch, with {joining.total} plants. These will join it.</p>}
        </div>
        <div>
          <div className="flex justify-between items-center">
            <label htmlFor="batch-species" className={LABEL}>Species</label>
            <button type="button" onClick={() => setModal('species')} className={NEW}><Plus size={12} /> New Species</button>
          </div>
          <select id="batch-species" value={form.species_id} onChange={e => chooseSpecies(e.target.value)} className={INPUT}>
            <option value="">Select species…</option>
            {species.map(s => <option key={s.id} value={s.id}>{s.common_name}{s.scientific_name ? ` — ${s.scientific_name}` : ''}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="batch-count" className={LABEL}>How many *</label>
            <input id="batch-count" type="number" inputMode="numeric" min="1" max="500" value={form.count} onChange={set('count')} className={INPUT} placeholder="100" />
          </div>
          <div>
            <label htmlFor="batch-prefix" className={LABEL}>Short code *</label>
            <input id="batch-prefix" value={form.code_prefix} onChange={set('code_prefix')} maxLength={12} autoCapitalize="characters" autoCorrect="off" className={`${INPUT} uppercase`} placeholder="CARD" />
          </div>
        </div>
        <div>
          <div className="flex justify-between items-center">
            <label htmlFor="batch-zone" className={LABEL}>Zone</label>
            <button type="button" onClick={() => setModal('zone')} className={NEW}><Plus size={12} /> New Zone</button>
          </div>
          <select id="batch-zone" value={form.zone_id} onChange={set('zone_id')} className={INPUT}>
            <option value="">Select zone…</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.zone_name} ({z.zone_code})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="batch-planted" className={LABEL}>Planting date</label>
          <input id="batch-planted" type="date" value={form.planting_date} onChange={set('planting_date')} className={INPUT} />
        </div>
        <div className="lg:col-span-2">
          <label htmlFor="batch-notes" className={LABEL}>Instructions</label>
          <textarea id="batch-notes" value={form.action_notes} onChange={set('action_notes')} rows={2} className={INPUT} placeholder="e.g. Keep dry leaves around each one…" />
        </div>
        {codes && (
          <p className="text-sm text-forest-700 bg-forest-50 rounded-xl px-4 py-3 lg:col-span-2" aria-live="polite">
            {codes.first === codes.last ? 'The code will be ' : 'The codes will run from '}
            <span className="font-mono font-semibold">{codes.first}</span>
            {codes.first !== codes.last && <> to <span className="font-mono font-semibold">{codes.last}</span></>}.
          </p>
        )}
        <button onClick={submit} disabled={saving}
          className="w-full bg-forest-600 text-white font-semibold py-4 rounded-2xl active:scale-95 transition-transform disabled:opacity-60 mt-2 lg:col-span-2 lg:justify-self-start lg:w-auto lg:px-10 lg:py-3 lg:mt-0">
          {saving ? 'Saving…' : 'Add batch'}
        </button>
      </div>

      {modal === 'species' && (
        <SpeciesModal onClose={() => setModal(null)} onSuccess={(s: Species) => {
          const list = [...species, s]
          setSpecies(list)
          chooseSpecies(String(s.id), list)
        }} />
      )}
      {modal === 'zone' && (
        <ZoneModal onClose={() => setModal(null)} onSuccess={(z: Zone) => {
          setZones(prev => [...prev, z])
          setForm(f => ({ ...f, zone_id: String(z.id) }))
        }} />
      )}
    </div>
  )
}
