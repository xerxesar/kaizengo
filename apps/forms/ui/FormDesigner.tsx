import { useEffect, useState } from 'react'
import { Check, Copy, Download, Link2, Trash2, Upload } from 'lucide-react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { gqlFetch } from '@/lib/auth'
import { t } from '@/lib'
import { downloadText } from '@/lib/export'
import { readRecordFromUrl, syncRecordInUrl } from '@/lib/open-record'
import { absoluteUrl, copyText } from './copy'
import { exportFormJson, importFormJson, normalizeDefinitionData } from './form-json'
import { JsonImportDialog } from './import-dialog'
import { ShareLinkDialog } from './share-dialog'
import { DesignerSidebar } from './DesignerSidebar'
import { DesignerCanvas } from './DesignerCanvas'
import { DesignerInspector } from './DesignerInspector'
import { DesignerCalculations } from './DesignerCalculations'
import { DesignerPreview } from './DesignerPreview'
import { FormResponsesPanel } from './FormResponsesPanel'
import './share-link-widget'
import {
  CREATE_FORM,
  DELETE_FORM,
  LOAD_FORM,
  REVISE_FORM,
  SHARE_FORM,
  emptyMeta,
  formVariables,
  type Definition,
  type FormMeta,
  type FormRecord,
  type QuestionDef,
} from './form-api'
import {
  allQuestionNames,
  applyQuestionType,
  emptyDefinition,
  moveItem,
  moveItemTo,
  newChoice,
  newQuestion,
  normalizeQuestionKey,
  slugify,
  uniqueName,
  type DesignerActions,
  type PagePatch,
} from './designer-model'

function loadMeta(form: FormRecord): FormMeta {
  return {
    name: form.name ?? '',
    title: form.title ?? '',
    kind: form.kind ?? 'website',
    description: form.description ?? '',
    currency: form.currency ?? 'IRR',
    active: form.active ?? true,
  }
}

export default function FormDesigner() {
  const navigate = useNavigate()
  const [initialId] = useState(() => readRecordFromUrl()['forms.question_form'] ?? '')
  const [formId, setFormId] = useState(initialId)
  const [meta, setMeta] = useState<FormMeta>(emptyMeta)
  const [definition, setDefinition] = useState<Definition>(emptyDefinition)
  const [selectedPage, setSelectedPage] = useState(0)
  const [selectedQuestion, setSelectedQuestion] = useState<string | null>(null)
  const [shareLink, setShareLink] = useState('')
  const [shareExpiresAt, setShareExpiresAt] = useState('')
  const [tab, setTab] = useState<'design' | 'calculations' | 'preview'>('design')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [savedSnapshot, setSavedSnapshot] = useState('')
  const [shareOpen, setShareOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const snapshot = JSON.stringify({ meta, definition })
  const dirty = snapshot !== savedSnapshot

  useEffect(() => {
    if (!initialId) return

    let cancelled = false
    gqlFetch<{ formsQuestionForm: FormRecord }>(LOAD_FORM, { id: initialId })
      .then((data) => {
        if (cancelled) return
        const form = data.formsQuestionForm
        const loadedMeta = loadMeta(form)
        const loadedDefinition = normalizeDefinitionData(form.definition).definition
        setMeta(loadedMeta)
        setDefinition(loadedDefinition)
        setShareLink(form.shareLink ?? '')
        setShareExpiresAt(form.shareExpiresAt ?? '')
        setSavedSnapshot(JSON.stringify({ meta: loadedMeta, definition: loadedDefinition }))
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : t('forms.designer.load_failed'))
      })
    return () => {
      cancelled = true
    }
    // Load once for the record this page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updateDefinition = (mutate: (draft: Definition) => void) => {
    setDefinition((prev) => {
      const draft = JSON.parse(JSON.stringify(prev)) as Definition
      mutate(draft)
      return draft
    })
  }

  const findQuestion = (draft: Definition, pageIndex: number, name: string) =>
    draft.pages[pageIndex]?.elements.find((question) => question.name === name)

  const actions: DesignerActions = {
    addPage: () => {
      const nextIndex = definition.pages.length
      updateDefinition((draft) => {
        const names = new Set(draft.pages.map((page) => page.name))
        draft.pages.push({ name: uniqueName('page', names), title: '', elements: [] })
      })
      setSelectedPage(nextIndex)
      setSelectedQuestion(null)
    },
    movePage: (index, direction) => {
      updateDefinition((draft) => {
        draft.pages = moveItem(draft.pages, index, direction)
      })
      if (selectedPage === index) setSelectedPage(index + direction)
      else if (selectedPage === index + direction) setSelectedPage(index)
    },
    deletePage: (index) => {
      if (definition.pages.length <= 1) return
      updateDefinition((draft) => {
        draft.pages.splice(index, 1)
      })
      setSelectedPage((prev) => (prev >= index ? Math.max(0, prev - 1) : prev))
      setSelectedQuestion(null)
    },
    patchPage: (pageIndex, patch: Partial<PagePatch>) => {
      updateDefinition((draft) => {
        const page = draft.pages[pageIndex]
        if (page) Object.assign(page, patch)
      })
    },
    addQuestion: (pageIndex, typeValue) => {
      const question = newQuestion(definition, typeValue)
      updateDefinition((draft) => {
        draft.pages[pageIndex]?.elements.push(question)
      })
      setSelectedPage(pageIndex)
      setSelectedQuestion(question.name)
    },
    patchQuestion: (pageIndex, name, patch) => {
      updateDefinition((draft) => {
        const question = findQuestion(draft, pageIndex, name)
        if (question) Object.assign(question, patch)
      })
    },
    setQuestionType: (pageIndex, name, typeValue) => {
      updateDefinition((draft) => {
        const question = findQuestion(draft, pageIndex, name)
        if (question) applyQuestionType(question, typeValue)
      })
    },
    renameQuestion: (pageIndex, name, nextName) => {
      const taken = new Set(definition.pages[pageIndex]?.elements.map((question) => question.name) ?? [])
      taken.delete(name)
      const normalized = normalizeQuestionKey(nextName, taken)
      if (normalized === name) return
      updateDefinition((draft) => {
        const question = findQuestion(draft, pageIndex, name)
        if (question) question.name = normalized
      })
      if (selectedQuestion === name) setSelectedQuestion(normalized)
    },
    moveQuestion: (pageIndex, index, direction) => {
      updateDefinition((draft) => {
        const page = draft.pages[pageIndex]
        if (page) page.elements = moveItem(page.elements, index, direction)
      })
    },
    moveQuestionTo: (pageIndex, from, to) => {
      updateDefinition((draft) => {
        const page = draft.pages[pageIndex]
        if (page) page.elements = moveItemTo(page.elements, from, to)
      })
    },
    duplicateQuestion: (pageIndex, index) => {
      const source = definition.pages[pageIndex]?.elements[index]
      if (!source) return
      const clone = JSON.parse(JSON.stringify(source)) as QuestionDef
      clone.name = uniqueName(slugify(`${source.name}_copy`, 'question'), allQuestionNames(definition))
      updateDefinition((draft) => {
        draft.pages[pageIndex]?.elements.splice(index + 1, 0, clone)
      })
      setSelectedQuestion(clone.name)
    },
    deleteQuestion: (pageIndex, index) => {
      const target = definition.pages[pageIndex]?.elements[index]
      if (!target) return
      updateDefinition((draft) => {
        draft.pages[pageIndex]?.elements.splice(index, 1)
      })
      if (selectedQuestion === target.name) setSelectedQuestion(null)
    },
    patchChoice: (pageIndex, questionName, choiceIndex, patch) => {
      updateDefinition((draft) => {
        const choice = findQuestion(draft, pageIndex, questionName)?.choices?.[choiceIndex]
        if (choice) Object.assign(choice, patch)
      })
    },
    addChoice: (pageIndex, questionName) => {
      updateDefinition((draft) => {
        const question = findQuestion(draft, pageIndex, questionName)
        if (!question) return
        question.choices = [...(question.choices ?? []), newChoice(question.choices ?? [])]
      })
    },
    deleteChoice: (pageIndex, questionName, choiceIndex) => {
      updateDefinition((draft) => {
        findQuestion(draft, pageIndex, questionName)?.choices?.splice(choiceIndex, 1)
      })
    },
  }

  const patchMeta = (patch: Partial<FormMeta>) => {
    setMeta((prev) => ({ ...prev, ...patch }))
  }

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const variables = formVariables(meta, definition)
      const data = formId
        ? await gqlFetch<{ formsReviseQuestionForm: FormRecord }>(REVISE_FORM, { id: formId, ...variables })
        : await gqlFetch<{ formsPostQuestionForm: FormRecord }>(CREATE_FORM, variables)
      const savedForm = formId ? data.formsReviseQuestionForm : data.formsPostQuestionForm
      if (!formId && savedForm.id) {
        setFormId(savedForm.id)
        syncRecordInUrl('forms.question_form', savedForm.id)
      }
      if (savedForm.shareLink) setShareLink(savedForm.shareLink)
      if (savedForm.shareExpiresAt) setShareExpiresAt(savedForm.shareExpiresAt)
      setSavedSnapshot(snapshot)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('forms.designer.load_failed'))
    } finally {
      setBusy(false)
    }
  }

  const regenerateLink = async () => {
    if (!formId) return
    setBusy(true)
    setError('')
    try {
      const data = await gqlFetch<{ formsShareQuestionForm: FormRecord }>(SHARE_FORM, { id: formId })
      setShareLink(data.formsShareQuestionForm.shareLink ?? '')
      setShareExpiresAt(data.formsShareQuestionForm.shareExpiresAt ?? '')
      setCopied(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('forms.designer.load_failed'))
    } finally {
      setBusy(false)
    }
  }

  const openShare = async () => {
    if (!formId) {
      setError(t('forms.designer.unsaved'))
      return
    }
    if (!shareLink) await regenerateLink()
    setShareOpen(true)
  }

  const copyLink = async () => {
    if (!shareLink) return
    if (await copyText(absoluteUrl(shareLink))) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  const removeForm = async () => {
    if (!formId) return
    if (!window.confirm(t('forms.designer.delete_confirm'))) return
    setBusy(true)
    try {
      await gqlFetch(DELETE_FORM, { id: formId })
      navigate(-1)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('forms.designer.load_failed'))
      setBusy(false)
    }
  }

  const applyImport = (text: string): string => {
    const outcome = importFormJson(text)
    if (!outcome.ok) return `${t('forms.json.import_failed')}: ${outcome.error}`
    if (Object.keys(outcome.meta).length > 0) {
      setMeta((prev) => ({ ...prev, ...outcome.meta }))
    }
    setDefinition(outcome.definition)
    setSelectedPage(0)
    setSelectedQuestion(null)
    setTab('design')
    setError('')
    setNotice(outcome.warnings.length > 0 ? outcome.warnings.join('\n') : '')
    return ''
  }

  const exportJson = () => {
    const safe =
      (meta.name || 'form')
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'form'
    downloadText(`${safe}.json`, 'application/json', exportFormJson(meta, definition))
  }

  const activePageIndex = Math.min(selectedPage, definition.pages.length - 1)
  const activePage = definition.pages[activePageIndex]
  const activeQuestion = activePage?.elements.find((question) => question.name === selectedQuestion) ?? null

  return (
    <main className="mx-auto flex w-full max-w-[100rem] flex-1 flex-col px-4 py-5 sm:px-6">
      <header className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={meta.title}
            onChange={(event) => patchMeta({ title: event.target.value })}
            placeholder={t('forms.field.title')}
            className="min-w-48 flex-1 font-semibold"
          />

          <div className="flex items-center gap-1 rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-0.5">
            <Button
              type="button"
              size="sm"
              variant={tab === 'design' ? 'primary' : 'ghost'}
              onClick={() => setTab('design')}
            >
              {t('forms.designer.design')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'calculations' ? 'primary' : 'ghost'}
              onClick={() => setTab('calculations')}
            >
              {t('forms.designer.calculations')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tab === 'preview' ? 'primary' : 'ghost'}
              onClick={() => setTab('preview')}
            >
              {t('forms.designer.preview')}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void save()}>
              {busy ? t('forms.designer.saving') : t('forms.designer.save')}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void openShare()}>
              <Link2 className="size-4" />
              {t('forms.designer.share')}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setImportOpen(true)}>
              <Upload className="size-4" />
              {t('forms.json.import')}
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={exportJson}>
              <Download className="size-4" />
              {t('forms.json.export')}
            </Button>
            {shareLink ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void copyLink()}
                title={t('forms.designer.copy_link')}
                aria-label={t('forms.designer.copy_link')}
              >
                {copied ? <Check className="size-4 text-green-600" /> : <Copy className="size-4" />}
              </Button>
            ) : null}
            {formId ? (
              <Button type="button" variant="danger-soft" size="sm" disabled={busy} onClick={() => void removeForm()}>
                <Trash2 className="size-4" />
                {t('forms.designer.delete')}
              </Button>
            ) : null}
          </div>
        </div>

        <p className="text-xs text-[var(--kg-text-muted)]">
          {dirty ? t('forms.designer.unsaved_changes') : t('forms.designer.saved')}
        </p>
      </header>

      {error ? (
        <p className="mb-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>
      ) : null}
      {notice ? (
        <p className="mb-4 whitespace-pre-wrap rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          {t('forms.json.import_warnings')}: {notice}
        </p>
      ) : null}

      {tab === 'preview' ? (
        <DesignerPreview definition={definition} meta={meta} />
      ) : tab === 'calculations' ? (
        <DesignerCalculations
          definition={definition}
          onChange={(calculations) =>
            updateDefinition((draft) => {
              draft.calculations = calculations
            })
          }
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)_20rem]">
          <DesignerSidebar
            definition={definition}
            activePageIndex={activePageIndex}
            onSelectPage={(index) => {
              setSelectedPage(index)
              setSelectedQuestion(null)
            }}
            actions={actions}
          />
          <DesignerCanvas
            page={activePage}
            pageIndex={activePageIndex}
            calculations={definition.calculations ?? []}
            selectedQuestion={selectedQuestion}
            onSelectQuestion={setSelectedQuestion}
            actions={actions}
          />
          <div className="flex min-w-0 flex-col gap-4">
            <DesignerInspector
              meta={meta}
              pageIndex={activePageIndex}
              question={activeQuestion}
              actions={actions}
              onPatchMeta={patchMeta}
              onDeselectQuestion={() => setSelectedQuestion(null)}
            />
            <FormResponsesPanel formId={formId} currency={meta.currency} />
          </div>
        </div>
      )}

      <JsonImportDialog open={importOpen} onOpenChange={setImportOpen} onImport={applyImport} />

      <ShareLinkDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        shareLink={shareLink}
        shareExpiresAt={shareExpiresAt}
        busy={busy}
        onRegenerate={regenerateLink}
      />
    </main>
  )
}
