/**
 * Why a plant died, as far as the person can tell. The key is what the farm file keeps, so a key is never
 * renamed or given a new meaning; the label can change.
 */
export const DEATH_CAUSES: { key: string; label: string }[] = [
  { key: 'unknown', label: 'Not sure' },
  { key: 'dried_out', label: 'Dried out' },
  { key: 'waterlogged', label: 'Too much water' },
  { key: 'pest_or_disease', label: 'Pest or disease' },
  { key: 'animal', label: 'Eaten or trampled by animals' },
  { key: 'damaged', label: 'Cut or damaged' },
]

export const deathCauseLabel = (key?: string | null): string =>
  DEATH_CAUSES.find(c => c.key === key)?.label ?? DEATH_CAUSES[0].label
