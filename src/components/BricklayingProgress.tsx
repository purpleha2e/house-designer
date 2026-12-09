import './BricklayingProgress.css'

export function BricklayingProgress() {
  return <span className="bricklaying-progress" aria-hidden="true">
    <span className="bricklaying-base">
      <span className="bricklaying-brick" />
      <span className="bricklaying-brick" />
      <span className="bricklaying-brick" />
    </span>
    <span className="bricklaying-mortar" />
    <span className="bricklaying-trowel">
      <span className="bricklaying-blade" />
      <span className="bricklaying-handle" />
    </span>
    <span className="bricklaying-top">
      <span className="bricklaying-brick" />
      <span className="bricklaying-brick" />
    </span>
  </span>
}
