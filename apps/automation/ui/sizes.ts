export function nodeSize(kind: string): { width: number; height: number } {
  switch (kind) {
    case 'trigger':
      return { width: 168, height: 52 }
    case 'condition':
      return { width: 192, height: 192 }
    case 'hold':
    case 'task':
    case 'job':
      return { width: 188, height: 76 }
    case 'action':
    default:
      return { width: 196, height: 72 }
  }
}

export function minNodeSize(kind: string): { width: number; height: number } {
  switch (kind) {
    case 'trigger':
      return { width: 120, height: 44 }
    case 'condition':
      return { width: 160, height: 160 }
    case 'hold':
    case 'task':
    case 'job':
      return { width: 140, height: 56 }
    case 'action':
    default:
      return { width: 140, height: 52 }
  }
}