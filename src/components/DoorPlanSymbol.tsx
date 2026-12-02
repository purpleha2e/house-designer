import { Group, Line, Rect, Shape } from 'react-konva'
import { getDoorOpeningSize, getFoldingDoorPose, getSlidingDoorPose, type DoorDesign } from '../doorDesign'

export function DoorPlanSymbol({ width, wallThickness, leafCount, selected = false, angles, hingeSide = -1, swingDirection = -1,
  garage = false, bifold = false, design }: {
  width: number
  wallThickness: number
  leafCount: 1 | 2
  selected?: boolean
  angles?: [number, number]
  hingeSide?: -1 | 1
  swingDirection?: -1 | 1
  garage?: boolean
  bifold?: boolean
  design?: DoorDesign
}) {
  const stroke = selected ? '#2563eb' : '#334155'
  if (design?.type === 'sliding') {
    const scale = width / getDoorOpeningSize(design).width
    return <Group name="sliding-door-plan-symbol">
      <Rect x={-width/2} y={-wallThickness/2} width={width} height={wallThickness} fill="#f8fafc" />
      {[0,1].map(index => {
        const pose = getSlidingDoorPose(design, angles?.[0] ?? 0, index)
        return <Rect key={index} x={(pose.x - (index ? design.width : 0))*scale}
          y={(pose.z-design.thickness/2)*scale} width={design.width*scale} height={design.thickness*scale}
          fill="#d0e7ee" stroke={stroke} strokeWidth={1.25} strokeScaleEnabled={false} />
      })}
    </Group>
  }
  if (design?.type === 'bifold') {
    const scale = width / getDoorOpeningSize(design).width
    const run = design.handing === 'right' ? -design.width : design.width
    return <Group name="bifold-door-plan-symbol">
      <Rect x={-width/2} y={-wallThickness/2} width={width} height={wallThickness} fill="#f8fafc" />
      {getFoldingDoorPose(design, angles?.[0] ?? 0).map(({ x,z,yaw }, index) => <Rect key={index}
        x={x*scale} y={z*scale} offsetX={run < 0 ? -run*scale : 0} offsetY={design.thickness*scale/2}
        rotation={-yaw*180/Math.PI} width={Math.abs(run)*scale} height={design.thickness*scale}
        fill="#d0e7ee" stroke={stroke} strokeWidth={1.25} strokeScaleEnabled={false} />)}
    </Group>
  }
  if (garage || bifold) return <Group name={garage ? 'garage-door-plan-symbol' : 'bifold-door-plan-symbol'}>
    <Rect x={-width / 2} y={-wallThickness / 2} width={width} height={wallThickness} fill="#f8fafc" />
    <Line points={[-width / 2, 0, width / 2, 0]} stroke={stroke} strokeWidth={selected ? 3 : 2}
      strokeScaleEnabled={false} listening={false} />
  </Group>
  const jambWidth = Math.min(2, width / 12, wallThickness / 3)
  const clearWidth = width - 2 * jambWidth
  const radius = clearWidth / leafCount
  const leafThickness = Math.min(1.75, wallThickness / 4, radius / 10)
  return <Group name="door-plan-symbol">
    <Rect name="door-opening-mask" x={-width / 2} y={-wallThickness / 2}
      width={width} height={wallThickness} fill="#f8fafc" />
    <Line name="door-threshold" points={[-clearWidth / 2, wallThickness / 2, clearWidth / 2, wallThickness / 2]}
      stroke={selected ? stroke : '#94a3b8'} strokeWidth={0.75} strokeScaleEnabled={false}
      dash={[3, 3]} listening={false} />
    {[-1, 1].map(side => <Rect key={side} name="door-jamb"
      x={side < 0 ? -width / 2 : width / 2 - jambWidth} y={-wallThickness / 2}
      width={jambWidth} height={wallThickness} fill="#e2e8f0"
      stroke={stroke} strokeWidth={selected ? 2 : 1.25} strokeScaleEnabled={false} />)}
    {(leafCount === 2 ? [-1, 1] : design?.stableSplit !== undefined && angles && angles[0] !== angles[1] ? [hingeSide,hingeSide] : [hingeSide]).map((side, index) => <Group key={index}
      x={side * clearWidth / 2} y={angles ? 0 : -wallThickness / 2} scaleX={-side}>
      <Rect name="door-leaf" x={0} y={angles ? -leafThickness / 2 : -radius}
        width={angles ? radius : leafThickness} height={angles ? leafThickness : radius}
        rotation={angles ? angles[index] * swingDirection : 0}
        fill="#f8fafc" stroke={stroke} strokeWidth={selected ? 2 : 1.25}
        strokeScaleEnabled={false} hitStrokeWidth={12} />
      <Shape name="door-swing" stroke={stroke} strokeWidth={selected ? 1.75 : 1}
        strokeScaleEnabled={false}
        sceneFunc={(context, shape) => {
          context.beginPath()
          context.arc(0, 0, radius, 0, swingDirection * Math.PI / 2, swingDirection < 0)
          context.strokeShape(shape)
        }}
        hitFunc={(context, shape) => {
          // The clear swing area remains easy to select and drag.
          context.beginPath()
          context.moveTo(0, 0)
          context.arc(0, 0, radius, 0, swingDirection * Math.PI / 2, swingDirection < 0)
          context.closePath()
          context.fillStrokeShape(shape)
        }} fillEnabled fill="rgba(0,0,0,0)" />
    </Group>)}
  </Group>
}
