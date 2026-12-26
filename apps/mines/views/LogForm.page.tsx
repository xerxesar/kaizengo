import { KAppStatus, SpecLayout } from '@/k'
import '../lib/mineralization-widgets'

/** Log create/edit page; layout and notebook tabs come from app-pages/app-pageComponents. */
export default function LogFormPage() {
  return (
    <>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}
