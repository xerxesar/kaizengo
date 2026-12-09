import { KAppStatus, SpecLayout } from '@/k'

/** Compiled page. Regions come from the RequestBoard layout tree in app.yaml. */
export default function RequestBoard() {
  return (
    <>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}