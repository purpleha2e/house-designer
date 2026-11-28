import { PMREMGenerator, type WebGLRenderer } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export function createStudioEnvironment(renderer: WebGLRenderer) {
  const room = new RoomEnvironment()
  const generator = new PMREMGenerator(renderer)
  try { return generator.fromScene(room, .04, .1, 10) }
  finally {
    generator.dispose()
    room.dispose()
  }
}
