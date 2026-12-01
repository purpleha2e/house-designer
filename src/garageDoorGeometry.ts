import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three'
import type { DoorDesign } from './doorDesign.ts'

/** An exterior-mounted sectional assembly with its threshold at y=0. */
export function createGarageDoorGeometry(design: DoorDesign, depthScale: number) {
  const garage = design.garage!
  const group = new Group()
  const { width, height, jambWidth } = design
  const depth = design.thickness * depthScale
  const panel = new MeshStandardMaterial({ name: 'hd_panel', color: garage.finish, roughness: .49, metalness: .15 })
  const frame = new MeshStandardMaterial({ name: 'hd_frame', color: new Color(garage.finish).multiplyScalar(.77), roughness: .58 })
  const seal = new MeshStandardMaterial({ name: 'Garage door seals', color: '#292a2b', roughness: .92 })
  const add = (name: string, material: MeshStandardMaterial, w: number, h: number, d: number, x: number, y: number, z = 0) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), material)
    mesh.name = name
    mesh.position.set(x, y, z)
    group.add(mesh)
  }
  const clearWidth = width - 2 * jambWidth
  const clearHeight = height - jambWidth
  for (const side of [-1, 1]) {
    add('Garage door jamb', frame, jambWidth, clearHeight, depth, side * (width - jambWidth) / 2, clearHeight / 2)
  }
  add('Garage door header', frame, width, jambWidth, depth, 0, height - jambWidth / 2)
  const threshold = .012
  add('Garage door threshold seal', seal, clearWidth, threshold, depth * .8, 0, threshold / 2)
  const sectionHeight = (clearHeight - threshold) / garage.sections
  const seam = .005
  for (let section = 0; section < garage.sections; section++) {
    const y = threshold + (section + .5) * sectionHeight
    const ribbed = garage.style === 'ribbed'
    add(`Garage door section ${section + 1}`, panel, clearWidth - .006, sectionHeight - seam, depth * (ribbed ? .7 : .9), 0, y)
    if (section > 0) add('Garage door section seal', seal, clearWidth - .006, seam, depth * .65, 0, y - sectionHeight / 2)
    if (ribbed) for (const rib of [-1, 0, 1]) {
      add('Garage door rib', panel, clearWidth - .018, .016, depth * .15, 0, y + rib * sectionHeight / 4, depth * .37)
    }
  }
  return group
}
