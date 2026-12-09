import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  KAppStatus,
  KTreeView,
  useUrlCsvParam,
  useUrlStringParam,
  type KContextMenuOptions,
  type TreeNode,
} from '@/k'
import { confirmDelete, gqlFetch, inputClass, t } from '@/lib'
import { ClosableTabBar, type ClosableTab } from '@/components/shell/ClosableTabBar'
import {
  definitionDocKey,
  parseDefinitionDocKey,
  resolveDefinitionIndex,
  tabLabel,
  type DefinitionLeaf,
} from './definitionKeys'
import { applyJobs } from './platformDomain'
import { buildDefinitionTree, useDomainSpecs } from './useDomainSpecs'
import { definitionTreeContextMenuItems } from './treeContextMenu'
import { applyJobAction, jobAction, readJobs, type JobAction, type JobDef } from './jobs'

const ACTIONS: JobAction[] = ['notify', 'command', 'query', 'workflow']

type JobTab = ClosableTab & {
  app: string
  jobName: string
  index: number
}

function jobTabFromKey(key: string, appTitle: (app: string) => string | undefined): JobTab | null {
  const parsed = parseDefinitionDocKey(key)
  if (!parsed) return null
  const name = parsed.name
  return {
    key,
    label: tabLabel(appTitle(parsed.app), parsed.app, name),
    app: parsed.app,
    jobName: name,
    index: parsed.index,
  }
}

export default function JobDefinitions() {
  const catalog = useDomainSpecs('job')
  const [drafts, setDrafts] = useState<Record<string, JobDef[]>>({})
  const treeNodes = useMemo(
    () => buildDefinitionTree(catalog.apps, catalog.specs, 'job', drafts),
    [catalog.apps, catalog.specs, drafts],
  )
  const [tabKeys, setTabKeys] = useUrlCsvParam('tabs')
  const [activeKey, setActiveKey] = useUrlStringParam('tab')
  const tabs = useMemo(
    () =>
      tabKeys
        .map((key) => jobTabFromKey(key, catalog.appTitle))
        .filter((tab): tab is JobTab => tab !== null),
    [tabKeys, catalog.appTitle],
  )
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const activeTab = tabs.find((tab) => tab.key === activeKey) ?? null
  const app = activeTab?.app ?? ''
  const jobs = app ? (drafts[app] ?? readJobs(catalog.specs[app] ?? '')) : []
  const { job, jobIndex } = activeTab ? locateJob(jobs, activeTab) : { job: null as JobDef | null, jobIndex: -1 }

  useEffect(() => {
    setDrafts((prev) => {
      let next = prev
      for (const [name, spec] of Object.entries(catalog.specs)) {
        if (prev[name] !== undefined) continue
        next = { ...next, [name]: readJobs(spec) }
      }
      return next
    })
  }, [catalog.specs])

  async function openLeaf(leaf: DefinitionLeaf) {
    const spec = await catalog.ensureApp(leaf.app)
    const items = drafts[leaf.app] ?? readJobs(spec)
    const index = leaf.index >= 0 && items[leaf.index] ? leaf.index : items.findIndex((j) => j.name === leaf.name)
    const resolvedIndex = index >= 0 ? index : leaf.index
    const name = items[resolvedIndex]?.name ?? leaf.name
    const key = definitionDocKey(leaf.app, name, resolvedIndex)
    setTabKeys(tabKeys.includes(key) ? tabKeys : [...tabKeys, key])
    setActiveKey(key)
  }

  function closeTab(key: string) {
    const list = tabKeys
    const next = list.filter((tabKey) => tabKey !== key)
    if (activeKey === key) {
      const closedAt = list.findIndex((tabKey) => tabKey === key)
      const fallback = next[closedAt] ?? next[closedAt - 1] ?? ''
      setActiveKey(fallback)
    }
    setTabKeys(next)
  }

  function closeTabsForJob(appName: string, jobName: string) {
    const list = tabKeys
    const next = list.filter((tabKey) => {
      const tab = jobTabFromKey(tabKey, catalog.appTitle)
      return !(tab && tab.app === appName && tab.jobName === jobName)
    })
    if (activeKey) {
      const active = jobTabFromKey(activeKey, catalog.appTitle)
      if (active && active.app === appName && active.jobName === jobName) {
        const closedAt = list.findIndex((tabKey) => tabKey === activeKey)
        const fallback = next[closedAt] ?? next[closedAt - 1] ?? ''
        setActiveKey(fallback)
      }
    }
    setTabKeys(next)
  }

  async function persistJobsForApp(appName: string, list: JobDef[]) {
    await applyJobs(appName, list)
    await catalog.refreshApp(appName)
    setDrafts((prev) => {
      const out = { ...prev }
      delete out[appName]
      return out
    })
  }

  function setJobsForApp(appName: string, list: JobDef[]) {
    setDrafts((prev) => ({ ...prev, [appName]: list }))
  }

  function patch(next: JobDef) {
    if (!app || jobIndex < 0) return
    setJobsForApp(
      app,
      jobs.map((item, i) => (i === jobIndex ? next : item)),
    )
    if (activeTab && next.name !== activeTab.jobName) {
      const key = definitionDocKey(app, next.name, jobIndex)
      setTabKeys(tabKeys.map((tabKey) => (tabKey === activeTab.key ? key : tabKey)))
      setActiveKey(key)
    }
  }

  const addJobInApp = useCallback(
    async (targetApp: string) => {
      if (!targetApp) return
      await catalog.ensureApp(targetApp)
      const base = drafts[targetApp] ?? readJobs(catalog.specs[targetApp] ?? '')
      const created: JobDef = { name: 'newJob', to: 'role:admin', message: '' }
      const next = [...base, created]
      setJobsForApp(targetApp, next)
      const index = next.length - 1
      const key = definitionDocKey(targetApp, created.name, index)
      setTabKeys([...tabKeys, key])
      setActiveKey(key)
    },
    [catalog, drafts, tabKeys],
  )

  async function addJob() {
    const targetApp =
      activeTab?.app ||
      catalog.apps.find((row) => row.app === 'procure')?.app ||
      catalog.apps[0]?.app ||
      ''
    await addJobInApp(targetApp)
  }

  const deleteJobLeaf = useCallback(
    async (leaf: DefinitionLeaf) => {
      await catalog.ensureApp(leaf.app)
      const spec = catalog.specs[leaf.app] ?? ''
      const list = drafts[leaf.app] ?? readJobs(spec)
      const idx = resolveDefinitionIndex(list, leaf)
      if (idx < 0) return
      const removedName = list[idx]?.name ?? leaf.name
      const next = list.filter((_, i) => i !== idx)
      setJobsForApp(leaf.app, next)
      if (removedName.trim()) closeTabsForJob(leaf.app, removedName)
      setBusy(true)
      catalog.setError('')
      setNote('')
      try {
        await persistJobsForApp(leaf.app, next)
        setNote(t('workflow.jobs.saved'))
      } catch (e) {
        catalog.setError(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
      }
    },
    [catalog, drafts],
  )

  const duplicateJobLeaf = useCallback(
    async (leaf: DefinitionLeaf) => {
      await catalog.ensureApp(leaf.app)
      const list = drafts[leaf.app] ?? readJobs(catalog.specs[leaf.app] ?? '')
      const src = list[leaf.index]
      if (!src) return
      const names = new Set(list.map((j) => j.name))
      let name = `${src.name}Copy`
      let n = 2
      while (names.has(name)) {
        name = `${src.name}${n}`
        n += 1
      }
      const copy: JobDef = structuredClone(src)
      copy.name = name
      const next = [...list, copy]
      setJobsForApp(leaf.app, next)
      await openLeaf({ kind: 'job', app: leaf.app, index: next.length - 1, name })
    },
    [catalog, drafts],
  )

  const treeContextMenu = useMemo(
    (): KContextMenuOptions<TreeNode<DefinitionLeaf>> => ({
      defaults: false,
      items: (node) =>
        definitionTreeContextMenuItems('job', node, {
          openLeaf: (leaf) => void openLeaf(leaf),
          addInApp: (app) => void addJobInApp(app),
          duplicateLeaf: (leaf) => void duplicateJobLeaf(leaf),
          deleteLeaf: deleteJobLeaf,
        }),
    }),
    [addJobInApp, deleteJobLeaf, duplicateJobLeaf],
  )

  async function save() {
    if (!app) return
    setBusy(true)
    catalog.setError('')
    setNote('')
    try {
      await persistJobsForApp(app, jobs)
      setNote(t('workflow.jobs.saved'))
    } catch (e) {
      catalog.setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function runNow() {
    if (!job?.name.trim()) return
    setBusy(true)
    catalog.setError('')
    setNote('')
    try {
      await gqlFetch(
        `mutation ($app: String!, $name: String!) { jobRun(app: $app, name: $name) { id status } }`,
        { app, name: job.name.trim() },
      )
      setNote(t('workflow.jobs.ran'))
    } catch (e) {
      catalog.setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const action = job ? jobAction(job) : 'notify'

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-[var(--kg-bg)]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--kg-border)] px-4 py-2.5">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-base font-semibold text-[var(--kg-text)]">{t('workflow.jobs.definitions')}</h1>
          <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.jobs.definitions_hint')}</p>
        </div>
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
          {note ? <p className="max-w-[18rem] truncate text-sm text-[var(--kg-success)]">{note}</p> : null}
          <Button size="sm" variant="secondary" onClick={() => void addJob()}>
            {t('workflow.jobs.add')}
          </Button>
          <Button size="sm" disabled={busy || !app} onClick={() => void save()}>
            {t('workflow.jobs.save')}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy || !job} onClick={() => void runNow()}>
            {t('workflow.jobs.run_now')}
          </Button>
        </div>
      </header>
      {catalog.error ? (
        <div className="px-4 pt-[var(--kg-space-04)]">
          <Alert variant="danger">{catalog.error}</Alert>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[min(18rem,38vw)] shrink-0 flex-col border-r border-[var(--kg-border)] bg-[var(--kg-surface)]">
          <p className="border-b border-[var(--kg-border)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
            {t('workflow.jobs.tree')}
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <KTreeView
              nodes={treeNodes}
              selectedId={activeKey || undefined}
              loading={catalog.loading}
              emptyMessage={t('workflow.jobs.tree_empty')}
              contextMenu={treeContextMenu}
              onSelect={(node) => {
                if (node.data?.kind === 'job') void openLeaf(node.data)
              }}
            />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <ClosableTabBar
            tabs={tabs}
            activeKey={activeKey || null}
            onSelect={(key) => {
              setActiveKey(key)
              if (!tabKeys.includes(key)) setTabKeys([...tabKeys, key])
            }}
            onClose={closeTab}
          />
          {!job ? (
            <p className="p-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.jobs.pick_from_tree')}</p>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('workflow.editor.name')}>
                  <Input value={job.name} onChange={(e) => patch({ ...job, name: e.target.value })} />
                </Field>
                <Field label={t('workflow.jobs.schedule')}>
                  <Input
                    value={job.schedule ?? ''}
                    placeholder="0 9 * * 1-5"
                    onChange={(e) => patch({ ...job, schedule: e.target.value || undefined })}
                  />
                </Field>
                <Field label={t('workflow.jobs.as')}>
                  <Input
                    value={job.as ?? ''}
                    placeholder="role:admin"
                    onChange={(e) => patch({ ...job, as: e.target.value || undefined })}
                  />
                </Field>
                <Field label={t('workflow.editor.action_mode')}>
                  <select
                    className={inputClass + ' h-9 text-sm'}
                    value={action}
                    onChange={(e) => patch(applyJobAction(job, e.target.value as JobAction))}
                  >
                    {ACTIONS.map((item) => (
                      <option key={item} value={item}>
                        {t(`workflow.jobs.action_${item}`)}
                      </option>
                    ))}
                  </select>
                </Field>
                {action === 'notify' ? (
                  <>
                    <Field label={t('workflow.editor.to')}>
                      <Input value={job.to ?? ''} onChange={(e) => patch({ ...job, to: e.target.value })} />
                    </Field>
                    <Field label={t('workflow.editor.level')}>
                      <select
                        className="w-full rounded border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 py-1.5 text-sm"
                        value={job.level?.trim() || 'normal'}
                        onChange={(e) => patch({ ...job, level: e.target.value })}
                      >
                        {(['critical', 'warning', 'normal', 'info'] as const).map((level) => (
                          <option key={level} value={level}>
                            {level.charAt(0).toUpperCase() + level.slice(1)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t('workflow.editor.message')} className="sm:col-span-2">
                      <Input value={job.message ?? ''} onChange={(e) => patch({ ...job, message: e.target.value })} />
                    </Field>
                    <label className="col-span-full flex items-center gap-2 text-sm text-[var(--kg-text)]">
                      <input
                        type="checkbox"
                        checked={Boolean(job.sendMail)}
                        onChange={(e) => patch({ ...job, sendMail: e.target.checked || undefined })}
                      />
                      {t('workflow.jobs.send_mail')}
                    </label>
                  </>
                ) : (
                  <Field label={t(`workflow.jobs.action_${action}`)} className="sm:col-span-2">
                    <Input
                      value={(action === 'command' ? job.command : action === 'query' ? job.query : job.workflow) ?? ''}
                      onChange={(e) =>
                        patch({
                          ...job,
                          command: action === 'command' ? e.target.value : undefined,
                          query: action === 'query' ? e.target.value : undefined,
                          workflow: action === 'workflow' ? e.target.value : undefined,
                        })
                      }
                    />
                  </Field>
                )}
                <div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      void (async () => {
                        if (!app || jobIndex < 0) return
                        const current = jobs[jobIndex]
                        if (!(await confirmDelete(current?.name))) return
                        const next = jobs.filter((_, i) => i !== jobIndex)
                        const name = current?.name ?? ''
                        setJobsForApp(app, next)
                        if (name.trim()) closeTabsForJob(app, name)
                        setBusy(true)
                        catalog.setError('')
                        setNote('')
                        try {
                          await persistJobsForApp(app, next)
                          setNote(t('workflow.jobs.saved'))
                        } catch (e) {
                          catalog.setError(e instanceof Error ? e.message : String(e))
                        } finally {
                          setBusy(false)
                        }
                      })()
                    }}
                  >
                    {t('workflow.jobs.delete')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <KAppStatus />
    </div>
  )
}

function locateJob(jobs: JobDef[], tab: JobTab): { job: JobDef | null; jobIndex: number } {
  const at = jobs[tab.index]
  if (at && at.name === tab.jobName) return { job: at, jobIndex: tab.index }
  const idx = jobs.findIndex((j) => j.name === tab.jobName)
  if (idx >= 0) return { job: jobs[idx], jobIndex: idx }
  if (at) return { job: at, jobIndex: tab.index }
  return { job: null, jobIndex: -1 }
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={'flex min-w-0 flex-col gap-1 text-xs text-[var(--kg-text-muted)] ' + (className ?? '')}>
      {label}
      {children}
    </label>
  )
}