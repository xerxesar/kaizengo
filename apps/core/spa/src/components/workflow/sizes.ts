export function nodeSize(kind: string): { width: number; height: number } {
  switch (kind) {
    case 'trigger':
      return { width: 168, height: 52 }
    case 'condition':
      return { width: 128, height: 128 }
    case 'hold':
    case 'job':
      return { width: 188, height: 76 }
    case 'action':
    default:
      return { width: 196, height: 72 }
  }
}