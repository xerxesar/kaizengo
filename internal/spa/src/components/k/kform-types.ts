import type { ReactNode } from 'react'
import type { BatchChange, ModelField } from '@/lib/model-client'

export type KFormBatchParent = {
  id: string
  /** Key of the parent create change when the form is creating a record. */
  ref: string
  creating: boolean
}

export type KFormChildWriter = {
  isDirty: () => boolean
  buildChanges: (parent: KFormBatchParent) => Promise<BatchChange[]> | BatchChange[]
  reset: () => void
  onSaved: () => void
}

export type KFormContext = {
  model: string
  fields: ModelField[]
  draft: Record<string, unknown>
  saving: boolean
  canSubmit: boolean
  /** Saved/selected record id for the form (empty for a new record). */
  recordId: string
  setValue: (key: string, value: unknown) => void
  submit: () => void
  /** Register work to run once a newly created parent gets its id (nested lines). */
  registerAfterCreate: (callback: (parentId: string) => Promise<void>) => () => void
  /** Register a child editor (embedded collection/table) in the form's atomic save. */
  registerChildWriter: (id: string, writer: KFormChildWriter) => () => void
  /** Tell the form whether a child editor has pending changes. */
  setChildDirty: (id: string, dirty: boolean) => void
}

export type KFormFieldContext = {
  field: ModelField
  index: number
  draft: Record<string, unknown>
  label: string
  placeholder: string
  default: () => ReactNode
  setValue: (value: unknown) => void
}

export type KFormActionsContext = {
  saving: boolean
  canSubmit: boolean
  submit: () => void
  default: () => ReactNode
}
