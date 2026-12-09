import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlowProvider,
  XyFlow,
  XyFlowHost,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type EdgeOffsets,
  type OnNodesChange,
} from '@/lib/xyflow'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { LayoutGrid, Maximize2, Minimize2, Redo2, Undo2 } from 'lucide-react'

import { WorkflowInspector } from './Inspector'
import { KAppStatus, KTreeView, useUrlCsvParam, useUrlStringParam, type KContextMenuOptions, type TreeNode } from '@/k'
import { confirmDelete, inputClass, t } from '@/lib'
import {
  applyAutoLayout,
  buildCanvas,
  edgePortLabel,
  edgesFromFlow,
  kindColor,
  layoutFromNodes,
  paintEdge,
  topologyKey,
  type FlowEdge,
  type FlowNode,
} from './graph'
import { defaultStep, PALETTE_KINDS, type PaletteKind } from './kinds'
import {
  TRIGGER_ID,
  readWorkflows,
  type Wf,
  type WfStep,
} from './spec'
import { FlowNodeView, WfPortLayoutContext } from './nodeView'
import { WfEdgeBendContext, WfEdgeView } from './edgeView'
import { ClosableTabBar, type ClosableTab } from '@/components/shell/ClosableTabBar'
import {
  definitionDocKey,
  parseDefinitionDocKey,
  resolveDefinitionIndex,
  tabLabel,
  type DefinitionLeaf,
} from './definitionKeys'
import { applyWorkflows } from './platformDomain'
import { buildDefinitionTree, useDomainSpecs } from './useDomainSpecs'
import { definitionTreeContextMenuItems } from './treeContextMenu'

type EditorTab = ClosableTab & {
  app: string
  workflowName: string
  index: number
}

const nodeTypes = { wf: FlowNodeView }
const edgeTypes = { wfEdge: WfEdgeView }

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
  onEditNode,
  patch,
}: {
  workflow: Wf
  selected: string
  setSelected: (id: string) => void
  onEditNode: (id: string) => void
  patch: (next: Wf) => void
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([])
  const nodesRef = useRef(nodes)
  const edgesRef = useRef(edges)
  nodesRef.current = nodes
  edgesRef.current = edges
  const { screenToFlowPosition, fitView, getNodes, getEdges } = useReactFlow()
  const updateNodeInternals = useUpdateNodeInternals()
  const fitViewRef = useRef(fitView)
  fitViewRef.current = fitView
  const flowWrapRef = useRef<HTMLDivElement>(null)
  const [paneMenu, setPaneMenu] = useState<PaneMenu | null>(null)
  const dragging = useRef(false)
  const edgePathDragging = useRef(false)
  const edgeDragRaf = useRef<number | null>(null)
  const pendingEdgeOffsets = useRef<{ id: string; offsets: EdgeOffsets | undefined } | null>(null)
  const resizing = useRef(false)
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

  const graphKey = useMemo(() => topologyKey(workflow), [workflow])
  const layoutKey = JSON.stringify(workflow.flow?.layout ?? {})
  const fitKey = workflow.steps.map((step) => step.id).join('\0')

  useEffect(() => {
    if (dragging.current || edgePathDragging.current || resizing.current) return
    const next = buildCanvas(workflowRef.current, selectedRef.current)
    setNodes((current) => mergeNodes(current, next.nodes))
    setEdges((current) =>
      next.edges.map((edge) => ({
        ...edge,
        selected: current.find((item) => item.id === edge.id)?.selected,
      })),
    )
  }, [graphKey, setNodes, setEdges])

  useEffect(() => {
    if (dragging.current || edgePathDragging.current || resizing.current) return
    const layout = workflowRef.current.flow?.layout
    if (!layout) return
    setNodes((current) => {
      let changed = false
      const next = current.map((node) => {
        const point = layout[node.id]
        if (!point) return node
        const width = point.w && point.w > 0 ? point.w : node.width
        const height = point.h && point.h > 0 ? point.h : node.height
        const turn = (point.r ? (((point.r % 4) + 4) % 4) : 0) as 0 | 1 | 2 | 3
        const nodeTurn = node.data.turn ?? 0
        const flip = !!point.f
        if (
          node.position.x === point.x &&
          node.position.y === point.y &&
          node.width === width &&
          node.height === height &&
          nodeTurn === turn &&
          !!node.data.flip === flip
        ) {
          return node
        }
        changed = true
        return {
          ...node,
          position: { x: point.x, y: point.y },
          width,
          height,
          style: { ...node.style, width, height },
          data: { ...node.data, turn: turn || undefined, flip: flip || undefined },
        }
      })
      return changed ? next : current
    })
  }, [layoutKey, setNodes])

  useEffect(() => {
    const frame = requestAnimationFrame(() => fitViewRef.current({ padding: 48, maxZoom: 1 }))
    return () => cancelAnimationFrame(frame)
  }, [fitKey])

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

  function persistCanvas() {
    syncGraph(getNodes() as FlowNode[], getEdges() as FlowEdge[])
  }

  function patchNodePorts(id: string, next: { turn?: 0 | 1 | 2 | 3; flip?: boolean }) {
    const node = (getNodes() as FlowNode[]).find((item) => item.id === id)
    const turn = (next.turn !== undefined ? next.turn : (node?.data.turn ?? 0)) as 0 | 1 | 2 | 3
    const flip = next.flip !== undefined ? next.flip : !!node?.data.flip
    setNodes((current) =>
      current.map((item) =>
        item.id === id
          ? { ...item, data: { ...item.data, turn: turn || undefined, flip: flip || undefined } }
          : item,
      ),
    )
    const w = workflowRef.current
    const prev = w.flow?.layout?.[id]
    const point = {
      x: node?.position.x ?? prev?.x ?? 0,
      y: node?.position.y ?? prev?.y ?? 0,
      ...(prev?.w && prev.w > 0 ? { w: prev.w } : {}),
      ...(prev?.h && prev.h > 0 ? { h: prev.h } : {}),
      ...(turn ? { r: turn } : {}),
      ...(flip ? { f: true } : {}),
    }
    patch({
      ...w,
      flow: {
        ...w.flow,
        edges: edgesFromFlow(getEdges() as FlowEdge[]),
        layout: { ...(w.flow?.layout ?? {}), [id]: point },
      },
    })
    requestAnimationFrame(() => updateNodeInternals(id))
  }

  const portLayout = {
    rotate: (id: string) => {
      const node = (getNodes() as FlowNode[]).find((item) => item.id === id)
      const turn = ((((node?.data.turn ?? 0) + 1) % 4) || 0) as 0 | 1 | 2 | 3
      patchNodePorts(id, { turn })
    },
    flip: (id: string) => {
      const node = (getNodes() as FlowNode[]).find((item) => item.id === id)
      patchNodePorts(id, { flip: !node?.data.flip })
    },
  }

  const updateEdgeOffsets = useCallback(
    (edgeId: string, offsets: EdgeOffsets | undefined, commit: boolean) => {
      edgePathDragging.current = !commit
      const apply = (id: string, nextOffsets: EdgeOffsets | undefined, doCommit: boolean) => {
        setEdges((current) => {
          const next = current.map((edge) => {
            if (edge.id !== id) return edge
            const data = { ...edge.data, kind: edge.data?.kind ?? 'action' }
            if (nextOffsets) {
              data.offsets = nextOffsets
              delete data.bend
            } else {
              delete data.offsets
              delete data.bend
            }
            return { ...edge, data }
          })
          if (doCommit) syncGraph(nodesRef.current, next)
          return next
        })
      }
      if (!commit) {
        pendingEdgeOffsets.current = { id: edgeId, offsets }
        if (edgeDragRaf.current == null) {
          edgeDragRaf.current = requestAnimationFrame(() => {
            edgeDragRaf.current = null
            const pending = pendingEdgeOffsets.current
            if (pending) apply(pending.id, pending.offsets, false)
          })
        }
        return
      }
      if (edgeDragRaf.current != null) {
        cancelAnimationFrame(edgeDragRaf.current)
        edgeDragRaf.current = null
      }
      pendingEdgeOffsets.current = null
      apply(edgeId, offsets, true)
    },
    [setEdges],
  )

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
        targetHandle:
          targetNode?.data.kind === 'condition'
            ? 'in'
            : targetNode?.data.kind === 'job'
              ? conn.targetHandle === 'release'
                ? 'release'
                : 'run'
              : undefined,
        type: 'wfEdge',
        data: {
          kind,
          when,
          input:
            targetNode?.data.kind === 'job' ? (conn.targetHandle === 'release' ? 'release' : 'run') : undefined,
          label: edgePortLabel(
            when,
            targetNode?.data.kind === 'job' ? (conn.targetHandle === 'release' ? 'release' : 'run') : undefined,
          ),
        },
        ...paintEdge(kind, {
          when,
          input: targetNode?.data.kind === 'job' ? (conn.targetHandle === 'release' ? 'release' : 'run') : undefined,
        }),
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

  function handleNodesChange(changes: Parameters<OnNodesChange<FlowNode>>[0]) {
    if (changes.getByType('position').some((change) => change.dragging)) dragging.current = true
    if (changes.getByType('dimensions').some((change) => change.resizing)) resizing.current = true
    onNodesChange(changes)
    if (changes.getByType('dimensions').some((change) => change.resizing === false)) {
      resizing.current = false
      requestAnimationFrame(persistCanvas)
    }
  }

  return (
    <div ref={flowWrapRef} className="absolute inset-0">
      {paneMenu ? (
        <CanvasContextMenu
          menu={paneMenu}
          onClose={() => setPaneMenu(null)}
          onPick={(kind) => addStepAt(kind, { x: paneMenu.flowX, y: paneMenu.flowY })}
        />
      ) : null}
      <WfPortLayoutContext.Provider value={portLayout}>
      <WfEdgeBendContext.Provider value={updateEdgeOffsets}>
        <XyFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onEdgesDelete={onEdgesDelete}
          onSelectionChange={({ nodes: selectedNodes }) => {
            const id = selectedNodes[0]?.id ?? ''
            if (id !== selectedRef.current) setSelected(id)
          }}
          onNodeDoubleClick={(_, node) => onEditNode(node.id)}
          onNodeDragStart={() => {
            dragging.current = true
          }}
          onNodeDragStop={(_event, _node, dragged) => {
            const w = workflowRef.current
            const latest = getNodes() as FlowNode[]
            const moved = (dragged as FlowNode[]).some((node) => {
              const prev = w.flow?.layout?.[node.id]
              return !prev || prev.x !== node.position.x || prev.y !== node.position.y
            })
            if (moved) {
              patch({
                ...w,
                flow: {
                  ...w.flow,
                  edges: edgesFromFlow(getEdges() as FlowEdge[]),
                  layout: layoutFromNodes(latest),
                },
              })
            }
            requestAnimationFrame(() => {
              dragging.current = false
            })
          }}
          onPaneContextMenu={onPaneContextMenu}
          onInit={(instance) => instance.fitView({ padding: 48, maxZoom: 1 })}
          connectionMode={ConnectionMode.Strict}
          connectionRadius={28}
          panOnScroll
          selectionOnDrag={false}
          zoomOnDoubleClick={false}
          nodesDraggable
          nodesConnectable
          elementsSelectable
          edgesFocusable
          selectNodesOnDrag={false}
          deleteKeyCode={['Backspace', 'Delete']}
          defaultEdgeOptions={{ type: 'wfEdge' }}
          connectionLineStyle={{ stroke: 'var(--kg-border-strong)', strokeWidth: 2 }}
          className="bg-[var(--kg-bg)]"
          minZoom={0.35}
        >
          <Background gap={20} size={1.25} color="var(--kg-border-strong)" />
          <Controls showInteractive={false} />
        </XyFlow>
      </WfEdgeBendContext.Provider>
      </WfPortLayoutContext.Provider>
    </div>
  )
}

function tabFromKey(key: string, appTitle: (app: string) => string | undefined): EditorTab | null {
  const parsed = parseDefinitionDocKey(key)
  if (!parsed) return null
  const name = parsed.name
  return {
    key,
    label: tabLabel(appTitle(parsed.app), parsed.app, name),
    app: parsed.app,
    workflowName: name,
    index: parsed.index,
  }
}

export default function Editor() {
  const catalog = useDomainSpecs('workflow')
  const [drafts, setDrafts] = useState<Record<string, Wf[]>>({})
  const treeNodes = useMemo(
    () => buildDefinitionTree(catalog.apps, catalog.specs, 'workflow', drafts),
    [catalog.apps, catalog.specs, drafts],
  )
  const [tabKeys, setTabKeys] = useUrlCsvParam('tabs')
  const [activeKey, setActiveKey] = useUrlStringParam('tab')
  const tabs = useMemo(
    () =>
      tabKeys
        .map((key) => tabFromKey(key, catalog.appTitle))
        .filter((tab): tab is EditorTab => tab !== null),
    [tabKeys, catalog.appTitle],
  )
  const [selected, setSelected] = useState<string | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [saveNote, setSaveNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const historyRef = useRef<Record<string, { past: Wf[]; future: Wf[] }>>({})
  const skipHistory = useRef(false)
  const [, setHistoryTick] = useState(0)

  const activeTab = tabs.find((tab) => tab.key === activeKey) ?? null
  const app = activeTab?.app ?? ''
  const workflows = app ? (drafts[app] ?? readWorkflows(catalog.specs[app] ?? '')) : []
  const { workflow, workflowIndex } = activeTab
    ? locateWorkflow(workflows, activeTab)
    : { workflow: null as Wf | null, workflowIndex: -1 }

  useEffect(() => {
    setDrafts((prev) => {
      let next = prev
      for (const [name, spec] of Object.entries(catalog.specs)) {
        if (prev[name] !== undefined) continue
        next = { ...next, [name]: readWorkflows(spec) }
      }
      return next
    })
  }, [catalog.specs])

  async function openLeaf(leaf: DefinitionLeaf) {
    const spec = await catalog.ensureApp(leaf.app)
    const items = drafts[leaf.app] ?? readWorkflows(spec)
    const index =
      leaf.index >= 0 && items[leaf.index] ? leaf.index : items.findIndex((w) => w.name === leaf.name)
    const resolvedIndex = index >= 0 ? index : leaf.index
    const name = items[resolvedIndex]?.name ?? leaf.name
    const key = definitionDocKey(leaf.app, name, resolvedIndex)
    const label = tabLabel(catalog.appTitle(leaf.app), leaf.app, name)
    setTabKeys(tabKeys.includes(key) ? tabKeys : [...tabKeys, key])
    setActiveKey(key)
    setSelected(null)
    setInspectorOpen(false)
  }

  function closeTab(key: string) {
    const list = tabKeys
    const next = list.filter((tabKey) => tabKey !== key)
    if (activeKey === key) {
      const closedAt = list.findIndex((tabKey) => tabKey === key)
      const fallback = next[closedAt] ?? next[closedAt - 1] ?? ''
      setActiveKey(fallback)
      setSelected(null)
      setInspectorOpen(false)
    }
    setTabKeys(next)
  }

  function closeTabsForWorkflow(appName: string, workflowName: string) {
    const list = tabKeys
    const next = list.filter((tabKey) => {
      const tab = tabFromKey(tabKey, catalog.appTitle)
      return !(tab && tab.app === appName && tab.workflowName === workflowName)
    })
    if (activeKey) {
      const active = tabFromKey(activeKey, catalog.appTitle)
      if (active && active.app === appName && active.workflowName === workflowName) {
        const closedAt = list.findIndex((tabKey) => tabKey === activeKey)
        const fallback = next[closedAt] ?? next[closedAt - 1] ?? ''
        setActiveKey(fallback)
        setSelected(null)
        setInspectorOpen(false)
      }
    }
    setTabKeys(next)
  }

  function setWorkflowsForApp(appName: string, list: Wf[]) {
    setDrafts((prev) => ({ ...prev, [appName]: list }))
  }

  function patch(next: Wf) {
    if (!app || workflowIndex < 0) return
    const histKey = activeTab?.key ?? `${app}:${workflowIndex}`
    if (!skipHistory.current && workflow) {
      const bucket = historyRef.current[histKey] ?? { past: [], future: [] }
      bucket.past = [...bucket.past, structuredClone(workflow)].slice(-80)
      bucket.future = []
      historyRef.current[histKey] = bucket
      setHistoryTick((n) => n + 1)
    }
    skipHistory.current = false
    setWorkflowsForApp(
      app,
      workflows.map((w, i) => (i === workflowIndex ? next : w)),
    )
    if (activeTab && next.name !== activeTab.workflowName) {
      const key = definitionDocKey(app, next.name, workflowIndex)
      setTabKeys(tabKeys.map((tabKey) => (tabKey === activeTab.key ? key : tabKey)))
      setActiveKey(key)
    }
  }

  const histKey = activeTab?.key ?? ''
  const canUndo = (historyRef.current[histKey]?.past.length ?? 0) > 0
  const canRedo = (historyRef.current[histKey]?.future.length ?? 0) > 0

  function undo() {
    if (!workflow || !histKey) return
    const bucket = historyRef.current[histKey]
    const prev = bucket?.past.at(-1)
    if (!prev) return
    bucket.past = bucket.past.slice(0, -1)
    bucket.future = [...bucket.future, structuredClone(workflow)]
    skipHistory.current = true
    setHistoryTick((n) => n + 1)
    patch(structuredClone(prev))
  }

  function redo() {
    if (!workflow || !histKey) return
    const bucket = historyRef.current[histKey]
    const next = bucket?.future.at(-1)
    if (!next) return
    bucket.future = bucket.future.slice(0, -1)
    bucket.past = [...bucket.past, structuredClone(workflow)]
    skipHistory.current = true
    setHistoryTick((n) => n + 1)
    patch(structuredClone(next))
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target
      if (target instanceof HTMLElement && (target.closest('input, textarea, select, [contenteditable="true"]'))) {
        return
      }
      const mod = e.metaKey || e.ctrlKey
      if (!mod) return
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if (e.key === 'z' && e.shiftKey) {
        e.preventDefault()
        redo()
      } else if (e.key === 'y') {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    function onFs() {
      setFullscreen(document.fullscreenElement === canvasRef.current)
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await canvasRef.current?.requestFullscreen()
    } catch {
      /* browser blocked fullscreen */
    }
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

  const addWorkflowInApp = useCallback(
    async (targetApp: string) => {
      if (!targetApp) return
      await catalog.ensureApp(targetApp)
      const base = drafts[targetApp] ?? readWorkflows(catalog.specs[targetApp] ?? '')
      const created: Wf = {
        name: 'newFlow',
        trigger: { command: '' },
        steps: [{ id: 'notice', type: 'notify', to: 'role:admin', message: '' }],
      }
      const next = [...base, created]
      setWorkflowsForApp(targetApp, next)
      const index = next.length - 1
      const key = definitionDocKey(targetApp, created.name, index)
      const label = tabLabel(catalog.appTitle(targetApp), targetApp, created.name)
      setTabKeys([...tabKeys, key])
      setActiveKey(key)
      selectNode(TRIGGER_ID)
    },
    [catalog, drafts, tabKeys],
  )

  async function addWorkflow() {
    const targetApp =
      activeTab?.app ||
      catalog.apps.find((row) => row.app === 'procure')?.app ||
      catalog.apps[0]?.app ||
      ''
    await addWorkflowInApp(targetApp)
  }

  const deleteWorkflowLeaf = useCallback(
    async (leaf: DefinitionLeaf) => {
      await catalog.ensureApp(leaf.app)
      const spec = catalog.specs[leaf.app] ?? ''
      const list = drafts[leaf.app] ?? readWorkflows(spec)
      const idx = resolveDefinitionIndex(list, leaf)
      if (idx < 0) return
      const removedName = list[idx]?.name ?? leaf.name
      const next = list.filter((_, i) => i !== idx)
      setWorkflowsForApp(leaf.app, next)
      if (removedName.trim()) closeTabsForWorkflow(leaf.app, removedName)
      setBusy(true)
      catalog.setError('')
      setSaveNote(null)
      try {
        await applyWorkflows(leaf.app, next)
        await catalog.refreshApp(leaf.app)
        setDrafts((prev) => {
          const out = { ...prev }
          delete out[leaf.app]
          return out
        })
        setSaveNote({ ok: true, text: t('workflow.editor.saved') })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        catalog.setError(msg)
        setSaveNote({ ok: false, text: msg })
      } finally {
        setBusy(false)
      }
    },
    [catalog, drafts],
  )

  const duplicateWorkflowLeaf = useCallback(
    async (leaf: DefinitionLeaf) => {
      await catalog.ensureApp(leaf.app)
      const list = drafts[leaf.app] ?? readWorkflows(catalog.specs[leaf.app] ?? '')
      const src = list[leaf.index]
      if (!src) return
      const names = new Set(list.map((w) => w.name))
      let name = `${src.name}Copy`
      let n = 2
      while (names.has(name)) {
        name = `${src.name}${n}`
        n += 1
      }
      const copy: Wf = structuredClone(src)
      copy.name = name
      const next = [...list, copy]
      setWorkflowsForApp(leaf.app, next)
      await openLeaf({ kind: 'workflow', app: leaf.app, index: next.length - 1, name })
    },
    [catalog, drafts],
  )

  const treeContextMenu = useMemo(
    (): KContextMenuOptions<TreeNode<DefinitionLeaf>> => ({
      defaults: false,
      items: (node) =>
        definitionTreeContextMenuItems('workflow', node, {
          openLeaf: (leaf) => void openLeaf(leaf),
          addInApp: (app) => void addWorkflowInApp(app),
          duplicateLeaf: (leaf) => void duplicateWorkflowLeaf(leaf),
          deleteLeaf: deleteWorkflowLeaf,
        }),
    }),
    [addWorkflowInApp, deleteWorkflowLeaf, duplicateWorkflowLeaf],
  )

  async function deleteStep() {
    if (!workflow || !step) return
    if (!(await confirmDelete(step.name || step.id))) return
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
    if (!app) return
    setBusy(true)
    catalog.setError('')
    setSaveNote(null)
    try {
      const res = await applyWorkflows(app, workflows)
      const detail = res.changes?.filter(Boolean).join(', ')
      setSaveNote({ ok: true, text: detail ? `${t('workflow.editor.saved')} ${detail}` : t('workflow.editor.saved') })
      await catalog.refreshApp(app)
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[app]
        return next
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setSaveNote({ ok: false, text: msg || t('workflow.editor.save_failed') })
    } finally {
      setBusy(false)
    }
  }

  const error = catalog.error

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-[var(--kg-bg)]">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--kg-border)] px-4 py-2.5">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-base font-semibold text-[var(--kg-text)]">{t('workflow.editor.title')}</h1>
          <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.subtitle_short')}</p>
        </div>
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
          <Button
            variant="secondary"
            size="sm"
            disabled={!canUndo}
            title={t('workflow.editor.undo')}
            onClick={undo}
          >
            <Undo2 className="size-3.5" />
            {t('workflow.editor.undo')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!canRedo}
            title={t('workflow.editor.redo')}
            onClick={redo}
          >
            <Redo2 className="size-3.5" />
            {t('workflow.editor.redo')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!workflow}
            title={t('workflow.editor.auto_layout')}
            onClick={() => {
              if (!workflow) return
              patch(applyAutoLayout(workflow))
            }}
          >
            <LayoutGrid className="size-3.5" />
            {t('workflow.editor.auto_layout')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!workflow}
            title={fullscreen ? t('workflow.editor.fullscreen_exit') : t('workflow.editor.fullscreen')}
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            {fullscreen ? t('workflow.editor.fullscreen_exit') : t('workflow.editor.fullscreen')}
          </Button>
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
      <div className="flex min-h-0 flex-1 items-stretch">
        <aside className="flex w-[min(18rem,38vw)] shrink-0 flex-col border-r border-[var(--kg-border)] bg-[var(--kg-surface)]">
          <p className="border-b border-[var(--kg-border)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
            {t('workflow.editor.tree')}
          </p>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <KTreeView
              nodes={treeNodes}
              selectedId={activeKey || undefined}
              loading={catalog.loading}
              emptyMessage={t('workflow.editor.tree_empty')}
              contextMenu={treeContextMenu}
              onSelect={(node) => {
                if (node.data?.kind === 'workflow') void openLeaf(node.data)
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
              setSelected(null)
              setInspectorOpen(false)
              if (!tabKeys.includes(key)) setTabKeys([...tabKeys, key])
            }}
            onClose={closeTab}
          />
          {!workflow ? (
            <p className="min-h-0 flex-1 p-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.editor.pick_from_tree')}</p>
          ) : (
            <XyFlowHost
              ref={canvasRef}
              className="min-h-0 flex-1 overflow-hidden bg-[var(--kg-bg)]"
            >
              <ReactFlowProvider>
                  <CanvasInner
                    workflow={workflow}
                    selected={selected ?? ''}
                    setSelected={(id) => setSelected(id || null)}
                    onEditNode={selectNode}
                    patch={patch}
                  />
              </ReactFlowProvider>
              {fullscreen ? (
                <div className="absolute right-3 top-3 z-20">
                  <Button
                    variant="secondary"
                    size="sm"
                    title={t('workflow.editor.fullscreen_exit')}
                    onClick={() => void toggleFullscreen()}
                  >
                    <Minimize2 className="size-3.5" />
                    {t('workflow.editor.fullscreen_exit')}
                  </Button>
                </div>
              ) : null}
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
            </XyFlowHost>
          )}
        </div>
      </div>
      <KAppStatus />
    </div>
  )
}

function locateWorkflow(workflows: Wf[], tab: EditorTab): { workflow: Wf | null; workflowIndex: number } {
  const at = workflows[tab.index]
  if (at && at.name === tab.workflowName) {
    return { workflow: at, workflowIndex: tab.index }
  }
  const idx = workflows.findIndex((w) => w.name === tab.workflowName)
  if (idx >= 0) return { workflow: workflows[idx], workflowIndex: idx }
  if (at) return { workflow: at, workflowIndex: tab.index }
  return { workflow: null, workflowIndex: -1 }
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
    style: next[i].style,
    className: next[i].className,
    connectable: next[i].connectable,
    draggable: true,
    selectable: true,
  }))
}
