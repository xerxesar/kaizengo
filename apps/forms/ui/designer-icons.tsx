import {
  AlignLeft,
  AtSign,
  CircleDot,
  Hash,
  Image,
  ImageUp,
  Images,
  ListChecks,
  Phone,
  Type,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  radiogroup: CircleDot,
  checkbox: ListChecks,
  imagepicker: Images,
  text: Type,
  'text:email': AtSign,
  'text:tel': Phone,
  'text:number': Hash,
  comment: AlignLeft,
  file: ImageUp,
  image: Image,
}

export function questionTypeIcon(typeValue: string): LucideIcon {
  const base = typeValue.split(':')[0]
  return ICONS[typeValue] ?? ICONS[base] ?? Type
}
