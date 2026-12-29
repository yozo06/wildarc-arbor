import * as THREE from 'three'
import type { Picture } from './land'
import type { Kind } from './kinds'
import { fish, ground, helper as helperShape, plantModels, POND, pondRim, shed as shedShape, water as waterShape } from './models'

// The moving picture of the farm. It knows shapes and places, never records: LivingFarm hands it a Picture and
// says what to look at. It draws only while something is happening, and stops a few seconds after to save battery.

export interface Look {
  /** Where to look, in drawing units. Left out, the camera looks over the whole land and can be dragged about. */
  at?: { x: number; y: number; z: number; distance: number; tilt?: number }
  /** Pixels of the canvas hidden at its top and bottom by words and buttons. */
  top: number
  bottom: number
}

export interface FarmScene {
  show(picture: Picture): void
  look(look: Look): void
  /** Rings one plant and dims its bed around it. */
  single(code: string | null): void
  walkTo(x: number, z: number): void
  cheer(x: number, z: number): void
  setEvening(on: boolean): void
  setWater(level: 'full' | 'half' | 'low'): void
  /** Where a point of the farm is on the canvas. */
  project(x: number, y: number, z: number): [number, number]
  /** Where on the land a point of the canvas is. */
  groundAt(px: number, py: number): [number, number] | null
  portrait(kind: Kind, dead?: boolean): string
  heightOf(code: string): { x: number; z: number; h: number } | null
  resize(): void
  wake(): void
  dispose(): void
}

export interface SceneEvents { onFrame(): void; onTap(px: number, py: number): void }
type Renderer = Pick<THREE.WebGLRenderer, 'render' | 'setSize' | 'setPixelRatio' | 'dispose' | 'shadowMap'>

const makeRenderer = (canvas: HTMLCanvasElement): Renderer => {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  r.setClearColor(0, 0)
  r.shadowMap.type = THREE.PCFSoftShadowMap
  return r
}

const TURN = 0.4 // how far round from due south the camera stands
const TILT = 0.92 // how steeply it looks down on the whole land
const AWAKE_FOR = 9000
const MANY = 140 // from here on, plants get the simpler shapes, except in the smallest beds
const FEW = 14
const DAY = { sun: new THREE.Color('#fff1dc'), sky: new THREE.Color('#eaf4ff'), sunK: 2.9, skyK: 1.75 }
const EVENING = { sun: new THREE.Color('#a9b8ff'), sky: new THREE.Color('#8d9be0'), sunK: 1.1, skyK: 1.15 }
const WATER = { full: 1, half: 0.8, low: 0.56 }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

interface Live { mesh: THREE.InstancedMesh; index: number; x: number; z: number; s: number; h: number; turn: number; grow: number; near: number; bed: string; look: string }

export function createFarmScene(canvas: HTMLCanvasElement, events: SceneEvents, renderer: Renderer = makeRenderer(canvas)): FarmScene {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 1, 260)
  const paintwork = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false

  // ---------- light ----------
  const sky = new THREE.HemisphereLight(DAY.sky, '#d9c39a', DAY.skyK), sun = new THREE.DirectionalLight(DAY.sun, DAY.sunK)
  sun.position.set(-7, 15, 7)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -11.5, right: 11.5, top: 11.5, bottom: -11.5, near: 1, far: 40 })
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.03
  const lamp = new THREE.PointLight('#ffb45c', 0, 7, 1.4)
  scene.add(sky, sun, lamp)

  const solid = (geo: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geo, paintwork)
    m.castShadow = m.receiveShadow = true
    scene.add(m)
    return m
  }

  // ---------- things that are always there ----------
  const models = plantModels()
  const land = solid(new THREE.BufferGeometry())
  land.castShadow = false
  const hut = solid(shedShape()), rim = solid(pondRim()), pool = solid(waterShape())
  pool.castShadow = false
  const swimmers = ['#ff8a3c', '#ffc04d', '#ff6f4a'].map(c => { const m = solid(fish(c)); m.castShadow = false; return m })
  const person = solid(helperShape())
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffc233', transparent: true, depthWrite: false }))
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.26, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ffc233' }))
  ring.visible = arrow.visible = false
  scene.add(ring, arrow)

  const PIECES = 60
  const paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 0.07), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), PIECES)
  paper.visible = paper.frustumCulled = false
  const PARTY = ['#ffc233', '#4bb35e', '#ff8a3c', '#ffffff', '#8bd169'].map(c => new THREE.Color(c))
  for (let i = 0; i < PIECES; i++) paper.setColorAt(i, PARTY[i % PARTY.length])
  scene.add(paper)
  const bits = Array.from({ length: PIECES }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 }))
  let partyFor = 9

  // ---------- plants ----------
  const live = new Map<string, Live>()
  let groups: THREE.InstancedMesh[] = [], landKey = '', picture: Picture | null = null, one: string | null = null, settled = false
  const put = new THREE.Object3D()

  function showPlants(pic: Picture) {
    const inBed = new Map<string, number>()
    for (const p of pic.plants) inBed.set(p.bed, (inBed.get(p.bed) ?? 0) + 1)
    const isFine = (p: Picture['plants'][number]) => pic.plants.length < MANY || inBed.get(p.bed)! <= FEW
    const before = new Map(live), byShape = new Map<string, Picture['plants']>()
    groups.forEach(g => { scene.remove(g); g.dispose() })
    groups = []
    live.clear()
    pic.plants.forEach((p, i) => {
      const key = `${p.kind}|${p.dead}|${i % 2}|${isFine(p)}`
      byShape.set(key, [...(byShape.get(key) ?? []), p])
    })
    for (const [key, plants] of byShape) {
      const [kind, dead, version, fine] = key.split('|'), model = models.get(kind as Kind, dead === 'true', fine === 'true', Number(version))
      const mesh = new THREE.InstancedMesh(model.geo, paintwork, plants.length)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      plants.forEach((p, index) => {
        const old = before.get(p.code), look = `${p.kind}|${p.dead}`
        live.set(p.code, {
          mesh, index, x: p.x, z: p.z, s: p.h / model.h, h: p.h, bed: p.bed, look, near: old?.near ?? 1,
          turn: (hash(p.code) % 628) / 100, grow: !settled || still ? 1 : !old ? 0 : old.look === look ? old.grow : 0.35,
        })
      })
      scene.add(mesh)
      groups.push(mesh)
    }
    settled = true
    moving = true
  }

  const hash = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h }

  let moving = true
  function growPlants(dt: number) {
    if (!moving) return
    const target = one ? live.get(one) : null
    moving = false
    for (const [code, v] of live) {
      if (v.grow < 1) v.grow = Math.min(1, v.grow + dt * 2.2)
      const near = !target || v.bed !== target.bed ? 1 : code === one ? 1.12 : 0.55
      v.near = still || Math.abs(near - v.near) < 0.005 ? near : v.near + (near - v.near) * Math.min(1, dt * 7)
      if (v.grow < 1 || v.near !== near) moving = true
      const bounce = v.grow < 1 ? 1 - Math.pow(1 - v.grow, 3) * Math.cos(v.grow * 5) : 1
      put.position.set(v.x, 0.02, v.z)
      put.rotation.set(0, v.turn, 0)
      put.scale.setScalar(v.s * Math.max(0.02, bounce) * v.near)
      put.updateMatrix()
      v.mesh.setMatrixAt(v.index, put.matrix)
    }
    for (const g of groups) g.instanceMatrix.needsUpdate = true
  }

  // ---------- camera ----------
  let W = 1, H = 1
  const cam = { x: 0, y: 0, z: 0, d: 60, tilt: TILT, mid: 0.5 }, goal = { ...cam }
  /** How the person has moved the view of the whole land. */
  const free = { x: 0, z: 0, zoom: 1, turn: 0 }
  let looking: Look = { top: 0, bottom: 0 }, placed = false

  const homeDistance = () => {
    const f = picture?.frame, w = f ? f.halfW : 7, d = f ? f.halfD + (picture!.bench ? 1 : 0) : 7
    const across = (w * Math.cos(TURN) + d * Math.sin(TURN) + 0.7) * 2, deep = (w * Math.sin(TURN) + d * Math.cos(TURN)) * 2 * Math.sin(TILT) + 2.2
    const room = Math.max(0.35, (H - looking.top - looking.bottom) / H), t = 2 * Math.tan((15 * Math.PI) / 180)
    return Math.max(across / (t * Math.min(1.7, W / H)), deep / (t * room), 12)
  }
  function aim() {
    const mid = (looking.top + Math.max(looking.top + 120, H - looking.bottom)) / 2 / H, a = looking.at
    if (a) Object.assign(goal, { x: a.x, y: a.y, z: a.z, d: a.distance * Math.max(1, 0.5 / (W / H)), tilt: a.tilt ?? 0.6, mid })
    else Object.assign(goal, { x: free.x, y: 0, z: free.z + (picture?.bench ? 0.6 * free.zoom : 0), d: homeDistance() * free.zoom, tilt: TILT, mid })
  }
  function place(k: number) {
    for (const key of Object.keys(goal) as (keyof typeof goal)[]) cam[key] += (goal[key] - cam[key]) * k
    const a = TURN + free.turn, flat = cam.d * Math.cos(cam.tilt)
    camera.position.set(cam.x + flat * Math.sin(a), cam.y + cam.d * Math.sin(cam.tilt), cam.z + flat * Math.cos(a))
    camera.lookAt(cam.x, cam.y, cam.z)
    camera.aspect = W / H
    camera.setViewOffset(W, H, 0, (0.5 - cam.mid) * H, W, H)
    camera.updateMatrixWorld()
  }

  // ---------- fingers: drag to move, pinch to zoom, twist to turn, tap to choose ----------
  const fingers = new Map<number, [number, number]>()
  let grip: { x: number; y: number; moved: boolean; gap: number; angle: number } | null = null
  const spread = () => { const [a, b] = [...fingers.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: Math.hypot(a[0] - b[0], a[1] - b[1]), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) } }
  const here = (e: PointerEvent | WheelEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const pan = (dx: number, dy: number) => {
    const per = (2 * cam.d * Math.tan((15 * Math.PI) / 180)) / H, a = TURN + free.turn, f = picture?.frame
    const u = -dx * per, v = (-dy * per) / Math.sin(cam.tilt)
    free.x = clamp(free.x + u * Math.cos(a) + v * Math.sin(a), -(f?.halfW ?? 7), f?.halfW ?? 7)
    free.z = clamp(free.z - u * Math.sin(a) + v * Math.cos(a), -(f?.halfD ?? 7), f?.halfD ?? 7)
  }
  const zoomBy = (k: number) => { free.zoom = clamp(free.zoom * k, 0.12, 1.2) }
  const down = (e: PointerEvent) => {
    fingers.set(e.pointerId, here(e))
    try { canvas.setPointerCapture(e.pointerId) } catch { /* the finger has already left */ }
    const [x, y] = here(e)
    grip = fingers.size > 1 ? { ...spread(), moved: true } : { x, y, moved: false, gap: 0, angle: 0 }
    wake()
  }
  const move = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId) || !grip) return
    const p = here(e)
    fingers.set(e.pointerId, p)
    if (fingers.size > 1) {
      const s = spread(), d = s.angle - grip.angle
      if (!looking.at) {
        zoomBy(grip.gap / Math.max(20, s.gap))
        free.turn -= Math.atan2(Math.sin(d), Math.cos(d))
        pan(s.x - grip.x, s.y - grip.y)
      }
      grip = { ...s, moved: true }
    } else {
      if (!grip.moved && Math.hypot(p[0] - grip.x, p[1] - grip.y) < 8) return
      if (!looking.at) pan(p[0] - grip.x, p[1] - grip.y)
      grip = { ...grip, x: p[0], y: p[1], moved: true }
    }
    aim()
    wake()
  }
  const up = (e: PointerEvent) => {
    const tapped = e.type === 'pointerup' && fingers.size === 1 && grip && !grip.moved
    fingers.delete(e.pointerId)
    if (tapped) events.onTap(...here(e))
    const left = [...fingers.values()][0]
    grip = left ? { x: left[0], y: left[1], moved: true, gap: 0, angle: 0 } : null
  }
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (looking.at) return
    zoomBy(Math.exp(e.deltaY * 0.001))
    aim()
    wake()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('wheel', wheel, { passive: false })

  // ---------- every frame ----------
  let level = 1, levelGoal = 1, dusk = 0, duskGoal = 0
  let called: [number, number] | null = null, rest = 1, leg = 0
  let running = 0, last = 0, awakeUntil = 0, frames = 0, slow = 0.016, quality = 2, gone = false

  function stroll(dt: number, time: number) {
    const f = picture?.frame
    if (!f) return
    const e = 0.32, corners: [number, number][] = [[-f.halfW - e, f.halfD + e * 0.2], [0, f.halfD + e * 0.2], [f.halfW + e, f.halfD * 0.4], [f.halfW + e, -f.halfD * 0.3]]
    if (!called && (rest -= dt) <= 0) { leg = (leg + 1) % corners.length; rest = 6 + leg }
    const [x, z] = called ?? corners[leg], dx = x - person.position.x, dz = z - person.position.z, far = Math.hypot(dx, dz)
    if (far > 0.03) {
      const step = still ? 1 : Math.min(1, ((called ? Math.max(1.6, far * 1.8) : 0.5) * dt) / far)
      person.position.set(person.position.x + dx * step, still ? 0.02 : 0.02 + Math.abs(Math.sin(time * 9)) * 0.05, person.position.z + dz * step)
      person.rotation.y = Math.atan2(dx, dz)
    } else person.position.y = 0.02
  }

  function tick(now: number) {
    running = 0
    if (gone) return
    const dt = clamp((now - last) / 1000, 0.001, 0.05), time = now / 1000, ease = still ? 1 : Math.min(1, dt * 4.5)
    last = now
    frames++
    growPlants(dt)
    stroll(dt, time)

    level += (levelGoal - level) * Math.min(1, dt * 3)
    const p = picture?.pond
    if (p) {
      pool.scale.set(p.s * level, p.s, p.s * level)
      swimmers.forEach((f, i) => {
        const a = still ? i * 2 : time * (0.35 + i * 0.08) * (i % 2 ? -1 : 1) + i * 2.1, rx = (0.55 + i * 0.22) * level * p.s, rz = (0.35 + i * 0.13) * level * p.s
        f.position.set(p.x + Math.cos(a) * rx, 0.055 + 0.01 * p.s, p.z + Math.sin(a) * rz)
        f.rotation.y = Math.atan2(-Math.sin(a) * rx, Math.cos(a) * rz) + (i % 2 ? Math.PI : 0)
      })
    }
    const v = one ? live.get(one) : null
    ring.visible = arrow.visible = !!v
    if (v) {
      const bob = still ? 0 : Math.abs(Math.sin(time * 3.4)) * 0.12
      arrow.position.set(v.x, v.h * 1.12 + 0.12 + (0.16 + bob) * Math.min(1, v.h), v.z)
      arrow.scale.setScalar(clamp(v.h, 0.4, 1))
      ring.position.set(v.x, 0.095, v.z)
      ring.scale.setScalar(clamp(v.h * 0.36, 0.14, 0.7) * (1 + (still ? 0 : Math.sin(time * 4) * 0.08)))
    }
    if (partyFor < 2) {
      partyFor += dt
      bits.forEach((b, i) => {
        b.vy -= 5 * dt
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt
        put.position.set(b.x, b.y, b.z)
        put.rotation.set(b.spin + time * 5, b.spin, time * 4)
        put.scale.setScalar(Math.max(0.01, 1 - partyFor / 2))
        put.updateMatrix()
        paper.setMatrixAt(i, put.matrix)
      })
      paper.instanceMatrix.needsUpdate = true
    } else paper.visible = false

    dusk += (duskGoal - dusk) * (still ? 1 : Math.min(1, dt * 2.5))
    sun.intensity = DAY.sunK + (EVENING.sunK - DAY.sunK) * dusk
    sky.intensity = DAY.skyK + (EVENING.skyK - DAY.skyK) * dusk
    lamp.intensity = picture?.shed ? 14 * dusk * picture.shed.s : 0
    sun.color.copy(DAY.sun).lerp(EVENING.sun, dusk)
    sky.color.copy(DAY.sky).lerp(EVENING.sky, dusk)

    place(placed ? ease : 1)
    placed = true
    if (quality && frames % (quality === 2 ? 2 : 4) === 0) renderer.shadowMap.needsUpdate = true
    renderer.render(scene, camera)
    events.onFrame()

    // A phone that cannot keep up gets fewer pixels first, then no shadows.
    if (frames > 40) slow = slow * 0.96 + dt * 0.04
    if (slow > 0.03 && quality) {
      quality--
      slow = 0.016
      frames = 0
      if (!quality) { renderer.shadowMap.enabled = false; paintwork.needsUpdate = true }
      resize()
    }
    if (now < awakeUntil) run()
  }
  const run = () => { if (!running && !gone) running = requestAnimationFrame(tick) }
  function wake() {
    const now = performance.now()
    if (!running) last = now
    awakeUntil = now + AWAKE_FOR
    run()
  }

  function resize() {
    W = canvas.clientWidth || 390
    H = canvas.clientHeight || 700
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, [1, 1.5, 2][quality]))
    renderer.setSize(W, H, false)
    aim()
  }

  // ---------- portraits of each plant, for the buttons ----------
  const portraits = new Map<string, string>()
  const studio = new THREE.Scene(), lens = new THREE.PerspectiveCamera(28, 1, 0.1, 50), sitter = new THREE.Mesh(undefined, paintwork)
  const window_ = new THREE.DirectionalLight('#fff1dc', 2.9)
  window_.position.set(-3, 6, 5)
  studio.add(new THREE.HemisphereLight('#eaf4ff', '#d9c39a', 1.9), window_, sitter)
  function portrait(kind: Kind, dead = false): string {
    const key = `${kind}|${dead}`
    if (!portraits.has(key)) {
      const geo = models.get(kind, dead, true).geo, b = geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox!)
      const c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3())
      const d = (Math.max(z.y, Math.hypot(z.x, z.z) * 0.74) * 0.56) / Math.tan((14 * Math.PI) / 180)
      sitter.geometry = geo
      lens.position.set(c.x + d * 0.5, c.y + d * 0.34, c.z + d * 0.8)
      lens.lookAt(c)
      const shadows = renderer.shadowMap.enabled
      renderer.shadowMap.enabled = false
      renderer.setPixelRatio(1)
      renderer.setSize(200, 200, false)
      renderer.render(studio, lens)
      portraits.set(key, canvas.toDataURL('image/png'))
      renderer.shadowMap.enabled = shadows
      resize()
      if (placed) renderer.render(scene, camera)
    }
    return portraits.get(key)!
  }

  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), spot = new THREE.Vector3()
  resize()

  return {
    show(pic) {
      const key = JSON.stringify([pic.frame.halfW, pic.frame.halfD, pic.bench, pic.zones, pic.soils])
      const grew = picture && (picture.frame.halfW !== pic.frame.halfW || picture.frame.halfD !== pic.frame.halfD)
      picture = pic
      if (key !== landKey) {
        landKey = key
        land.geometry.dispose()
        land.geometry = ground({ halfW: pic.frame.halfW, halfD: pic.frame.halfD, bench: pic.bench, zones: pic.zones.map(z => z.points), soils: pic.soils })
      }
      if (grew) settled = false
      person.scale.setScalar(clamp(pic.frame.k * 3.6, 0.5, 1.1))
      hut.visible = !!pic.shed
      if (pic.shed) {
        hut.position.set(pic.shed.x, 0.02, pic.shed.z)
        hut.scale.setScalar(pic.shed.s)
        lamp.position.set(pic.shed.x, 0.8 * pic.shed.s + 0.3, pic.shed.z + 1.6 * pic.shed.s)
      }
      rim.visible = pool.visible = !!pic.pond
      swimmers.forEach(f => { f.visible = !!pic.pond })
      if (pic.pond) {
        rim.position.set(pic.pond.x, 0, pic.pond.z)
        rim.scale.setScalar(pic.pond.s)
        pool.position.set(pic.pond.x, 0.045, pic.pond.z)
        swimmers.forEach(f => f.scale.setScalar(pic.pond!.s))
      }
      showPlants(pic)
      if (!placed) person.position.set(-pic.frame.halfW - 0.32, 0.02, pic.frame.halfD)
      aim()
      wake()
    },
    look(next) { looking = next; if (!next.at) called = null; aim(); wake() },
    single(code) { one = code; moving = true; wake() },
    walkTo(x, z) { called = [x, z]; wake() },
    cheer(x, z) {
      if (still) return
      partyFor = 0
      paper.visible = true
      bits.forEach(b => { const a = Math.random() * 6.28, r = 0.5 + Math.random() * 1.6; Object.assign(b, { x, y: 0.7, z, vx: Math.cos(a) * r, vz: Math.sin(a) * r, vy: 2 + Math.random() * 2, spin: Math.random() * 9 }) })
      wake()
    },
    setEvening(on) { duskGoal = on ? 1 : 0; wake() },
    setWater(l) { levelGoal = WATER[l]; wake() },
    project(x, y, z) { spot.set(x, y, z).project(camera); return [((spot.x + 1) / 2) * W, ((1 - spot.y) / 2) * H] },
    groundAt(px, py) {
      ray.setFromCamera(new THREE.Vector2((px / W) * 2 - 1, 1 - (py / H) * 2), camera)
      const hit = ray.ray.intersectPlane(floor, spot)
      return hit ? [hit.x, hit.z] : null
    },
    portrait,
    heightOf(code) { const v = live.get(code); return v ? { x: v.x, z: v.z, h: v.h } : null },
    resize() { resize(); wake() },
    wake,
    dispose() {
      gone = true
      cancelAnimationFrame(running)
      for (const [name, fn] of [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['wheel', wheel]] as const) canvas.removeEventListener(name, fn as EventListener)
      models.dispose()
      scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); if (o instanceof THREE.InstancedMesh) o.dispose() } })
      paintwork.dispose()
      renderer.dispose()
    },
  }
}
