import { KAppStatus, SpecLayout } from '@/k'
import '../lib/placement-widgets'
import '../lib/utm-widgets'

/** Borehole create/edit page; layout and notebook tabs come from app-pages/app-pageComponents. */
export default function BoreholeFormPage() {
  return (
    <>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}
