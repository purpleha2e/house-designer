import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Raycaster, Vector3 } from 'three'
import type { FloorLevel, PlacedModel } from '../types'
import type { LocalLightControl } from '../localLightControl'
import { getWallMountedObjectDisplayPoint, fitWallMountedObject } from '../modelPlacement'
import { isLightSwitch } from '../models/lightSwitch'
import { modelsById } from '../models/modelLibrary'
import { createStairOcclusionQuery } from '../viewer/viewerStairOcclusion'

type Update = (id: string, updates: Partial<PlacedModel>) => void
type Switch = {id: string; lamp: PlacedModel; point: Vector3; front: Vector3; name: string}

function SwitchButton({entry, control, onUpdate, lift}: {entry: Switch; control: LocalLightControl; onUpdate: Update; lift: number}) {
  const {lamp} = entry
  const camera = useThree(s=>s.camera)
  const subscribe = useCallback((notify:()=>void)=>control.subscribe(lamp.id,notify),[control,lamp.id])
  const enabled = useSyncExternalStore(subscribe,()=>control.getEnabled(lamp.id) ?? lamp.lightEnabled !== false)
  return <Html position={entry.point} zIndexRange={[5,3]}>
    <div className="nearby-door-control" style={{transform:`translate(9px, calc(-50% + ${lift}px))`}}
      onPointerDown={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()}>
      <button type="button" aria-label={`Turn ${entry.name} ${enabled?'off':'on'}`} onClick={event=>{
        event.stopPropagation()
        if (camera.getWorldPosition(new Vector3()).distanceToSquared(entry.point)<=4)
          onUpdate(lamp.id,{lightEnabled:!(control.getEnabled(lamp.id) ?? lamp.lightEnabled !== false)})
      }}>{enabled?'Turn off':'Turn on'}</button>
    </div>
  </Html>
}

export function NearbyLightSwitches({floors, control, onUpdate}: {floors: FloorLevel[]; control: LocalLightControl; onUpdate: Update}) {
  const scene = useThree(s=>s.scene)
  const blocked = useMemo(()=>createStairOcclusionQuery(scene),[scene])
  const entries = useMemo(()=>floors.flatMap(floor=>{
    const lamps = new Map(floor.models.filter(m=>modelsById.get(m.modelId)?.isLight).map(m=>[m.id,m]))
    return floor.models.flatMap(model=>{
      const lamp = model.linkedLightId && lamps.get(model.linkedLightId)
      const plate = modelsById.get(model.modelId), a = model.wallAttachment
      const wall = a && floor.walls.find(w=>w.id===a.wallId)
      if (!lamp || !plate || !isLightSwitch(plate) || !wall || !a) return []
      const mount = fitWallMountedObject(plate,wall,a,model)
      if (!mount) return []
      const depth = plate.depth*model.scale*(model.depthScale ?? 1)
      const face = getWallMountedObjectDisplayPoint(wall,mount.wallAttachment,-depth-.002)
      const point = new Vector3(face.x,floor.elevation+mount.height+plate.height*model.scale/2,face.y)
      const front = new Vector3(wall.start.y-wall.end.y,0,wall.end.x-wall.start.x).normalize().multiplyScalar(a.side??1)
      return [{id:model.id,lamp,point,front,name:modelsById.get(lamp.modelId)!.name}]
    })
  }),[floors])
  const [visible,setVisible] = useState<{id:string; lift:number}[]>([])
  const previous = useRef(''), nextCheck = useRef(0)
  const {eye, direction, ray} = useMemo(()=>({eye:new Vector3(),direction:new Vector3(),ray:new Raycaster()}),[])
  useFrame(({camera,clock,size})=>{
    if (clock.elapsedTime<nextCheck.current) return
    nextCheck.current=clock.elapsedTime+.1
    const shown: {id:string; x:number; y:number; lift:number}[]=[]
    camera.getWorldPosition(eye)
    ray.camera=camera
    ray.layers.mask=camera.layers.mask
    for (const entry of entries) {
      direction.subVectors(eye,entry.point)
      const distance=direction.length()
      if (distance>2 || direction.dot(entry.front)<=0) continue
      const projected=direction.copy(entry.point).project(camera)
      if (Math.abs(projected.x)>1 || Math.abs(projected.y)>1 || Math.abs(projected.z)>1) continue
      const x=projected.x*size.width/2, y=-projected.y*size.height/2
      ray.set(eye,direction.subVectors(entry.point,eye).normalize())
      if (blocked(ray,distance-.005,o=>!o.visible || o.userData.selectionDecoration || o.name==='model-transform-'+entry.id)) continue
      let lift=0
      while (shown.some(other=>Math.abs(other.x-x)<80 && Math.abs(other.y+other.lift-y-lift)<43)) lift+=44
      shown.push({id:entry.id,x,y,lift})
    }
    const key=shown.map(s=>s.id+':'+s.lift).join(',')
    if (key!==previous.current) { previous.current=key; setVisible(shown) }
  })
  return visible.map(({id,lift})=>{
    const entry=entries.find(s=>s.id===id)
    return entry && <SwitchButton key={id} entry={entry} control={control} onUpdate={onUpdate} lift={lift}/>
  })
}
