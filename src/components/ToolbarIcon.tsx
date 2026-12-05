export type ToolbarIconName = 'menu' | 'move' | 'rotate' | 'scale' | 'ruler' | 'minus' | 'plus' | 'normal' | 'wide' | 'super-wide' | 'pen' | 'trash' | 'sun' | 'frame'

export function ToolbarIcon({ name }: { name: ToolbarIconName }) {
  const paths: Partial<Record<ToolbarIconName, string>> = {
    frame: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M9 12h6m-3-3v6',
    menu: 'M4 6h16M4 12h16M4 18h16',
    move: 'M12 3v18M3 12h18m-12-6 3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3',
    rotate: 'M4 10a8 8 0 1 1 1 7M4 4v6h6',
    scale: 'M4 14v6h6M14 4h6v6M4 20l6-6m4-4 6-6',
    ruler: 'M3 16 16 3l5 5L8 21ZM7 12l2 2m1-5 3 3m0-6 2 2',
    minus: 'M5 12h14',
    plus: 'M5 12h14M12 5v14',
    pen: 'M4 20l1-5L16 4a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19ZM14 6l4 4',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  }
  const height = name === 'normal' ? 16 : name === 'wide' ? 11 : 7
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths[name] ? <path d={paths[name]} /> : <rect x="2" y={(24 - height) / 2} width="20" height={height} rx="1.5" />}
  </svg>
}
