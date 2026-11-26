import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  useEdgesState,
  useNodesState,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { KAppStatus } from '@/k'
import { gqlFetch, inputClass, t } from '@/lib'
import { argsText, parseArgs, readWorkflows, writeWorkflows, type Wf, type WfStep } from './spec'

const STEP_TYPES = ['event', 'hold', 'command', 'query'] as const
const HOLD_SIGNALS = ['approval', 'resume'] as const

type AppRow = { app: string; title?: string | null }

type FlowData = { kind: string; title: string; detail: string; active: boolean }
type FlowNode = Node<FlowData, 'wf'>
type FlowEdge = Edge<{ kind: string }>

function kindColor(kind: string): string {
  switch (kind) {
    case 'trigger':
      return 'var(--kg-primary)'
    case 'hold':
      return 'var(--kg-warning)'
    case 'event':
      return 'var(--kg-info)'
    case 'command':
      return 'var(--kg-success)'
    case 'query':
      return 'var(--kg-accent)'
    default:
      return 'var(--kg-border-strong)'
  }
}

function paintEdge(kind: string, hot: boolean): Pick<FlowEdge, 'style' | 'markerEnd'> {
  const color = kindColor(kind)
  return {
    style: { stroke: color, strokeWidth: hot ? 2.75 : 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
  }
}

const nodeTypes = { wf: FlowNodeView }

function layout(workflow: Wf | null, selected: string): { nodes: FlowNode[]; edges: FlowEdge[] } {
  if (!workflow) return { nodes: [], edges: [] }
  const nodes: FlowNode[] = [
    {
      id: 'trigger',
      type: 'wf',
      position: { x: 120, y: 0 },
      data: {
        kind: 'trigger',
        title: t('workflow.editor.trigger'),
        detail: workflow.trigger.command || workflow.name,
        active: selected === 'trigger',
      },
      width: 240,
      height: 76,
    },
  ]
  const edges: FlowEdge[] = []
  let prev = 'trigger'
  workflow.steps.forEach((step, i) => {
    nodes.push({
      id: step.id,
      type: 'wf',
      position: { x: 120, y: (i + 1) * 128 },
      data: {
        kind: step.type,
        title: step.id,
        detail: stepDetail(step),
        active: selected === step.id,
      },
      width: 240,
      height: 76,
    })
    const linked = selected === prev || selected === step.id
    edges.push({
      id: `${prev}-${step.id}`,
      source: prev,
      target: step.id,
      type: 'default',
      data: { kind: step.type },
      ...paintEdge(step.type, linked),
    })
    prev = step.id
  })
  return { nodes, edges }
}

function stepDetail(step: WfStep): string {
  if (step.type === 'event') return step.to || step.type
  if (step.type === 'hold') return step.signal === 'approval' ? step.assignees || 'approval' : step.assignees || 'resume'
  if (step.type === 'query') return step.query || step.type
  return step.command || step.type
}

function FlowNodeView({ data }: NodeProps<FlowNode>) {
  const color = kindColor(data.kind)
  return (
    <div
      className={
        'w-60 border bg-[var(--kg-surface)] px-3 py-2.5 shadow-md ' +
        (data.active ? 'border-[var(--kg-primary)] ring-2 ring-[var(--kg-primary)]/35' : 'border-[var(--kg-border)]')
      }
      style={{ boxShadow: `inset 3px 0 0 ${color}, var(--kg-shadow)` }}
    >
      {data.kind !== 'trigger' ? (
        <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !border-2 !border-[var(--kg-surface)]" style={{ background: color }} />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className={'text-[10px] font-semibold uppercase tracking-wide ' + kindClass(data.kind)}>{data.kind}</span>
      </div>
      <div className="mt-1 truncate text-sm font-medium text-[var(--kg-text)]">{data.title}</div>
      <div className="truncate text-xs text-[var(--kg-text-muted)]">{data.detail}</div>
      <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !border-2 !border-[var(--kg-surface)]" style={{ background: color }} />
    </div>
  )
}

function kindClass(kind: string): string {
  switch (kind) {
    case 'trigger':
      return 'text-[var(--kg-primary)]'
    case 'hold':
      return 'text-[var(--kg-warning)]'
    case 'event':
      return 'text-[var(--kg-info)]'
    case 'command':
      return 'text-[var(--kg-success)]'
    default:
      return 'text-[var(--kg-text-muted)]'
  }
}

export default function Editor() {
  const [apps, setApps] = useState<AppRow[]>([])
  const [app, setApp] = useState('')
  const [spec, setSpec] = useState('')
  const [workflows, setWorkflows] = useState<Wf[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState('trigger')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([])
  const workflow = workflows[index] ?? null
  const dragging = useRef(false)
  const workflowRef = useRef(workflow)
  const selectedRef = useRef(selected)
  const nodesRef = useRef(nodes)
  workflowRef.current = workflow
  selectedRef.current = selected
  nodesRef.current = nodes

  const loadApps = useCallback(async () => {
    const data = await gqlFetch<{ platformDomains: AppRow[] }>(
      `query { platformDomains { app title } }`,
    )
    const rows = data.platformDomains ?? []
    setApps(rows)
    setApp((cur) => cur || rows.find((r) => r.app === 'procure')?.app || rows[0]?.app || '')
  }, [])

  const loadSpec = useCallback(async (name: string) => {
    if (!name) return
    setError('')
    setMessage('')
    const data = await gqlFetch<{ platformDomain: { spec: string } | null }>(
      `query ($app: String!) { platformDomain(app: $app) { spec } }`,
      { app: name },
    )
    const text = data.platformDomain?.spec ?? ''
    setSpec(text)
    const list = readWorkflows(text)
    setWorkflows(list)
    setIndex(0)
    setSelected('trigger')
  }, [])

  useEffect(() => {
    loadApps().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [loadApps])

  useEffect(() => {
    if (app) loadSpec(app).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [app, loadSpec])

  const structure = useMemo(() => {
    if (!workflow) return ''
    return [
      workflow.name,
      workflow.trigger.command,
      ...workflow.steps.map((step) => `${step.id}\t${step.type}\t${stepDetail(step)}`),
    ].join('\n')
  }, [workflow])

  useEffect(() => {
    if (dragging.current) return
    const next = layout(workflowRef.current, selectedRef.current)
    setNodes((current) => mergeNodes(current, next.nodes))
    setEdges(next.edges)
  }, [structure, setNodes, setEdges])

  useEffect(() => {
    setNodes((current) => {
      let changed = false
      const next = current.map((node) => {
        const active = node.id === selected
        if (node.data.active === active) return node
        changed = true
        return { ...node, data: { ...node.data, active } }
      })
      return changed ? next : current
    })
    setEdges((current) =>
      current.map((edge) => {
        const kind = edge.data?.kind ?? 'command'
        const hot = edge.source === selected || edge.target === selected
        return { ...edge, ...paintEdge(kind, hot) }
      }),
    )
  }, [selected, setNodes, setEdges])

  function patch(next: Wf) {
    setWorkflows((list) => list.map((w, i) => (i === index ? next : w)))
  }

  function patchStep(id: string, step: WfStep) {
    if (!workflow) return
    patch({ ...workflow, steps: workflow.steps.map((s) => (s.id === id ? step : s)) })
  }

  const step = workflow?.steps.find((s) => s.id === selected) ?? null

  function onDragStart() {
    dragging.current = true
  }

  function onDragStop(_: unknown, __: Node, dragged: Node[]) {
    dragging.current = false
    if (!workflow) return
    const list = dragged.length >= nodesRef.current.length ? dragged : nodesRef.current
    const order = list
      .filter((n) => n.id !== 'trigger')
      .sort((a, b) => a.position.y - b.position.y)
      .map((n) => n.id)
    const steps = order.map((id) => workflow.steps.find((s) => s.id === id)).filter((s): s is WfStep => !!s)
    if (steps.map((s) => s.id).join() !== workflow.steps.map((s) => s.id).join()) {
      patch({ ...workflow, steps })
    }
  }

  function addWorkflow() {
    const created: Wf = {
      name: 'newFlow',
      trigger: { command: '' },
      steps: [{ id: 'notice', type: 'event', to: 'role:manager', message: '' }],
    }
    setWorkflows((list) => [...list, created])
    setIndex(workflows.length)
    setSelected('trigger')
  }

  function addStep() {
    if (!workflow) return
    let n = workflow.steps.length + 1
    let id = `step${n}`
    while (workflow.steps.some((s) => s.id === id)) {
      n += 1
      id = `step${n}`
    }
    patch({ ...workflow, steps: [...workflow.steps, { id, type: 'command', command: '' }] })
    setSelected(id)
  }

  function deleteStep() {
    if (!workflow || !step) return
    patch({ ...workflow, steps: workflow.steps.filter((s) => s.id !== step.id) })
    setSelected('trigger')
  }

  async function save() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const next = writeWorkflows(spec, workflows)
      const data = await gqlFetch<{ platformApplyDomain: { migrateRequired: boolean; changes: string[] } }>(
        `mutation ($s: String!) { platformApplyDomain(spec: $s) { migrateRequired changes } }`,
        { s: next },
      )
      if (data.platformApplyDomain.migrateRequired) {
        setError(data.platformApplyDomain.changes.join(', '))
      } else {
        setMessage(t('workflow.editor.saved'))
        await loadSpec(app)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const flow = useMemo(() => ({ nodes, edges }), [nodes, edges])

  return (
    <div className="flex min-h-[36rem] flex-1 flex-col">
      <header className="flex flex-wrap items-end gap-3 border-b border-[var(--kg-border)] px-4 py-3">
        <div>
          <h1 className="text-lg font-semibold text-[var(--kg-text)]">{t('workflow.editor.title')}</h1>
          <p className="text-sm text-[var(--kg-text-muted)]">{t('workflow.editor.subtitle')}</p>
        </div>
        <label className="flex min-w-40 flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
          {t('workflow.editor.app')}
          <select className={inputClass} value={app} onChange={(e) => setApp(e.target.value)}>
            {apps.map((row) => (
              <option key={row.app} value={row.app}>
                {row.title || row.app}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-40 flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
          {t('workflow.editor.workflow')}
          <select
            className={inputClass}
            value={String(index)}
            onChange={(e) => {
              setIndex(Number(e.target.value))
              setSelected('trigger')
            }}
          >
            {workflows.map((w, i) => (
              <option key={`${w.name}-${i}`} value={i}>
                {w.name || t('workflow.editor.new')}
              </option>
            ))}
          </select>
        </label>
        <Button variant="secondary" size="sm" onClick={addWorkflow}>
          {t('workflow.editor.new')}
        </Button>
        <Button variant="secondary" size="sm" disabled={!workflow} onClick={addStep}>
          {t('workflow.editor.add_step')}
        </Button>
        <Button size="sm" disabled={busy || !spec} onClick={save}>
          {t('workflow.editor.save')}
        </Button>
      </header>
      {error ? (
        <div className="px-4 pt-3">
          <Alert variant="danger">{error}</Alert>
        </div>
      ) : null}
      {message ? (
        <div className="px-4 pt-3">
          <Alert variant="success">{message}</Alert>
        </div>
      ) : null}
      {!workflow ? (
        <p className="p-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.editor.empty')}</p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="relative h-[36rem] min-w-0 flex-1">
            <ReactFlow
              nodes={flow.nodes}
              edges={flow.edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_, node) => setSelected(node.id)}
              onNodeDragStart={onDragStart}
              onNodeDragStop={onDragStop}
              onInit={(instance) => instance.fitView({ padding: 0.2 })}
              nodesConnectable={false}
              proOptions={{ hideAttribution: true }}
              className="bg-[var(--kg-bg)]"
            >
              <Background gap={20} size={1.25} color="var(--kg-border-strong)" />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          <aside className="flex w-80 shrink-0 flex-col gap-3 border-l border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
            {selected === 'trigger' ? (
              <>
                <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                  {t('workflow.editor.name')}
                  <Input value={workflow.name} onChange={(e) => patch({ ...workflow, name: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                  {t('workflow.editor.trigger')}
                  <Input
                    value={workflow.trigger.command}
                    onChange={(e) => patch({ ...workflow, trigger: { command: e.target.value } })}
                  />
                </label>
                <p className="text-xs font-semibold text-[var(--kg-text-secondary)]">{t('workflow.editor.record')}</p>
                <Field
                  label={t('workflow.editor.record_model')}
                  value={workflow.record?.model ?? ''}
                  onChange={(model) => patch({ ...workflow, record: { ...workflow.record, model } })}
                />
                <Field
                  label={t('workflow.editor.status_field')}
                  value={workflow.record?.statusField ?? ''}
                  onChange={(statusField) => patch({ ...workflow, record: { ...workflow.record, statusField } })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label={t('workflow.editor.on_start')}
                    value={workflow.record?.start ?? ''}
                    onChange={(start) => patch({ ...workflow, record: { ...workflow.record, start } })}
                  />
                  <Field
                    label={t('workflow.editor.on_done')}
                    value={workflow.record?.done ?? ''}
                    onChange={(done) => patch({ ...workflow, record: { ...workflow.record, done } })}
                  />
                  <Field
                    label={t('workflow.editor.on_fail')}
                    value={workflow.record?.fail ?? ''}
                    onChange={(fail) => patch({ ...workflow, record: { ...workflow.record, fail } })}
                  />
                  <Field
                    label={t('workflow.editor.on_reject')}
                    value={workflow.record?.reject ?? ''}
                    onChange={(reject) => patch({ ...workflow, record: { ...workflow.record, reject } })}
                  />
                </div>
              </>
            ) : step ? (
              <>
                <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                  {t('workflow.editor.name')}
                  <Input
                    value={step.id}
                    onChange={(e) => {
                      const id = e.target.value
                      patchStep(step.id, { ...step, id })
                      setSelected(id)
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                  {t('workflow.editor.type')}
                  <select
                    className={inputClass}
                    value={step.type}
                    onChange={(e) => patchStep(step.id, { ...step, type: e.target.value })}
                  >
                    {STEP_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  label={t('workflow.editor.step_status')}
                  value={step.status ?? ''}
                  onChange={(status) => patchStep(step.id, { ...step, status })}
                />
                <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.audience_hint')}</p>
                {step.type === 'event' ? (
                  <>
                    <Field label={t('workflow.editor.to')} value={step.to ?? ''} onChange={(to) => patchStep(step.id, { ...step, to })} />
                    <Field
                      label={t('workflow.editor.message')}
                      value={step.message ?? ''}
                      onChange={(message) => patchStep(step.id, { ...step, message })}
                    />
                  </>
                ) : null}
                {step.type === 'hold' ? (
                  <>
                    <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                      {t('workflow.editor.signal')}
                      <select
                        className={inputClass}
                        value={step.signal === 'approval' ? 'approval' : 'resume'}
                        onChange={(e) => patchStep(step.id, { ...step, signal: e.target.value })}
                      >
                        {HOLD_SIGNALS.map((signal) => (
                          <option key={signal} value={signal}>
                            {signal}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.hold_hint')}</p>
                    <Field
                      label={t('workflow.editor.assignees')}
                      value={step.assignees ?? ''}
                      onChange={(assignees) => patchStep(step.id, { ...step, assignees })}
                    />
                    <Field
                      label={t('workflow.editor.message')}
                      value={step.message ?? ''}
                      onChange={(message) => patchStep(step.id, { ...step, message })}
                    />
                  </>
                ) : null}
                {step.type === 'command' ? (
                  <Field
                    label={t('workflow.editor.command')}
                    value={step.command ?? ''}
                    onChange={(command) => patchStep(step.id, { ...step, command })}
                  />
                ) : null}
                {step.type === 'query' ? (
                  <Field
                    label={t('workflow.editor.query')}
                    value={step.query ?? ''}
                    onChange={(query) => patchStep(step.id, { ...step, query })}
                  />
                ) : null}
                {step.type === 'command' || step.type === 'query' ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
                    {t('workflow.editor.args')}
                    <textarea
                      className="min-h-28 border border-[var(--kg-border)] bg-[var(--kg-field)] p-2 font-mono text-xs text-[var(--kg-text)]"
                      value={argsText(step.args)}
                      onChange={(e) => patchStep(step.id, { ...step, args: parseArgs(e.target.value) })}
                    />
                    <span>{t('workflow.editor.args_hint')}</span>
                  </label>
                ) : null}
                <Button variant="danger" size="sm" onClick={deleteStep}>
                  {t('workflow.editor.delete_step')}
                </Button>
              </>
            ) : null}
          </aside>
        </div>
      )}
      <KAppStatus />
    </div>
  )
}

function mergeNodes(current: FlowNode[], next: FlowNode[]): FlowNode[] {
  if (current.length !== next.length || current.some((node, i) => node.id !== next[i]?.id)) {
    return next
  }
  return current.map((node, i) => ({
    ...node,
    data: next[i].data,
  }))
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-[var(--kg-text-muted)]">
      {label}
      <Input value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}
