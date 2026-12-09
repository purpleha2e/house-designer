export type Point = {
  x: number
  y: number
}

export type WallKind = 'external' | 'internal'

export type Wall = {
  id: string
  kind: WallKind
  start: Point
  end: Point
  thickness: number
  height: number
  allowRoofClipHeight?: boolean
  openings?: WallOpening[]
}

export type WallOpening = {
  id: string
  modelId: string
  center: number
  width: number
  bottom: number
  height: number
  /** Adjacent openings that continue round the wall's start/end junction. */
  junctions?: { start?: string; end?: string }
  /** Traced cutout awaiting a door or window model. */
  unfitted?: true
  traceDoor?: 'single' | 'double' | 'garage' | 'patio'
}

export type RoomFunction = 'bedroom' | 'bathroom' | 'landing' | 'kitchen-diner' | 'utility' | 'office' | 'living-room' | 'cloakroom'

export type Room = {
  id: string
  name: string
  signature: string
  labelPosition?: Point
  function?: RoomFunction
  ceilingMode?: 'horizontal' | 'open'
}

export type SurfaceCategory =
  | 'ceiling'
  | 'flooring'
  | 'paint'
  | 'tile'
  | 'wall-covering'
  | 'worktop'

export type SurfaceFinish =
  | 'eggshell'
  | 'gloss'
  | 'matt'
  | 'satin'
  | 'textured'

export type SurfaceWallSide = -1 | 1 | 'both'

export type WallSurfaceFragmentReference = {
  fragmentId: string
  side: Exclude<SurfaceWallSide, 'both'>
  wallId: string
}

export type SurfaceTarget =
  | {
      type: 'room-floor'
      floorId: string
      roomSignature: string
    }
  | {
      type: 'floor'
      floorId: string
    }
  | {
      type: 'wall-face'
      side: SurfaceWallSide
      wallId: string
    }
  | {
      type: 'wall-surface-fragment'
      fragmentId: string
      side: SurfaceWallSide
      wallId: string
    }
  | {
      type: 'ceiling'
      floorId: string
      roomSignature?: string
    }
  | {
      type: 'floor-slab-edge'
      floorId: string
    }
  | {
      type: 'portal-floor'
      floorId: string
      openingId: string
      wallId: string
    }
  | {
      type: 'roof'
      part?: 'underside' | 'gable' | 'gable-interior'
      gableEnd?: 'minY' | 'maxY' | 'minX' | 'maxX'
      spaceFloorId?: string
      floorId: string
      roofId: string
    }

export type SurfaceMaterialVariation = {
  enabled: boolean
  mode: 'surface' | 'brick'
  brickStrength: number
  broadStrength: number
  broadScaleMeters: number
  seed: number
  bricksAcross: number
  brickRows: number
  rowOffset: number
  offsetU: number
  offsetV: number
}

export type SurfaceMaterialMapKey = 'baseColorTextureUrl' | 'normalTextureUrl' | 'roughnessTextureUrl' |
  'metalnessTextureUrl' | 'ambientOcclusionTextureUrl'

export type SurfaceMaterialPbr = {
  /** Source-image hashes keep saved lighting portable across texture compression. */
  textureSourceHashes?: Partial<Record<SurfaceMaterialMapKey, string>>
  proceduralVariation?: SurfaceMaterialVariation
  ambientOcclusionTextureUrl?: string
  baseColor?: string
  baseColorTextureUrl?: string
  imageBasedLighting?: boolean
  metalness?: number
  metalnessTextureUrl?: string
  normalTextureUrl?: string
  normalStrength?: number
  normalFlipY?: boolean
  realWorldHeightMeters?: number
  realWorldWidthMeters?: number
  repeatX?: number
  repeatY?: number
  rotation?: number
  roughness?: number
  roughnessInvert?: boolean
  roughnessTextureUrl?: string
}

export type SurfaceMaterialProduct = {
  /** Maximum pixel dimension for maps when saving a personal material. */
  maxTextureSize?: number
  /** User library path, independent of the technical surface category. */
  folder?: string
  category: SurfaceCategory
  /** Display category for the public catalogue. The surface category is used by the editor. */
  catalogueCategory?: string
  collection?: string
  colourFamily?: string
  finish?: SurfaceFinish
  id: string
  manufacturer: string
  materialType?: string
  catalogueFolder?: string
  /** Source images for saving a personal copy of a compressed catalogue material. */
  originalTextureUrls?: Partial<Record<SurfaceMaterialMapKey, string>>
  pbr: SurfaceMaterialPbr
  videoClip?: MaterialVideoClip
  previewUrl?: string
  productName: string
  productUrl?: string
  sku?: string
  tags?: string[]
}

export type MaterialVideoClip = {
  name: string
  dataUrl: string
  sha256: string
}

export type MaterialTextureTransform = {
  textureRotation?: number
  textureScale?: number
}

export type SurfaceMaterialAssignment = MaterialTextureTransform & {
  coverageHeight?: number
  customColor?: string
  id: string
  materialId: string
  target: SurfaceTarget
}

export type WallFaceReference = {
  side: Exclude<SurfaceWallSide, 'both'>
  wallId: string
}

export type SelectableSurface =
  | {
      floorId: string
      roomSignature: string
      type: 'room-floor'
    }
  | {
      floorId: string
      roomSignature: string
      type: 'ceiling'
    }
  | {
      adjoiningWallFaces?: WallFaceReference[]
      floorId: string
      side: Exclude<SurfaceWallSide, 'both'>
      wallFaces?: WallFaceReference[]
      wallId: string
      type: 'wall-face'
    }
  | {
      adjoiningFragments?: WallSurfaceFragmentReference[]
      floorId: string
      fragmentId: string
      fragments?: WallSurfaceFragmentReference[]
      pickedFragment?: WallSurfaceFragmentReference
      side: Exclude<SurfaceWallSide, 'both'>
      wallId: string
      type: 'wall-surface-fragment'
    }
  | {
      floorId: string
      type: 'floor-slab-edge'
    }
  | {
      floorId: string
      openingId: string
      type: 'portal-floor'
      wallId: string
    }
  | {
      floorId: string
      roofId: string
      type: 'roof'
      part?: 'underside' | 'gable' | 'gable-interior'
      gableEnd?: 'minY' | 'maxY' | 'minX' | 'maxX'
      spaceFloorId?: string
    }

export type PlacedModel = {
  /** Percentage of the stairwell covered by the floor, starting at the foot. */
  stairFloorCoverage?: number
  /** Exterior stonework for a catalogue window. Builder windows store it on their variety. */
  stoneLedge?: import('./windowDesign').StoneLedge
  bayWindow?: { id: string; varietyId: string; face: 'left' | 'centre' | 'right'; customSillHeight?: true }
  doorLeafAngles?: [number, number]
  /** Dormer body dimensions before the placed model's scale is applied. */
  dormerWidth?: number
  dormerHeight?: number
  dormerWindowModelId?: string
  /** Derived local openings; an empty array means a windowless dormer. */
  dormerWindowOpenings?: WallOpening[]
  /** Position on the parent dormer's front, in its unscaled local metres. */
  dormerAttachment?: { dormerId: string; offset: number; bottom: number }
  flipped?: boolean
  id: string
  height?: number
  /** Which point the kitchen unit's saved position represents. Older units used the centre. */
  kitchenUnitOrigin?: 'back'
  lightColor?: string
  lightDistance?: number
  lightEnabled?: boolean
  /** The placed lamp operated by this wall switch, on the same storey. */
  linkedLightId?: string
  /** A newly placed lamp waiting for a wall with space for its switch. */
  awaitingLightSwitch?: true
  lightFalloff?: number
  /** Luminous aperture diameter in metres for path-traced shadows. */
  lightDiameter?: number
  lightPower?: number
  lightSpread?: number
  mirrored?: boolean
  materialOverrides?: Record<string, string>
  materialTextureTransforms?: Record<string, MaterialTextureTransform>
  modelId: string
  position: Point
  roofAttachment?: RoofAttachment
  rotation: number
  scale: number
  wallOpeningBottom?: number
  wallOpeningFit?: { width: number; centerOffset: number; junctions: NonNullable<WallOpening['junctions']> }
  widthScale?: number
  depthScale?: number
  wallAttachment?: WallAttachment
}

export type RoofAttachment = {
  localPosition: Point
  roofId: string
  surface: 'negative-x' | 'positive-x' | 'negative-y' | 'positive-y'
}

export type WallAttachment = {
  wallId: string
  offset: number
  side?: -1 | 1
}

export type RoofEndConnection =
  | { mode: 'automatic' | 'exposed' }
  | { mode: 'join'; targetRoofId: string }

export type RoofEndChamfer = {
  angleDegrees: number
  distance: number
  /** Derive the setback so this end meets the higher outer side eave. */
  matchEave?: boolean
}

export type RoofStructure = {
  /** Horizontal distance from the lean-to mounting face to its free edge, in metres. */
  leanToProjection?: number
  // Bay outline in support-relative coordinates; the first edge is the rear.
  bayOutline?: Point[]
  /** Missing values preserve the original fan roof. */
  bayRoofStyle?: 'fan' | 'classic-lean-to'
  /** Ridge length from the mounting edge towards the bay front, in metres. */
  bayRidgeLength?: number
  // Derived from supporting walls during geometry resolution, not authored.
  baySupportOffsets?: number[]
  thickness?: number
  /** Whether this roof may trim house geometry and other roofs. Defaults to true. */
  clipsGeometry?: boolean
  /** Trim this roof's supporting wall tops independently of general clipping. */
  fitSupportingWalls?: boolean
  /** Allow only the interior lining to project into room space. Defaults to false. */
  allowInteriorSkin?: boolean
  /** Vertical lining projection in metres, clamped to 0–0.1. Defaults to 0.02. */
  interiorSkinDepth?: number
  /** Gable slopes share a fixed ridge instead of equal eave heights. */
  asymmetricSides?: boolean
  /** The mounted side meets the support height; its pitch follows the ridge. */
  mountSide?: 'auto' | 'side1' | 'side2' | 'free'
  /** Ridge displacement from the support centre towards side 2, in metres. */
  ridgeOffset?: number
  /** Ridge height above the roof's wall-top datum, before heightOffset. */
  ridgeHeight?: number
  ridgeHeightTargetRoofId?: string
  /** Keep an adjoining slope or a chosen eave aligned as either roof changes. */
  heightAlignment?: { mode: 'slope'; targetRoofId: string }
    | { mode: 'eave'; targetRoofId: string; side: 'side1' | 'side2' }
  ridgeEndChamfer?: RoofEndChamfer
  ridgeStart?: RoofEndConnection
  ridgeStartChamfer?: RoofEndChamfer
  ridgeEnd?: RoofEndConnection
  depth: number
  heightOffset?: number
  id: string
  overhangEnd?: number
  overhangPitchDegrees?: number
  soffitColor?: string
  overhangSide?: number
  overhangSideNegative?: number
  overhangSidePositive?: number
  pitchDegrees: number
  position: Point
  rotation: number
  supportDepth?: number
  supportPosition?: Point
  supportWidth?: number
  type: 'flat' | 'hip' | 'lean-to' | 'up-and-over' | 'bay'
  width: number
}

export type GroundImage = {
  /** Embedded image, so the project remains portable. */
  dataUrl: string
  name: string
  position: Point
  width: number
  length: number
  opacity: number
  visible: boolean
}

export type FloorLevel = {
  assistantWindowExclusion?: 'left' | 'right'
  /** Independent reference overlay; shown only while this floor is active. */
  groundImage?: GroundImage
  /** Independent slab boundary for a loft, without perimeter walls. */
  floorFootprints?: Point[][]
  /** Cabinet placement zones drawn in Kitchen Designer, in plan metres. */
  kitchenZones?: { minX: number; minY: number; maxX: number; maxY: number }[]
  id: string
  name: string
  elevation: number
  models: PlacedModel[]
  roofs?: RoofStructure[]
  rooms: Room[]
  roomHeight: number
  /** Top-storey ceiling; intermediate floors always retain their ceiling. */
  ceilingMode?: 'horizontal' | 'open'
  /** Intermediate floor assembly depth, not necessarily a concrete slab. */
  slabThickness: number
  walls: Wall[]
}

export type SunPosition = {
  azimuth: number
  elevation: number
  /** Relative source intensity; omitted in older projects means 1. */
  strength?: number
}

export type ThreeDViewCameraState = {
  position: { x: number; y: number; z: number }
  quaternion: { w: number; x: number; y: number; z: number }
}

export type FloorplanViewportState = {
  scale: number
  x: number
  y: number
}

export type SavedTwoDViewState = {
  viewportsByFloorId: Record<string, FloorplanViewportState>
}

export type SavedThreeDViewState = {
  camera: ThreeDViewCameraState
  ambientLighting?: import('./ambientLighting').AmbientLightingPreferences
  exposureStops?: number
  diffuseProbeResolution?: import('./indirectProbeResolution').DiffuseProbeResolution
  /** A floor id, or `all` when the combined storey view is active. */
  floorViewId: string
}
