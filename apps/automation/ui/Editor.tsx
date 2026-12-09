import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  useEdgesState,
  useNodesState,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

import { WorkflowInspector } from './Inspector'
import { KAppStatus } from '@/k'
import { gqlFetch, inputClass, t } from '@/lib'
import {
  buildCanvas,
  edgesFromFlow,
  kindColor,
  layoutFromNodes,
  structureKey,
  type FlowEdge,
  type FlowNode,
} from './graph'
import { defaultStep, PALETTE_KINDS, type PaletteKind } from './kinds'
import {
  TRIGGER_ID,
  readWorkflows,
  workflowsYAML,
  type Wf,
  type WfStep,
} from './spec'
import { FlowNodeView } from './nodeView'

type AppRow = { app: string; title?: string | null }

const nodeTypes = { wf: FlowNodeView }

type PaneMenu = { screenX: number; screenY: number; flowX: number; flowY: number }

function CanvasContextMenu({
  menu,
  onPick,
  onClose,
}: {
  menu: PaneMenu
  onPick: (kind: PaletteKind) => void
  onClose: () => void
}) {
  return (
    <div
      className="fixed z-50 min-w-40 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] py-1 shadow-[var(--kg-shadow)]"
      style={{ left: menu.screenX, top: menu.screenY }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
        {t('workflow.editor.context_add')}
      </p>
      {PALETTE_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="menuitem"
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)]"
          style={{ boxShadow: `inset 3px 0 0 ${kindColor(kind)}` }}
          onClick={() => {
            onPick(kind)
            onClose()
          }}
        >
          {t(`workflow.editor.kind_${kind}`)}
        </button>
      ))}
    </div>
  )
}

function CanvasInner({
  workflow,
  selected,
  setSelected,
  patch,
}: {
  workflow: Wf
  selected: string
  setSelected: (id: string) => void
  patch: (next: Wf) => void
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([])
  const { screenToFlowPosition, fitView } = useReactFlow()
  const [paneMenu, setPaneMenu] = useState<PaneMenu | null>(null)
  const dragging = useRef(false)
  const workflowRef = useRef(workflow)
  const selectedRef = useRef(selected)
  workflowRef.current = workflow
  selectedRef.current = selected

  useEffect(() => {
    if (!paneMenu) return
    const close = () => setPaneMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [paneMenu])

  const key = useMemo(() => structureKey(workflow), [workflow])

  useEffect(() => {
    if (dragging.current) return
    const next = buildCanvas(workflowRef.current, selectedRef.current)
    setNodes((current) => mergeNodes(current, next.nodes))
    setEdges(next.edges)
    requestAnimationFrame(() => fitView({ padding: 60, maxZoom: 1.25 }))
  }, [key, setNodes, setEdges, fitView])

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        data: { ...node.data, active: node.id === selected },
      })),
    )
  }, [selected, setNodes])

  function syncGraph(nextNodes: FlowNode[], nextEdges: FlowEdge[]) {
    const w = workflowRef.current
    patch({
      ...w,
      flow: {
        edges: edgesFromFlow(nextEdges),
        layout: layoutFromNodes(nextNodes),
      },
    })
  }

  function onConnect(conn: Connection) {
    if (!conn.source || !conn.target || conn.source === conn.target) return
    if (conn.target === TRIGGER_ID) return
    const targetNode = nodes.find((n) => n.id === conn.target)
    const sourceNode = nodes.find((n) => n.id === conn.source)
    if (sourceNode?.data.kind === 'condition' && conn.sourceHandle !== 'yes' && conn.sourceHandle !== 'no') {
      return
    }
    const kind = targetNode?.data.kind ?? 'action'
    const when =
      conn.sourceHandle === 'yes' ? 'yes' : conn.sourceHandle === 'no' ? 'no' : undefined
    const nextEdges: FlowEdge[] = [
      ...edges.filter(
        (e) =>
          !(
            e.source === conn.source &&
            e.target === conn.target &&
            (e.sourceHandle ?? null) === (conn.sourceHandle ?? null)
          ),
      ),
      {
        id: `e-${conn.source}-${conn.target}-${conn.sourceHandle ?? ''}-${edges.length}`,
        source: conn.source,
        target: conn.target,
        sourceHandle: conn.sourceHandle ?? undefined,
        targetHandle: targetNode?.data.kind === 'condition' ? 'in' : undefined,
        type: 'smoothstep',
        data: { kind, when },
      },
    ]
    setEdges(nextEdges)
    syncGraph(nodes, nextEdges)
  }

  function onEdgesDelete(deleted: Edge[]) {
    const drop = new Set(deleted.map((e) => e.id))
    const nextEdges = edges.filter((e) => !drop.has(e.id))
    setEdges(nextEdges)
    syncGraph(nodes, nextEdges)
  }

  function onDragStart() {
    dragging.current = true
  }

  function onDragStop(_: unknown, __: Node, dragged: Node[]) {
    dragging.current = false
    const list = dragged.length ? dragged : nodes
    const layout = layoutFromNodes(list as FlowNode[])
    patch({
      ...workflowRef.current,
      flow: {
        ...workflowRef.current.flow,
        edges: edgesFromFlow(edges),
        layout: { ...workflowRef.current.flow?.layout, ...layout },
      },
    })
  }

  function addStepAt(kind: PaletteKind, position: { x: number; y: number }) {
    const w = workflowRef.current
    let n = w.steps.length + 1
    let id = `step${n}`
    while (w.steps.some((s) => s.id === id)) {
      n += 1
      id = `step${n}`
    }
    const step = defaultStep(kind, id)
    patch({
      ...w,
      steps: [...w.steps, step],
      flow: {
        edges: edgesFromFlow(edges),
        layout: { ...w.flow?.layout, [id]: position },
      },
    })
    setSelected(id)
  }

  function onPaneContextMenu(e: ReactMouseEvent) {
    e.preventDefault()
    const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    setPaneMenu({ screenX: e.clientX, screenY: e.clientY, flowX: flowPos.x, flowY: flowPos.y })
  }

  return (
    <div className="absolute inset-0">
      {paneMenu ? (
        <CanvasContextMenu
          menu={paneMenu}
          onClose={() => setPaneMenu(null)}
          onPick={(kind) => addStepAt(kind, { x: paneMenu.flowX, y: paneMenu.flowY })}
        />
      ) : null}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onEdgesDelete={onEdgesDelete}
        onNodeClick={(_, node) => setSelected(node.id)}
        onPaneContextMenu={onPaneContextMenu}
        onNodeDragStart={onDragStart}
        onNodeDragStop={onDragStop}
        onInit={(instance) => instance.fitView({ padding: 60, maxZoom: 1.25 })}
        connectionMode={ConnectionMode.Strict}
        connectionRadius={28}
        nodesConnectable
        deleteKeyCode={['Backspace', 'Delete']}
        defaultEdgeOptions={{ type: 'smoothstep' }}
        connectionLineStyle={{ stroke: 'var(--kg-border-strong)', strokeWidth: 2 }}
        proOptions={{ hideAttribution: true }}
        className="h-full w-full bg-[var(--kg-bg)]"
        style={{ width: '100%', height: '100%' }}
        minZoom={0.35}
      >
        <Background gap={20} size={1.25} color="var(--kg-border-strong)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}

export default function Editor() {
  const [apps, setApps] = useState<AppRow[]>([])
  const [app, setApp] = useState('')
  const [spec, setSpec] = useState('')
  const [workflows, setWorkflows] = useState<Wf[]>([])
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [error, setError] = useState('')
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const workflow = workflows[index] ?? null

  const loadApps = useCallback(async () => {
    const data = await gqlFetch<{ platformDomains: AppRow[] }>(`query { platformDomains { app title } }`)
    const rows = data.platformDomains ?? []
    setApps(rows)
    setApp((cur) => cur || rows.find((r) => r.app === 'procure')?.app || rows[0]?.app || '')
  }, [])

  const loadSpec = useCallback(async (name: string) => {
    if (!name) return
    setError('')
    const data = await gqlFetch<{ platformDomain: { spec: string } | null }>(
      `query ($app: String!) { platformDomain(app: $app) { spec } }`,
      { app: name },
    )
    const text = data.platformDomain?.spec ?? ''
    setSpec(text)
    setWorkflows(readWorkflows(text))
    setIndex(0)
    setSelected(null)
    setInspectorOpen(false)
  }, [])

  useEffect(() => {
    loadApps().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [loadApps])

  useEffect(() => {
    if (app) loadSpec(app).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [app, loadSpec])

  function patch(next: Wf) {
    setWorkflows((list) => list.map((w, i) => (i === index ? next : w)))
  }

  function patchStep(id: string, step: WfStep) {
    if (!workflow) return
    patch({ ...workflow, steps: workflow.steps.map((s) => (s.id === id ? step : s)) })
  }

  const step = selected ? (workflow?.steps.find((s) => s.id === selected) ?? null) : null

  function selectNode(id: string) {
    setSelected(id)
    setInspectorOpen(true)
  }

  function closeInspector(open: boolean) {
    setInspectorOpen(open)
    if (!open) setSelected(null)
  }

  function addWorkflow() {
    const created: Wf = {
      name: 'newFlow',
      trigger: { command: '' },
      steps: [{ id: 'notice', type: 'notify', to: 'role:manager', message: '' }],
    }
    setWorkflows((list) => [...list, created])
    setIndex(workflows.length)
    selectNode(TRIGGER_ID)
  }

  function deleteStep() {
    if (!workflow || !step) return
    const edges = (workflow.flow?.edges ?? []).filter((e) => e.from !== step.id && e.to !== step.id)
    patch({
      ...workflow,
      steps: workflow.steps.filter((s) => s.id !== step.id),
      flow: { ...workflow.flow, edges },
    })
    setSelected(null)
    setInspectorOpen(false)
  }

  async function save() {
    setBusy(true)
    setError('')
    setSaveNote(null)
    try {
      const data = await gqlFetch<{
        platformSetWorkflows: {
          migrateRequired: boolean
          changes: string[]
          migrateHints: { hint: string }[]
        }
      }>(
        `mutation ($app: String!, $workflows: String!) {
          platformSetWorkflows(app: $app, workflows: $workflows) {
            migrateRequired
            changes
            migrateHints { hint }
          }
        }`,
        { app, workflows: workflowsYAML(workflows) },
      )
      const res = data.platformSetWorkflows
      if (res.migrateRequired) {
        const why = res.migrateHints.map((h) => h.hint).filter(Boolean).join(' ')
        setSaveNote({ ok: false, text: why || t('workflow.editor.save_failed') })
        return
      }
      const detail = res.changes?.filter(Boolean).join(', ')
      setSaveNote({ ok: true, text: detail ? `${t('workflow.editor.saved')} ${detail}` : t('workflow.editor.saved') })
      await loadSpec(app)
    } catch (e) {
      setSaveNote({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-[36rem] flex-1 flex-col bg-[var(--kg-bg)]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--kg-border)] px-4 py-2.5">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-base font-semibold text-[var(--kg-text)]">{t('workflow.editor.title')}</h1>
          <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.subtitle_short')}</p>
        </div>
        <label className="flex flex-col gap-0.5 text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
          {t('workflow.editor.app')}
          <select className={inputClass + ' h-9 min-w-[9rem] text-sm normal-case'} value={app} onChange={(e) => setApp(e.target.value)}>
            {apps.map((row) => (
              <option key={row.app} value={row.app}>
                {row.title || row.app}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
          {t('workflow.editor.workflow')}
          <select
            className={inputClass + ' h-9 min-w-[9rem] text-sm normal-case'}
            value={String(index)}
            onChange={(e) => {
              setIndex(Number(e.target.value))
              setSelected(null)
              setInspectorOpen(false)
            }}
          >
            {workflows.map((w, i) => (
              <option key={`${w.name}-${i}`} value={i}>
                {w.name || t('workflow.editor.new')}
              </option>
            ))}
          </select>
        </label>
        {workflow ? (
          <label className="flex flex-col gap-0.5 text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
            {t('workflow.editor.name')}
            <input
              className={inputClass + ' h-9 min-w-[10rem] text-sm normal-case'}
              value={workflow.name}
              onChange={(e) => patch({ ...workflow, name: e.target.value })}
            />
          </label>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {saveNote ? (
            <p
              role="status"
              className={
                'max-w-[18rem] truncate text-sm ' +
                (saveNote.ok ? 'text-[var(--kg-success)]' : 'text-[var(--kg-danger)]')
              }
              title={saveNote.text}
            >
              {saveNote.text}
            </p>
          ) : null}
          <Button variant="secondary" size="sm" onClick={addWorkflow}>
            {t('workflow.editor.new')}
          </Button>
          <Button size="sm" disabled={busy || !app} onClick={save}>
            {busy ? t('workflow.editor.saving') : t('workflow.editor.save')}
          </Button>
        </div>
      </header>
      {saveNote ? (
        <div className="px-4 pt-[var(--kg-space-04)]">
          <Alert variant={saveNote.ok ? 'success' : 'danger'}>{saveNote.text}</Alert>
        </div>
      ) : null}
      {error ? (
        <div className="px-4 pt-[var(--kg-space-04)]">
          <Alert variant="danger">{error}</Alert>
        </div>
      ) : null}
      {!workflow ? (
        <p className="p-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.editor.empty')}</p>
      ) : (
        <div className="relative min-h-0 flex-1 basis-0 overflow-hidden">
          <div className="absolute inset-0">
            <ReactFlowProvider>
              <CanvasInner
                workflow={workflow}
                selected={selected ?? ''}
                setSelected={selectNode}
                patch={patch}
              />
            </ReactFlowProvider>
          </div>
          <WorkflowInspector
            open={inspectorOpen && selected !== null}
            onOpenChange={closeInspector}
            ownerApp={app}
            workflow={workflow}
            selected={selected ?? TRIGGER_ID}
            step={step}
            patch={patch}
            patchStep={patchStep}
            setSelected={selectNode}
            onDeleteStep={deleteStep}
          />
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
    position: next[i].position,
    data: next[i].data,
    width: next[i].width,
    height: next[i].height,
    className: next[i].className,
    connectable: next[i].connectable,
  }))
}
