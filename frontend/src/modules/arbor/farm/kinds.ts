// Which drawing stands for which plant. A drawing is only a picture: the record keeps the plant's real name.

export type Kind =
  | 'cardamom' | 'pepper' | 'coffee' | 'citrus' | 'banana' | 'broadleaf' | 'palm' | 'slim' | 'pineapple' | 'clump' | 'cover'

export interface KindInfo {
  /** How tall it is drawn, in metres, when the record has no height. */
  height: number
  /** A first suggestion for the gap between two plants, in metres. The person sets their own. */
  apart: number
}

export const KINDS: Record<Kind, KindInfo> = {
  cardamom: { height: 2.4, apart: 2 },
  pepper: { height: 4, apart: 3 },
  coffee: { height: 1.8, apart: 2 },
  citrus: { height: 3, apart: 5 },
  banana: { height: 3, apart: 2.5 },
  broadleaf: { height: 7, apart: 8 },
  palm: { height: 7, apart: 3 },
  slim: { height: 7, apart: 4 },
  pineapple: { height: 0.9, apart: 0.5 },
  clump: { height: 0.9, apart: 0.5 },
  cover: { height: 0.5, apart: 0.5 },
}

// First match wins, so the narrow names come before the broad ones.
const NAMES: [RegExp, Kind][] = [
  [/pineapple|ananas/, 'pineapple'],
  [/cardamom|elettaria|elaichi|yelakki/, 'cardamom'],
  [/black pepper|\bpepper\b|piper nigrum|vanilla|\bbetel\b(?!.*nut)/, 'pepper'],
  [/coffee|coffea|\btea\b|camellia/, 'coffee'],
  [/banana|plantain|\bmusa\b/, 'banana'],
  [/citrus|orange|mandarin|lemon|\blime\b|pomelo|pummelo|guava|custard apple|pomegranate/, 'citrus'],
  [/areca|coconut|cocos|\bpalm\b|betel nut|papaya|carica/, 'palm'],
  [/silver oak|grevillea|\boak\b|eucalyptus|casuarina|bamboo/, 'slim'],
  [/ginger|turmeric|curcuma|zingiber|lemongrass|vetiver|galangal|colocasia|\btaro\b|\byam\b/, 'clump'],
  [/pinto|peanut|groundnut|arachis|bean|gram\b|cowpea|clover|chilli|tomato|brinjal|spinach|okra|pumpkin|gourd|vegetable|mint\b|basil/, 'cover'],
]

export function kindOf(common?: string | null, scientific?: string | null): Kind {
  const text = `${common ?? ''} ${scientific ?? ''}`.toLowerCase()
  return NAMES.find(([re]) => re.test(text))?.[1] ?? 'broadleaf'
}

// ---------- the forest patch ----------

export type Layer = 'tall' | 'climb' | 'mid' | 'low'

export interface PatchPlant { key: string; name: string; scientific: string; kind: Kind; layer: Layer; why: string }

/**
 * What a person can choose for a mixed patch, tall ones first. The note on mandarin is from a trial at Chettalli,
 * Kodagu (Journal of Spices and Aromatic Crops 6(1), 1997), where greening disease ended the mandarin.
 */
export const PATCH_PLANTS: PatchPlant[] = [
  { key: 'jackfruit', name: 'Jackfruit', scientific: 'Artocarpus heterophyllus', kind: 'broadleaf', layer: 'tall', why: 'Gives shade, and a trunk for pepper to climb.' },
  { key: 'pepper', name: 'Black pepper', scientific: 'Piper nigrum', kind: 'pepper', layer: 'climb', why: 'Climbs a living tree, so the tree goes in first.' },
  { key: 'coffee', name: 'Coffee', scientific: 'Coffea', kind: 'coffee', layer: 'mid', why: 'Grows well under shade.' },
  { key: 'cardamom', name: 'Cardamom', scientific: 'Elettaria cardamomum', kind: 'cardamom', layer: 'mid', why: 'Likes shade and damp soil.' },
  { key: 'banana', name: 'Banana', scientific: 'Musa', kind: 'banana', layer: 'mid', why: 'Quick shade while the tree is still small.' },
  { key: 'citrus', name: 'Mandarin', scientific: 'Citrus reticulata', kind: 'citrus', layer: 'mid', why: 'Take care: greening disease ruined it in a Kodagu trial.' },
  { key: 'pinto', name: 'Pinto peanut', scientific: 'Arachis pintoi', kind: 'cover', layer: 'low', why: 'Covers bare soil and feeds it nitrogen.' },
  { key: 'ginger', name: 'Ginger', scientific: 'Zingiber officinale', kind: 'clump', layer: 'low', why: 'Stays low, in part shade.' },
]

export interface PatchSpot { layer: Layer; dx: number; dy: number }

const around = (n: number, r: number, off: number, layer: Layer): PatchSpot[] =>
  Array.from({ length: n }, (_, i) => {
    const a = off + (i / n) * Math.PI * 2
    return { layer, dx: Math.round(Math.cos(a) * r * 10) / 10, dy: Math.round(Math.sin(a) * r * 10) / 10 }
  })

/** Twelve places in a patch about 9 metres across, in metres from its middle. */
export const PATCH_SPOTS: PatchSpot[] = [
  { layer: 'tall', dx: 0, dy: 0 },
  { layer: 'climb', dx: 0.5, dy: -0.5 },
  ...around(4, 2.3, 0.1, 'mid'),
  ...around(6, 3.8, 0.35, 'low'),
]
export const PATCH_RADIUS = 4.6
