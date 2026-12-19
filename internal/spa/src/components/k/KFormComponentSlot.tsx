import { useEffect, useState } from 'react'
import { fetchModelViews, type ModelFormItem, type ModelView } from '@/lib/model-client'
import { Progress } from '@/components/ui/progress'
import { KFormEmbeddedCollection } from './KFormEmbeddedCollection'

type Props = {
  item: ModelFormItem
  parentModelRef: string
}

export function KFormComponentSlot(props: Props) {
  const [spec, setSpec] = useState<ModelView | null>(null)
  const [error, setError] = useState('')
  const app = props.item.componentApp?.trim() ?? ''
  const screen = props.item.componentView?.trim() ?? ''

  useEffect(() => {
    if (!app || !screen) {
      setError('Component is not resolved in the view spec')
      return
    }
    let cancelled = false
    setError('')
    setSpec(null)
    void fetchModelViews(app)
      .then((views) => {
        if (cancelled) return
        const found = views.find((v) => v.name === screen) ?? null
        if (!found) setError(`No view ${app}.${screen}`)
        setSpec(found)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [app, screen])

  if (error) return <p className="text-sm text-[var(--kg-danger)]">{error}</p>
  if (!spec) {
    return (
      <div className="flex justify-center py-6" role="status">
        <Progress indeterminate className="w-40 max-w-full" />
      </div>
    )
  }
  const modelRef = `${app}.${spec.model}`
  const link = props.item.parentLink?.trim() || spec.parentLink?.trim() || ''
  return (
    <KFormEmbeddedCollection
      app={app}
      screen={screen}
      spec={spec}
      modelRef={modelRef}
      parentLink={link || undefined}
      parentModelRef={props.parentModelRef}
    />
  )
}