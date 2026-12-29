import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getTrees, type Tree } from '../api/trees'
import { getZones } from '../api/species'
import { getBatches, type BatchSummary } from '../api/batches'
import { isLocal } from '../../../core/data/mode'
import { useAuthStore } from '../../../core/store/auth.store'
import TreeCard from '../components/TreeCard'
import Spinner, { EmptyState } from '../../../core/components/Spinner'
import { Search, Plus, Filter } from 'lucide-react'

const ACTIONS = ['all', 'cut', 'trim', 'keep', 'monitor', 'treat', 'pending']
const STATUSES = ['all', 'pending', 'in_progress', 'completed', 'on_hold']

const LIVES = ['all', 'alive', 'dead']
const PAGE = 100

export default function TreeList() {
  const { isOwner } = useAuthStore()
  const nav = useNavigate()
  const [query] = useSearchParams()
  const [trees, setTrees] = useState<Tree[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('all')
  const [status, setStatus] = useState('all')
  const [zone, setZone] = useState(query.get('zone') || 'all')
  const [batch, setBatch] = useState(query.get('batch') || 'all')
  const [life, setLife] = useState('all')
  const [zones, setZones] = useState<any[]>([])
  const [batches, setBatches] = useState<BatchSummary[]>([])
  const [showFilters, setShowFilters] = useState(false)
  // Each new search or filter gets a number, so an answer to an earlier one cannot land on top of it.
  const request = useRef(0)

  useEffect(() => { getZones().then(setZones); getBatches().then(setBatches) }, [])

  const params = useMemo(() => {
    const p: Record<string, string | number> = { limit: PAGE }
    if (search) p.search = search
    if (action !== 'all') p.action = action
    if (status !== 'all') p.status = status
    if (zone !== 'all') p.zone = zone
    if (batch !== 'all') p.batch = batch
    if (life !== 'all') p.life = life
    return p
  }, [search, action, status, zone, batch, life])

  useEffect(() => {
    const id = ++request.current
    setLoading(true)
    setLoadingMore(false)
    getTrees(params)
      .then((r: any) => { if (id === request.current) { setTrees(r.trees); setTotal(r.total || 0) } })
      .finally(() => { if (id === request.current) setLoading(false) })
  }, [params])

  const showMore = () => {
    const id = request.current
    setLoadingMore(true)
    getTrees({ ...params, page: Math.floor(trees.length / PAGE) + 1 })
      .then((r: any) => {
        if (id !== request.current) return
        setTrees(prev => [...prev, ...r.trees.filter((t: Tree) => !prev.some(p => p.id === t.id))])
        setTotal(r.total || 0)
      })
      .finally(() => { if (id === request.current) setLoadingMore(false) })
  }

  const activeFilterCount = [action !== 'all', status !== 'all', zone !== 'all', batch !== 'all', life !== 'all'].filter(Boolean).length
  const chosen = batches.find(b => b.batch === batch)

  return (
    <div className="px-4 pt-12 pb-4 lg:px-0 lg:pt-0 lg:pb-0">
      {/* At lg the title, search box and buttons share one row; below lg this wrapper is a plain block. */}
      <div className="lg:flex lg:items-center lg:gap-4 lg:mb-4">
      <div className="flex items-center justify-between mb-4 lg:contents">
        <h1 className="text-2xl font-bold text-gray-800 lg:order-1">Trees</h1>
        <div className="flex gap-2 lg:order-3">
          <button onClick={() => setShowFilters(f => !f)} aria-label="Toggle filters"
            className={`w-11 h-11 rounded-xl flex items-center justify-center border transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2 ${showFilters ? 'bg-forest-600 border-forest-600 text-white' : 'border-gray-200 text-gray-500'}`}>
            <Filter size={16} />
            {activeFilterCount > 0 && !showFilters && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full text-[9px] flex items-center justify-center font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
          {isOwner() && <button onClick={() => nav('/trees/new')} aria-label="Add new tree" className="w-11 h-11 bg-forest-600 rounded-xl flex items-center justify-center text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2"><Plus size={18} /></button>}
        </div>
      </div>
      <div className="relative mb-3 lg:mb-0 lg:order-2 lg:flex-1 lg:max-w-xl lg:ml-4 lg:mr-auto">
        <Search size={16} className="absolute left-3 top-3.5 text-gray-400" />
        <input value={search} onChange={e => setSearch(e.target.value)} className="w-full border border-gray-200 rounded-xl pl-9 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-forest-300" placeholder="Search by tree code…" />
      </div>
      </div>
      {showFilters && (
        <div className="bg-white rounded-2xl p-4 shadow-sm mb-3 space-y-4 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,2fr)] lg:gap-x-8 lg:gap-y-4 lg:p-5">
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">Zone</p>
            <select value={zone} onChange={e => setZone(e.target.value)}
              className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-forest-300">
              <option value="all">All Zones</option>
              {zones.map((z: any) => <option key={z.id} value={z.id}>{z.zone_name} ({z.zone_code})</option>)}
            </select>
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">Action</p>
            <div className="flex flex-wrap gap-1.5">
              {ACTIONS.map(a => <button key={a} onClick={() => setAction(a)} className={`text-xs px-3 py-1 rounded-full border capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2 ${action === a ? 'bg-forest-600 text-white border-forest-600' : 'border-gray-200 text-gray-500'}`}>{a}</button>)}
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">Status</p>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.map(s => <button key={s} onClick={() => setStatus(s)} className={`text-xs px-3 py-1 rounded-full border capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2 ${status === s ? 'bg-forest-600 text-white border-forest-600' : 'border-gray-200 text-gray-500'}`}>{s.replace('_', ' ')}</button>)}
            </div>
          </div>
          {batches.length > 0 && (
            <div>
              <label htmlFor="filter-batch" className="block text-xs font-medium text-gray-500 mb-2">Batch</label>
              <select id="filter-batch" value={batch} onChange={e => setBatch(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-forest-300">
                <option value="all">All batches</option>
                {batches.map(b => <option key={b.batch} value={b.batch}>{b.batch}</option>)}
              </select>
            </div>
          )}
          {isLocal() && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-2">Alive or dead</p>
              <div className="flex flex-wrap gap-1.5">
                {LIVES.map(l => <button key={l} onClick={() => setLife(l)} aria-pressed={life === l} className={`text-xs px-3 py-1 rounded-full border capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2 ${life === l ? 'bg-forest-600 text-white border-forest-600' : 'border-gray-200 text-gray-500'}`}>{l === 'all' ? 'both' : l}</button>)}
              </div>
            </div>
          )}
          {activeFilterCount > 0 && (
            <button onClick={() => { setAction('all'); setStatus('all'); setZone('all'); setBatch('all'); setLife('all') }}
              className="text-xs text-red-500 font-medium rounded lg:col-span-3 lg:justify-self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest-500 focus-visible:ring-offset-2">Clear all filters</button>
          )}
        </div>
      )}
      {batch !== 'all' && (
        <div className="flex items-center justify-between gap-3 bg-forest-50 rounded-xl pl-4 pr-1 mb-3 min-h-[44px]">
          <p className="text-sm text-forest-700 min-w-0">
            <span className="font-semibold">{batch}</span>
            {chosen && <span className="block text-xs text-gray-500">{chosen.alive} alive, {chosen.dead} dead</span>}
          </p>
          <button onClick={() => setBatch('all')} className="text-xs font-semibold text-forest-700 px-3 h-11 flex-shrink-0">Show all</button>
        </div>
      )}
      <p className="text-xs text-gray-400 mb-3">{total} trees</p>
      {loading ? <Spinner /> : trees.length === 0
        ? <EmptyState icon="🌳" title="No trees found" sub="Try adjusting your filters" />
        : <div className="space-y-2 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4 xl:grid-cols-3">{trees.map(t => <TreeCard key={t.id} tree={t} />)}</div>
      }
      {!loading && trees.length < total && (
        <button onClick={showMore} disabled={loadingMore}
          className="w-full h-12 mt-4 bg-white border border-gray-200 rounded-2xl text-sm font-semibold text-forest-700 disabled:opacity-60">
          {loadingMore ? 'Loading…' : `Show ${Math.min(PAGE, total - trees.length)} more`}
        </button>
      )}
    </div>
  )
}

