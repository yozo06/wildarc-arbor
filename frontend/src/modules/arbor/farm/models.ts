import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Kind } from './kinds'

// Every shape on the farm, made in code: no model files to download. All of them carry their colours on their
// corners and share one material, so a whole planting is drawn in one go. Each stands on y = 0.

const TAU = Math.PI * 2
type Geo = THREE.BufferGeometry
type Shape = [x: number, y: number, z: number]

/** Repeatable random numbers, so the farm looks the same each time it opens. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
let rnd = seeded(7)
const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)]

/** Moves, turns and scales a shape in place. */
export function at(g: Geo, [x, y, z]: Shape, turn: Shape = [0, 0, 0], scale: number | Shape = 1): Geo {
  const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale)
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ'))
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, s))
}

function plain(g: Geo): Geo {
  const out = g.index ? g.toNonIndexed() : g
  if (out.attributes.uv) out.deleteAttribute('uv')
  return out
}

/** Paints a shape, fading to a second colour at its top when one is given. */
export function paint(shape: Geo, colour: string, topColour?: string): Geo {
  const g = plain(shape), p = g.attributes.position, out = new Float32Array(p.count * 3)
  const low = new THREE.Color(colour), high = new THREE.Color(topColour ?? colour), c = new THREE.Color()
  g.computeBoundingBox()
  const y0 = g.boundingBox!.min.y, tall = g.boundingBox!.max.y - y0 || 1
  for (let i = 0; i < p.count; i++) c.copy(low).lerp(high, (p.getY(i) - y0) / tall).toArray(out, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(out, 3))
  return g
}

/** Repaints the faces that look up: the grass on a block of earth. */
function paintTop(g: Geo, colour: string, from = 0.4): Geo {
  const n = g.attributes.normal, c = g.attributes.color, top = new THREE.Color(colour)
  for (let i = 0; i < n.count; i++) if (n.getY(i) > from) c.setXYZ(i, top.r, top.g, top.b)
  return g
}

export const join = (parts: Geo[]): Geo => mergeGeometries(parts.map(plain))!

const post = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides).translate(0, h / 2, 0)
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0)
const bead = (r: number, detail = 1) => new THREE.IcosahedronGeometry(r, detail)

/** A slightly lumpy, faceted ball: a crown of leaves or a stone. */
function lump(r: number, detail = 2): Geo {
  const g = new THREE.IcosahedronGeometry(r, detail), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r
    const n = 1 + 0.07 * Math.sin(x * 5.1 + z * 3.3) + 0.06 * Math.sin(y * 6.2 + x * 4.1)
    p.setXYZ(i, p.getX(i) * n, p.getY(i) * n * 0.92, p.getZ(i) * n)
  }
  const out = plain(g)
  out.computeVertexNormals()
  return out
}

/** One leaf along +z: it climbs by `up`, then hangs by `droop`, and is folded along its middle. */
function leaf(length: number, width: number, up: number, droop: number, parts = 4): Geo {
  const pts: number[] = []
  const slice = (t: number) => ({ w: width * Math.sin(Math.PI * Math.pow(Math.min(1, t * 0.96 + 0.04), 0.75)), y: up * t - droop * t * t, z: length * t })
  for (let i = 0; i < parts; i++) {
    const a = slice(i / parts), b = slice((i + 1) / parts)
    for (const side of [-1, 1]) {
      const A = [0, a.y, a.z], B = [side * a.w, a.y + a.w * 0.22, a.z], D = [0, b.y, b.z], E = [side * b.w, b.y + b.w * 0.22, b.z]
      for (const v of side > 0 ? [A, D, B, B, D, E] : [A, B, D, B, E, D]) pts.push(...v)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  g.computeVertexNormals()
  return g
}

const crown = (balls: [number, number, number, number][], dark: string, light: string, detail: number): Geo[] =>
  balls.map(([x, y, z, r]) => paint(at(lump(r, detail), [x, y, z], [0, rnd() * TAU, 0]), dark, light))

const fruit = (n: number, reach: number, y: number, r: number, colour: string): Geo[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * TAU + rnd() * 0.6, e = rnd() - 0.35
    return paint(at(bead(r, 0), [Math.cos(a) * Math.cos(e) * reach, y + Math.sin(e) * reach * 0.85, Math.sin(a) * Math.cos(e) * reach]), colour)
  })

// ---------- plants ----------
// `fine` is false when there are many plants on the farm: fewer leaves each, the same outline.

interface Cane { lean: number; height: number; leaves: number; colours: string[]; stem: string; leaf: [number, number, number, number]; fine: boolean }

/** A leaning stem with leaves down both sides, as cardamom and ginger grow. */
function cane(angle: number, c: Cane): Geo[] {
  const out: Geo[] = [], sin = Math.sin(angle), cos = Math.cos(angle), parts = c.fine ? 4 : 2
  const on = (t: number): [number, number] => [c.lean * Math.pow(t, 1.7), c.height * t * (1.12 - 0.12 * t * t)]
  for (let i = 0; i < parts; i++) {
    const [r0, y0] = on(i / parts), [r1, y1] = on((i + 1) / parts)
    out.push(paint(at(post(0.011, 0.014, Math.hypot(r1 - r0, y1 - y0) * 1.05, c.fine ? 5 : 3), [sin * r0, y0, cos * r0], [Math.atan2(r1 - r0, y1 - y0), angle, 0]), c.stem))
  }
  const [length, width, up, droop] = c.leaf
  for (let i = 0; i < c.leaves; i++) {
    const t = 0.32 + (0.68 * i) / (c.leaves - 1), [r, y] = on(t), last = i === c.leaves - 1
    const side = last ? angle : angle + (i % 2 ? 1 : -1) * (1.05 + rnd() * 0.3)
    out.push(paint(at(leaf(length * (1.05 - 0.25 * t), width, last ? up * 1.7 : up, droop, c.fine ? 4 : 2), [sin * r, y, cos * r], [0, side, 0]), pick(c.colours)))
  }
  return out
}

const cardamom = (fine: boolean, dry = false): Geo => {
  const n = fine ? 7 : 5
  return join(Array.from({ length: n }, (_, i) => cane((i / n) * TAU + rnd() * 0.5, {
    lean: (dry ? 0.2 : 0.14) + rnd() * 0.12, height: (dry ? 0.2 : 0.5) + rnd() * 0.2, leaves: fine ? 6 : 4, fine,
    stem: dry ? '#8c5d33' : '#4c9a4a', colours: dry ? ['#a9763f', '#c08d4f', '#8c5d33', '#d0a366'] : ['#3a9f52', '#4bb35e', '#6cc873', '#338f4d'],
    leaf: dry ? [0.22, 0.036, 0.02, 0.24] : [0.3, fine ? 0.05 : 0.066, 0.1, 0.17],
  })).flat())
}

const pepper = (fine: boolean): Geo => {
  const out = [paint(post(0.05, 0.07, 1.25, 6), '#8c6a4c')], n = fine ? 34 : 14
  for (let i = 0; i < n; i++) {
    const a = i * 2.4
    out.push(paint(at(leaf(fine ? 0.17 : 0.2, fine ? 0.075 : 0.12, 0.05, 0.12, 2), [Math.sin(a) * 0.055, 0.05 + (i / n) * 1.08, Math.cos(a) * 0.055], [0, a, 0]), pick(['#2c8a49', '#3b9f55', '#1f7340', '#62b765'])))
  }
  out.push(...crown([[0, 1.34, 0, 0.23], [0.13, 1.26, 0.06, 0.14]], '#3a8a44', '#8acb5f', 1))
  if (fine) for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) {
    const a = i * 2.1
    out.push(paint(at(bead(0.02, 0), [Math.sin(a) * 0.13, 0.25 + i * 0.1 - k * 0.035, Math.cos(a) * 0.13]), k ? '#6fae3c' : '#d8402c'))
  }
  return join(out)
}

const coffee = (fine: boolean): Geo => {
  const out = [paint(post(0.018, 0.026, 0.66, 5), '#6f5138')], levels = fine ? 5 : 4, each = fine ? 6 : 5
  for (let k = 0; k < levels; k++) for (let i = 0; i < each; i++) {
    const y = 0.14 + (k * 0.6) / levels, a = (i / each) * TAU + k * 0.5, reach = 0.3 - k * 0.035
    out.push(paint(at(leaf(reach, fine ? 0.07 : 0.09, 0.08, 0.13, fine ? 3 : 2), [0, y, 0], [0, a, 0]), pick(['#1f6b3b', '#2b8147', '#37934f'])))
    if (i % 2 && k < 4) out.push(paint(at(bead(0.03, fine ? 1 : 0), [Math.sin(a) * reach * 0.42, y + 0.035, Math.cos(a) * reach * 0.42]), pick(['#d8362a', '#e4572e'])))
  }
  return join(out)
}

const citrus = (fine: boolean): Geo => join([
  paint(post(0.035, 0.05, 0.34, 6), '#7b5a41'),
  ...crown([[0, 0.56, 0, 0.3], [0.17, 0.46, 0.08, 0.2], [-0.15, 0.47, -0.1, 0.2]], '#2f7a3a', '#6fbf4f', fine ? 2 : 1),
  ...fruit(fine ? 11 : 7, 0.33, 0.54, 0.048, '#ff9b21'),
])

const banana = (fine: boolean): Geo => join([
  paint(post(0.05, 0.08, 0.62, 7), '#8fae5a', '#b9cf7a'),
  ...Array.from({ length: 7 }, (_, i) => paint(at(leaf(0.72, 0.13, 0.42 - (i % 2) * 0.12, 0.62, fine ? 6 : 4), [0, 0.58, 0], [0, (i / 7) * TAU + rnd() * 0.3, 0]), pick(['#58b04c', '#74c257', '#469b45']))),
])

const broadleaf = (fine: boolean): Geo => join([
  paint(post(0.08, 0.13, 1.05, 7), '#7a563c', '#8f6a4b'),
  ...crown([[0, 1.5, 0, 0.6], [0.4, 1.3, 0.15, 0.4], [-0.4, 1.32, 0.18, 0.42], [0.05, 1.3, -0.42, 0.42], [0.08, 1.9, 0.05, 0.36]], '#256b3a', '#69b552', fine ? 2 : 1),
  ...fruit(fine ? 8 : 5, 0.72, 1.5, 0.055, '#e0b23c'),
])

const palm = (fine: boolean): Geo => join([
  paint(post(0.032, 0.05, 1.9, 6), '#b9ab93', '#8fae74'),
  ...Array.from({ length: 9 }, (_, i) => paint(at(leaf(0.66, 0.065, 0.3, 0.58, fine ? 5 : 3), [0, 1.88, 0], [0, (i / 9) * TAU + rnd() * 0.3, 0]), pick(['#3f9450', '#57aa58', '#2e7f45']))),
  ...fruit(6, 0.1, 1.78, 0.038, '#f09a2c'),
])

const slim = (fine: boolean): Geo => join([
  paint(post(0.05, 0.09, 0.7, 7), '#7f6a56'),
  ...crown([[0, 0.95, 0, 0.36], [0, 1.35, 0, 0.31], [0, 1.72, 0, 0.22]], '#3a7d5a', '#86c08a', fine ? 2 : 1),
])

const pineapple = (fine: boolean): Geo => {
  const out: Geo[] = [], n = fine ? 13 : 8
  for (let i = 0; i < n; i++) out.push(paint(at(leaf(0.3, 0.028, 0.26, 0.2, 3), [0, 0, 0], [0, i * 2.4, 0]), pick(['#5fa67c', '#7cba86', '#4a9170'])))
  out.push(paint(at(bead(0.085, 1), [0, 0.24, 0], [0, 0, 0], [0.85, 1.2, 0.85]), '#c98a2c', '#eab344'))
  for (let i = 0; i < 6; i++) out.push(paint(at(leaf(0.1, 0.02, 0.16, 0.04, 2), [0, 0.32, 0], [0, i, 0]), '#4c9a5b'))
  return join(out)
}

const clump = (fine: boolean): Geo => join(Array.from({ length: fine ? 12 : 8 }, (_, i) =>
  paint(at(leaf(0.12 + rnd() * 0.1, 0.026, 0.32 + rnd() * 0.12, 0.1, fine ? 3 : 2), [0, 0, 0], [0, (i / 12) * TAU * 1.6 + rnd(), 0]), pick(['#8ccf4d', '#6fba45', '#a5da66']))))

const cover = (fine: boolean): Geo => {
  const out: Geo[] = []
  for (let i = 0; i < (fine ? 11 : 6); i++) {
    const a = i * 2.4, r = 0.068 * Math.sqrt(i)
    out.push(paint(at(lump(fine ? 0.062 : 0.08, fine ? 1 : 0), [Math.cos(a) * r, 0.045, Math.sin(a) * r]), '#3d9a45', '#7fcf62'))
    if (i % 3 === 0) out.push(paint(at(bead(0.026, 0), [Math.cos(a) * r, 0.115, Math.sin(a) * r]), '#ffd23f'))
  }
  return join(out)
}

/** The same plant dead: browned and sunken. */
function dried(g: Geo): Geo {
  const out = g.clone(), c = out.attributes.color, p = out.attributes.position
  for (let i = 0; i < c.count; i++) {
    const light = (c.getX(i) + c.getY(i) + c.getZ(i)) / 3
    c.setXYZ(i, 0.16 + light * 1.05, 0.085 + light * 0.62, 0.03 + light * 0.3)
    p.setY(i, p.getY(i) * 0.8)
  }
  return out
}

const MAKE: Record<Kind, (fine: boolean) => Geo> = { cardamom, pepper, coffee, citrus, banana, broadleaf, palm, slim, pineapple, clump, cover }

export interface PlantModel { geo: Geo; /** its own height */ h: number }

/** Plant shapes, made the first time each is needed. Two versions of a plant keep a row from looking stamped. */
export function plantModels() {
  const kept = new Map<string, PlantModel>()
  return {
    get(kind: Kind, dead: boolean, fine: boolean, version = 0): PlantModel {
      const key = `${kind}|${dead}|${fine}|${dead ? 0 : version % 2}`
      let model = kept.get(key)
      if (!model) {
        rnd = seeded(kind.length * 31 + (version % 2) * 17 + (dead ? 5 : 0))
        const geo = dead ? (kind === 'cardamom' ? cardamom(fine, true) : dried(MAKE[kind](fine))) : MAKE[kind](fine)
        geo.computeBoundingBox()
        // A dead plant is measured against the living one, so it looks shrunken rather than small.
        const h = dead ? this.get(kind, false, fine).h : geo.boundingBox!.max.y
        kept.set(key, model = { geo, h })
      }
      return model
    },
    dispose() { kept.forEach(m => m.geo.dispose()) },
  }
}

// ---------- ground ----------

/** A rounded rectangle's edge, seen from above. */
function edge(halfW: number, halfD: number, wave = 0, steps = 96): THREE.Shape {
  const s = new THREE.Shape(), n = 7
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * TAU, c = Math.cos(a), d = Math.sin(a)
    const r = 1 / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(d), n), 1 / n), w = wave * (Math.sin(a * 5 + 1) + 0.6 * Math.sin(a * 9))
    const x = c * r * (halfW + w), z = d * r * (halfD + w)
    if (i) s.lineTo(x, -z)
    else s.moveTo(x, -z)
  }
  s.closePath()
  return s
}

function slab(shape: THREE.Shape, depth: number, bevel: number, y: number, side: string, top: string): Geo {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4 })
  g.rotateX(-Math.PI / 2).translate(0, y - depth - bevel, 0)
  return paintTop(paint(g, side), top)
}

function sheet(points: [number, number][], y: number, colour: string): Geo {
  const s = new THREE.Shape()
  points.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)))
  s.closePath()
  return paint(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, y, 0), colour)
}

function puddle(a: number, b: number, y: number, colour: string, wobble = 0.05, x = 0, z = 0): Geo {
  return sheet(Array.from({ length: 48 }, (_, i): [number, number] => {
    const t = (i / 48) * TAU, r = 1 + wobble * Math.sin(t * 3 + 1) + wobble * 0.6 * Math.sin(t * 5)
    return [x + Math.cos(t) * a * r, z + Math.sin(t) * b * r]
  }), y, colour)
}

export interface GroundPlan {
  halfW: number; halfD: number
  /** Depth of the waiting bench in front, or 0. */
  bench: number
  zones: [number, number][][]
  soils: { x: number; z: number; w: number; d: number; turn: number }[]
}

const ZONE_GREENS = ['#9dd27c', '#7cba62', '#a9d886', '#72b05d', '#93cb74']

/** The island: grass on red laterite earth, the person's zones as patches of grass, and soil under each planting. */
export function ground(plan: GroundPlan): Geo {
  rnd = seeded(11)
  const { halfW, halfD, bench } = plan, rim = 0.55, parts: Geo[] = []
  const w = halfW + rim, d = halfD + rim + bench / 2, shift = bench / 2
  const layers: [number, number, number, number, string, string, number][] = [
    [w, d, 1.2, 0.3, '#b0633f', '#86c468', 0.05], [w * 0.92, d * 0.92, 1.1, 0.5, '#8c4b30', '#8c4b30', 0.16], [w * 0.66, d * 0.66, 0.9, 0.6, '#74402b', '#74402b', 0.3],
  ]
  layers.forEach(([lw, ld, depth, bevel, side, top, wave], i) => parts.push(slab(edge(lw, ld, wave), depth, bevel, [0, -1.5, -2.9][i], side, top).translate(0, 0, shift)))
  for (const [x, z, a, b, colour] of [[0.3, 0.2, 0.52, 0.4, '#8fcc70'], [-0.55, -0.5, 0.34, 0.3, '#7fbe62'], [-0.45, 0.62, 0.3, 0.24, '#8fcc70'], [0.62, -0.55, 0.26, 0.32, '#7fbe62']] as const) {
    parts.push(puddle(a * halfW, b * halfD, 0.004, colour, 0.09, x * halfW, z * halfD))
  }
  plan.zones.forEach((z, i) => parts.push(sheet(z, 0.008 + i * 0.0015, ZONE_GREENS[i % ZONE_GREENS.length])))
  plan.soils.forEach((s, i) => {
    const across = Math.min(s.w, s.d)
    parts.push(paint(at(new THREE.BoxGeometry(s.w, 0.12, s.d), [s.x, 0.02 + (i % 5) * 0.002, s.z], [0, -s.turn, 0]), '#8a4a2f', across > 0.5 ? '#a55a38' : '#9a5233'))
  })
  if (bench) {
    parts.push(paint(at(box(halfW * 2 + 0.2, 0.07, bench - 0.35), [0, 0, halfD + bench / 2 + 0.1]), '#c98d5a', '#ead3a2'))
  }
  // Grass tufts and small flowers round the rim only: whatever stands on the land itself is in the records.
  for (let i = 0; i < 80; i++) {
    const a = rnd() * TAU, c = Math.cos(a), s = Math.sin(a), r = 1 / Math.pow(Math.pow(Math.abs(c), 7) + Math.pow(Math.abs(s), 7), 1 / 7)
    const x = c * r * (halfW + 0.28 + rnd() * 0.3), z = s * r * (d - 0.02 - rnd() * 0.25) + shift
    for (let k = 0; k < 3; k++) parts.push(paint(at(leaf(0.05, 0.016, 0.16 + rnd() * 0.1, 0.02, 2), [x, 0, z], [0, k * 2 + rnd(), 0]), pick(['#5fa84a', '#79bd57', '#4d9643'])))
    if (i % 6 === 0) parts.push(paint(at(bead(0.045, 0), [x + 0.06, 0.14, z]), pick(['#fff3c9', '#ffd23f', '#f39ab0'])))
    if (i % 11 === 0) parts.push(paint(at(lump(0.12 + rnd() * 0.08, 1), [x, 0.02, z], [0, rnd() * 6, 0], [1.1, 0.7, 1]), '#a9a497', '#dcd7c9'))
  }
  return join(parts)
}

/** Limewashed walls, a tiled roof, a porch and a water tank. Faces the viewer. */
export function shed(): Geo {
  const parts: Geo[] = [], add = (g: Geo, colour: string, top?: string) => parts.push(paint(g, colour, top))
  add(box(2.5, 0.1, 2), '#b7a58c')
  add(at(box(2, 0.95, 1.45), [0, 0.1, -0.1]), '#f6efe0', '#fff8ea')
  const gable = new THREE.Shape()
  gable.moveTo(-0.725, 0); gable.lineTo(0.725, 0); gable.lineTo(0, 0.55); gable.closePath()
  add(at(new THREE.ExtrudeGeometry(gable, { depth: 1.98, bevelEnabled: false }).translate(0, 0, -0.99), [0, 1.05, -0.1], [0, Math.PI / 2, 0]), '#f1e6d0')
  const slope = Math.atan2(0.55, 0.725)
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const t = ((i + 0.5) / 6) * 1.13
    add(at(new THREE.BoxGeometry(2.4, 0.06, 0.22), [0, 1.66 - t * Math.sin(slope) + (i % 2) * 0.008, -0.1 + side * t * Math.cos(slope)], [side * slope, 0, 0]), i % 2 ? '#c9502f' : '#d85f39')
  }
  add(at(post(0.05, 0.05, 2.42), [1.21, 1.67, -0.1], [0, 0, Math.PI / 2]), '#b54427')
  add(at(new THREE.BoxGeometry(1.6, 0.05, 0.62), [0, 0.98, 0.93], [0.3, 0, 0]), '#d2573a')
  for (const x of [-0.7, 0.7]) add(at(post(0.03, 0.03, 0.86, 6), [x, 0.1, 1.14]), '#8b6a4d')
  add(at(box(0.4, 0.66, 0.05), [-0.1, 0.1, 0.63]), '#3c7f86')
  for (const x of [0.6, -0.72]) add(at(box(0.34, 0.3, 0.05), [x, 0.42, 0.63]), '#4f98a0')
  add(at(box(0.8, 0.1, 0.8), [1.75, 0, -0.25]), '#b7a58c')
  add(at(post(0.36, 0.36, 0.72, 16), [1.75, 0.1, -0.25]), '#2b6f8f', '#3f8fb0')
  add(at(post(0.38, 0.38, 0.06, 16), [1.75, 0.82, -0.25]), '#235c77')
  return join(parts)
}

export const POND = { a: 1.5, b: 1.02 }

/** The pond's stone rim and its bed. The water is a separate sheet that shrinks as the level drops. */
export function pondRim(): Geo {
  rnd = seeded(23)
  const { a, b } = POND, parts = [puddle(a + 0.26, b + 0.26, 0.03, '#d9b98a', 0.03), puddle(a + 0.02, b + 0.02, 0.036, '#6f4a35', 0.03)]
  for (let i = 0; i < 26; i++) {
    const t = (i / 26) * TAU
    if (i % 9 !== 4) parts.push(paint(at(lump(0.11 + rnd() * 0.07, 1), [Math.cos(t) * (a + 0.13), 0.03, Math.sin(t) * (b + 0.13)], [0, rnd() * 6, 0], [1.15, 0.7, 1]), '#a9a497', '#dcd7c9'))
  }
  for (const [x, z] of [[-1.55, 0.4], [-1.4, 0.65], [1.5, 0.65]]) for (let i = 0; i < 6; i++) parts.push(paint(at(leaf(0.1, 0.02, 0.5 + rnd() * 0.2, 0.06, 3), [x, 0.02, z], [0, i + rnd(), 0]), pick(['#4b9d4b', '#79bf57'])))
  return join(parts)
}

export const water = (): Geo => join([puddle(POND.a, POND.b, 0, '#4fb3c4', 0.03), puddle(0.75, 0.34, 0.006, '#86d3da', 0.08, -0.3, -0.15), puddle(0.3, 0.13, 0.006, '#9fdde2', 0.08, 0.75, 0.35)])

export const fish = (colour: string): Geo => join([
  paint(at(bead(0.1, 1), [0, 0, 0], [0, 0, 0], [0.55, 0.4, 1.25]), colour),
  paint(at(leaf(0.13, 0.06, 0, 0, 2), [0, 0, -0.11], [0, Math.PI, 0]), colour),
])

/** The helper who walks to whatever is being looked at: straw hat and blue shirt. */
export const helper = (): Geo => join([
  ...[-0.055, 0.055].map(x => paint(at(post(0.055, 0.06, 0.2), [x, 0, 0]), '#4b5568')),
  paint(at(post(0.1, 0.135, 0.3, 12), [0, 0.18, 0]), '#2f7fb8', '#4aa0d6'),
  ...[-1, 1].map(s => paint(at(post(0.035, 0.035, 0.24, 6), [s * 0.14, 0.22, 0.02], [0.25, 0, s * 0.25]), '#a86b46')),
  paint(at(bead(0.105, 2), [0, 0.58, 0]), '#b0744d'),
  paint(at(post(0.22, 0.235, 0.025, 18), [0, 0.635, 0]), '#e8c879'),
  paint(at(post(0.07, 0.13, 0.1, 14), [0, 0.65, 0]), '#f0d48a'),
])
