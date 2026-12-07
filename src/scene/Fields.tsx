import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Field } from '../world/layout'
import { fieldLocalToWorld, mulberry32, randomInField } from '../world/geometry'
import { makeCropTexture } from '../world/textures'

const ROW_SPACING: Record<string, number> = { corn: 0.76, soy: 0.76, wheat: 0.2, hay: 2.5, plowed: 0.9, pasture: 4 }

/** A grid mesh covering the field, draped on the terrain, with rows in the texture. */
function fieldGeometry(hm: Heightmap, f: Field, lift: number) {
  const cell = 3
  const nx = Math.max(2, Math.ceil(f.size[0] / cell))
  const nz = Math.max(2, Math.ceil(f.size[1] / cell))
  const geo = new THREE.PlaneGeometry(f.size[0], f.size[1], nx, nz)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const rowAngle = f.rowAngle ?? 0
  const ca = Math.cos(rowAngle), sa = Math.sin(rowAngle)
  const spacing = ROW_SPACING[f.crop]
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i)
    const lz = pos.getZ(i)
    const [wx, wz] = fieldLocalToWorld([lx, lz], f)
    pos.setXYZ(i, wx, sampleHeight(hm, wx, wz) + lift, wz)
    // u counts rows across, v runs along the rows (one tile per 4 m).
    const across = lx * ca - lz * sa
    const along = lx * sa + lz * ca
    uv.setXY(i, across / spacing, along / 4)
  }
  geo.computeVertexNormals()
  return geo
}

function FieldSurface({ hm, field }: { hm: Heightmap; field: Field }) {
  const { geometry, material } = useMemo(() => {
    const geometry = fieldGeometry(hm, field, field.crop === 'wheat' ? 0.7 : 0.12)
    const material = new THREE.MeshStandardMaterial({
      map: makeCropTexture(field.crop),
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    return { geometry, material }
  }, [hm, field])
  return <mesh geometry={geometry} material={material} receiveShadow />
}

/**
 * Row crops (corn, soy) as instanced row segments so they have real height
 * when flying low. Each segment is a few meters of one row.
 */
function CropRows({ hm, field }: { hm: Heightmap; field: Field }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const isCorn = field.crop === 'corn'
  const height = isCorn ? 2.2 : 0.7
  const segLen = isCorn ? 5 : 6
  const spacing = ROW_SPACING[field.crop]

  const { transforms, geometry, material } = useMemo(() => {
    const rand = mulberry32(field.id.length * 31 + field.center[0])
    const rowAngle = field.rowAngle ?? 0
    // Row direction in field-local space.
    const along: [number, number] = [Math.sin(rowAngle), Math.cos(rowAngle)]
    const across: [number, number] = [Math.cos(rowAngle), -Math.sin(rowAngle)]
    const halfW = field.size[0] / 2 - 1.5
    const halfD = field.size[1] / 2 - 1.5
    // Extent of the field measured across and along the rows.
    const extAcross = Math.abs(halfW * across[0]) + Math.abs(halfD * across[1])
    const extAlong = Math.abs(halfW * along[0]) + Math.abs(halfD * along[1])

    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    const yAxis = new THREE.Vector3(0, 1, 0)
    const out: THREE.Matrix4[] = []
    for (let a = -extAcross; a <= extAcross; a += spacing) {
      for (let b = -extAlong; b < extAlong; b += segLen) {
        const lx = across[0] * a + along[0] * (b + segLen / 2)
        const lz = across[1] * a + along[1] * (b + segLen / 2)
        if (Math.abs(lx) > halfW || Math.abs(lz) > halfD) continue
        const [wx, wz] = fieldLocalToWorld([lx, lz], field)
        const h = height * (0.9 + rand() * 0.2)
        p.set(wx, sampleHeight(hm, wx, wz) + h / 2 - 0.15, wz)
        q.setFromAxisAngle(yAxis, rowAngle - field.rotation + (rand() - 0.5) * 0.02)
        s.set(isCorn ? 0.5 : 0.45, h, segLen * 1.02)
        out.push(m.compose(p, q, s).clone())
      }
    }

    // Box with a darker base so rows read as rows from above.
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const colors: number[] = []
    const pos = geo.attributes.position as THREE.BufferAttribute
    const top = new THREE.Color(isCorn ? '#4e8a2c' : '#6aa03a')
    const bottom = new THREE.Color(isCorn ? '#2f5419' : '#3c6420')
    const c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      c.copy(bottom).lerp(top, pos.getY(i) + 0.5)
      colors.push(c.r, c.g, c.b)
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
    return { transforms: out, geometry: geo, material: mat }
  }, [hm, field, isCorn, height, segLen, spacing])

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    transforms.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [transforms])

  return <instancedMesh ref={ref} args={[geometry, material, transforms.length]} castShadow={isCorn} receiveShadow />
}

/** Where the round bales sit on a field (deterministic). Physics reuses it for colliders. */
export function baleTransforms(hm: Heightmap, field: Field): THREE.Matrix4[] {
  const rand = mulberry32(field.center[0] * 7 + 3)
  const count = field.bales ?? 0
  const out: THREE.Matrix4[] = []
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
  for (let i = 0; i < count; i++) {
    const lx = (rand() - 0.5) * (field.size[0] - 10)
    const lz = (rand() - 0.5) * (field.size[1] - 10)
    const [wx, wz] = field.outline ? randomInField(field, rand, 5) ?? field.center : fieldLocalToWorld([lx, lz], field)
    e.set(0, rand() * Math.PI, Math.PI / 2)
    q.setFromEuler(e)
    out.push(m.compose(new THREE.Vector3(wx, sampleHeight(hm, wx, wz) + 0.75, wz), q, new THREE.Vector3(1, 1, 1)).clone())
  }
  return out
}

/** Round hay bales scattered on the hay field and pasture. */
function HayBales({ hm, field }: { hm: Heightmap; field: Field }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const transforms = useMemo(() => baleTransforms(hm, field), [hm, field])

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    transforms.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [transforms])

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, transforms.length]} castShadow receiveShadow>
      <cylinderGeometry args={[0.8, 0.8, 1.5, 16]} />
      <meshStandardMaterial color="#c8a95c" roughness={1} />
    </instancedMesh>
  )
}

export function Fields({ hm }: { hm: Heightmap }) {
  return (
    <group>
      {layout.fields.map((f) => (
        <group key={f.id}>
          {f.surface !== false && <FieldSurface hm={hm} field={f} />}
          {(f.crop === 'corn' || f.crop === 'soy') && <CropRows hm={hm} field={f} />}
          {!!f.bales && <HayBales hm={hm} field={f} />}
        </group>
      ))}
    </group>
  )
}
