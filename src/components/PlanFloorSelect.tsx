import { Fragment } from 'react'
import type { FloorLevel } from '../types'

export function PlanFloorSelect({ floors, floorId, roofView, onChange }: {
  floors: FloorLevel[]; floorId: string; roofView: boolean
  onChange: (floorId: string, roofView: boolean) => void
}) {
  return <select aria-label="2D editing floor" value={roofView ? `roof:${floorId}` : floorId}
    onChange={event => {
      const option = event.currentTarget.selectedOptions[0]
      onChange(option.dataset.roofFloor ?? option.value, option.dataset.roofFloor !== undefined)
    }}>
    {floors.map(floor => <Fragment key={floor.id}>
      <option value={floor.id}>{floor.name}</option>
      {!!floor.roofs?.length && <option value={`roof:${floor.id}`} data-roof-floor={floor.id}>{floor.name} roof</option>}
    </Fragment>)}
  </select>
}
