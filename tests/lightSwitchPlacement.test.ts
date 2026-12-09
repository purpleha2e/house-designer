import test from 'node:test'
import assert from 'node:assert/strict'
import { pairNewLightSwitches } from '../src/lightSwitchPlacement.ts'
import { defaultLightSwitchId } from '../src/models/lightSwitch.ts'
import { deleteProjectObjects } from '../src/deleteObjects.ts'
import { normalizeFloor } from '../src/modelPlacement.ts'
import type { FloorLevel, PlacedModel } from '../src/types.ts'
import type { ModelDefinition } from '../src/models/modelLibrary'

const plate: ModelDefinition = {id:defaultLightSwitchId,name:'Simple 2 gang switch',category:'Lighting',
  placement:'wall-mounted',width:.08,height:.08,depth:.014,color:'white',shape:'box'}
const light: ModelDefinition = {...plate,id:'point-light',name:'Point Light',isLight:true,placement:undefined}
const definitions = new Map([plate, light].map(m=>[m.id,m]))
const floor: FloorLevel = {id:'ground',name:'Ground',elevation:0,roomHeight:2.5,slabThickness:.2,rooms:[],models:[],
  walls:[{id:'near',start:{x:0,y:0},end:{x:6,y:0},height:2.5,thickness:.2,kind:'internal',
    openings:[{id:'door',modelId:'door',center:3,width:1,height:2,bottom:0}]}]}
const lamp = (id:string):PlacedModel=>({id,modelId:light.id,scale:1,rotation:0,position:{x:3,y:1}})
test('each new lamp gets its own plate on the near wall face, clear of doors and other plates',()=>{
  let id=0
  const [paired]=pairNewLightSwitches([floor],[{...floor,models:[lamp('a'),lamp('b')]}],definitions,()=>String(++id))
  const switches=paired.models.filter(m=>m.modelId===plate.id)
  assert.deepEqual(switches.map(m=>m.linkedLightId),['a','b'])
  for (const s of switches) {
    assert.equal(s.wallAttachment!.wallId,'near')
    assert.equal(s.wallAttachment!.side,1)
    assert.ok(Math.abs(s.wallAttachment!.offset-3)>.54)
  }
  assert.ok(Math.abs(switches[0].position.x-switches[1].position.x)>.08)
  const saved=normalizeFloor(JSON.parse(JSON.stringify(paired)),definitions)
  assert.equal(saved.models.find(m=>m.id===switches[0].id)?.linkedLightId,'a')
  const removed=deleteProjectObjects([paired],[],{modelIds:['a']},definitions)!
  assert.deepEqual(removed.floors[0].models.map(m=>m.id),['b',switches[1].id])
})
test('a pending switch is created once when a wall becomes available; older lamps are left alone',()=>{
  const empty={...floor,walls:[],models:[lamp('old')]}
  const [pending]=pairNewLightSwitches([empty],[{...empty,models:[...empty.models,lamp('new')]}],definitions,()=>'plate')
  assert.ok(pending.models[1].awaitingLightSwitch)
  const [mounted]=pairNewLightSwitches([pending],[{...pending,walls:floor.walls}],definitions,()=>'plate')
  assert.equal(mounted.models.length,3)
  assert.equal(mounted.models[2].linkedLightId,'new')
  const off={...mounted,models:mounted.models.map(m=>m.id==='new'?{...m,lightEnabled:false}:m)}
  assert.equal(pairNewLightSwitches([mounted],[off],definitions,()=>'unused')[0],off)
})
