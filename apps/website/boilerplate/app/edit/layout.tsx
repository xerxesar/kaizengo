import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '@puckeditor/core/puck.css'
import './editor.css'

export const metadata: Metadata = {
  title: 'Page builder | KaizenGo Website',
}

export default function EditLayout({ children }: { children: ReactNode }) {
  return children
}
