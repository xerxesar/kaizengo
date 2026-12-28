import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import './globals.css'
import './blocks.css'

export const metadata: Metadata = {
  title: 'KaizenGo Website',
  description: 'Powered by KaizenGo Website CMS',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body>{children}</body>
    </html>
  )
}
