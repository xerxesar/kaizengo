import { useEffect, useMemo, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { KAppStatus, KTreeView, useUrlStringParam } from '@/k'
import { t, type TreeNode, Card, Toolbar, FormActions } from '@/lib'
import { formatCalendarValue } from '@/lib/calendar-runtime'
import { usePlacement } from '@/lib/placement'
import { IdentityToolbar } from '../lib/IdentityToolbar'
import { PlacementSection } from '../lib/PlacementSection'
import {
  ORG_UNIT_TYPES,
  createOrgUnit,
  fetchOrgTree,
  flattenTree,
  formatUnitType,
  type OrgUnitNode,
} from '../lib/graphql'
import { initIdentity, useIdentityState } from '../lib/state'

export default function Structure() {
  const identity = useIdentityState()

  const [tree, setTree] = useState<OrgUnitNode[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useUrlStringParam('unit')
  const [showModal, setShowModal] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState('department')
  const [newParentId, setNewParentId] = useState('')
  const [newCompanyId, setNewCompanyId] = useState('')
  const [newProjectId, setNewProjectId] = useState('')
  const [newSiteId, setNewSiteId] = useState('')

  const placement = usePlacement()
  const org = identity.selectedOrg

  const placementSites = placement.sites.filter(
    (s) => !newCompanyId || !s.companyId || s.companyId === newCompanyId,
  )
  const placementProjects = placement.projects.filter(
    (p) => !newCompanyId || !p.companyId || p.companyId === newCompanyId,
  )

  function openAddUnit() {
    setNewName('')
    setNewType('department')
    setNewParentId('')
    setNewCompanyId(placement.selection.companyId ?? '')
    setNewProjectId(placement.selection.projectId ?? '')
    setNewSiteId(placement.selection.siteId ?? '')
    setShowModal(true)
  }

  function placementLabel(id: string | null | undefined, nameOf: (id: string) => string) {
    if (!id) return t('identity.structure.unbound')
    return nameOf(id) || id
  }

  function toTreeNodes(nodes: OrgUnitNode[]): TreeNode<OrgUnitNode>[] {
    return nodes.map((n) => ({
      id: n.id,
      label: n.name,
      meta: formatUnitType(n.type, t),
      data: n,
      children: n.children?.length ? toTreeNodes(n.children) : undefined,
    }))
  }

  const flatUnits = useMemo(() => flattenTree(tree), [tree])
  const selectedNode = useMemo(
    () => flatUnits.find((u) => u.id === selectedId) ?? null,
    [flatUnits, selectedId],
  )
  const treeNodes = useMemo(() => toTreeNodes(tree), [tree])

  async function load() {
    if (!org) return
    setLoading(true)
    setError('')
    try {
      const data = await fetchOrgTree(org.id)
      setTree(data.orgTree)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function submitUnit() {
    if (!org || !newName.trim()) return
    setLoading(true)
    setError('')
    try {
      await createOrgUnit(org.id, newType, newName.trim(), newParentId || undefined, {
        companyId: newCompanyId,
        projectId: newProjectId,
        siteId: newSiteId,
      })
      setNewName('')
      setShowModal(false)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setLoading(false)
    }
  }

  useEffect(() => {
    void initIdentity()
  }, [])

  useEffect(() => {
    if (identity.ready && org?.id) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity.ready, org?.id])

  if (identity.loading) {
    return (
      <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
        <Progress indeterminate className="w-48 max-w-full" />
      </div>
    )
  }

  return (
    <>
      <IdentityToolbar />

      {identity.error ? (
        <Alert variant="danger">{identity.error}</Alert>
      ) : !org ? (
        <Alert variant="warning">{t('identity.no_org')}</Alert>
      ) : (
        <>
          {error ? (
            <Alert variant="danger">
              <div className="min-w-0 flex-1">{error}</div>
              <button
                type="button"
                className="shrink-0 text-current opacity-70 hover:opacity-100"
                aria-label="Dismiss"
                onClick={() => setError('')}
              >
                ×
              </button>
            </Alert>
          ) : null}

          <Toolbar
            start={
              <span className="text-sm font-medium text-[var(--kg-text-secondary)]">
                {t('identity.structure.count', flatUnits.length)}
              </span>
            }
            end={<Button onClick={openAddUnit}>{t('identity.structure.add')}</Button>}
          />

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <KTreeView
                nodes={treeNodes}
                selectedId={selectedId || undefined}
                loading={loading && tree.length === 0}
                onSelect={(node) => setSelectedId(node.id)}
              />
            </div>

            <div>
              {!selectedNode ? (
                <Card title={t('identity.structure.details')}>
                  <p className="text-sm text-[var(--kg-text-muted)]">
                    {t('identity.structure.select_hint')}
                  </p>
                </Card>
              ) : (
                <Card title={selectedNode.name}>
                  <dl className="detail-list">
                    <div>
                      <dt>{t('identity.structure.field.type')}</dt>
                      <dd>{formatUnitType(selectedNode.type, t)}</dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.id')}</dt>
                      <dd className="mono">{selectedNode.id}</dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.parent')}</dt>
                      <dd>
                        {selectedNode.parentId
                          ? (flatUnits.find((u) => u.id === selectedNode.parentId)?.name ??
                            selectedNode.parentId)
                          : t('identity.structure.root')}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.company')}</dt>
                      <dd>{placementLabel(selectedNode.companyId, placement.companyName)}</dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.site')}</dt>
                      <dd>{placementLabel(selectedNode.siteId, placement.siteName)}</dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.project')}</dt>
                      <dd>{placementLabel(selectedNode.projectId, placement.projectName)}</dd>
                    </div>
                    <div>
                      <dt>{t('identity.structure.field.created')}</dt>
                      <dd>
                        {selectedNode.createdAt
                          ? formatCalendarValue(selectedNode.createdAt, { dateStyle: 'medium' })
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                </Card>
              )}
            </div>
          </div>

          <div className="mt-5">
            <PlacementSection />
          </div>

          <Dialog open={showModal} onOpenChange={setShowModal} className="max-w-xl">
            <DialogHeader className="flex flex-row items-center justify-between gap-2">
              <DialogTitle>{t('identity.structure.add_title')}</DialogTitle>
            </DialogHeader>
            <DialogContent className="p-5">
                  <form
                    className="flex flex-col gap-3.5"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void submitUnit()
                    }}
                  >
                    <div className="flex flex-col gap-1">
                      <Label>
                        {t('identity.structure.name')}
                        <span className="text-[var(--kg-danger)]"> *</span>
                      </Label>
                      <Input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder={t('identity.structure.name_placeholder')}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>
                        {t('identity.structure.field.type')}
                        <span className="text-[var(--kg-danger)]"> *</span>
                      </Label>
                      <Select value={newType} onValueChange={setNewType}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ORG_UNIT_TYPES.map((u) => (
                            <SelectItem key={u.value} value={u.value}>
                              {t(u.key)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>{t('identity.structure.parent')}</Label>
                      <Select
                        value={newParentId || '__root__'}
                        onValueChange={(v) => setNewParentId(v === '__root__' ? '' : v)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={t('identity.structure.root')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__root__">{t('identity.structure.root')}</SelectItem>
                          {flatUnits.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              {`${'  '.repeat(u.depth)}${u.name} (${formatUnitType(u.type, t)})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xxs font-light text-[var(--kg-text-muted)]">
                        {t('identity.structure.parent_hint')}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="flex flex-col gap-1">
                        <Label>{t('identity.structure.field.company')}</Label>
                        <Select
                          value={newCompanyId || '__all__'}
                          onValueChange={(v) => {
                            setNewCompanyId(v === '__all__' ? '' : v)
                            setNewProjectId('')
                            setNewSiteId('')
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={t('identity.structure.unbound')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">{t('identity.structure.unbound')}</SelectItem>
                            {placement.companies.map((c) => (
                              <SelectItem key={c.id} value={c.id}>
                                {c.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label>{t('identity.structure.field.site')}</Label>
                        <Select
                          value={newSiteId || '__all__'}
                          onValueChange={(v) => setNewSiteId(v === '__all__' ? '' : v)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={t('identity.structure.unbound')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">{t('identity.structure.unbound')}</SelectItem>
                            {placementSites.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label>{t('identity.structure.field.project')}</Label>
                        <Select
                          value={newProjectId || '__all__'}
                          onValueChange={(v) => setNewProjectId(v === '__all__' ? '' : v)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={t('identity.structure.unbound')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">{t('identity.structure.unbound')}</SelectItem>
                            {placementProjects.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <FormActions>
                      <Button variant="ghost" type="button" onClick={() => setShowModal(false)}>
                        {t('identity.common.cancel')}
                      </Button>
                      <Button type="submit" disabled={loading}>
                        {loading ? '…' : t('identity.structure.create')}
                      </Button>
                    </FormActions>
                  </form>
            </DialogContent>
          </Dialog>
        </>
      )}

      <KAppStatus />

      <style>{`
        .detail-list { display: grid; gap: 0.75rem; margin: 0; }
        .detail-list div { display: grid; grid-template-columns: 6rem 1fr; gap: 0.5rem; font-size: 0.875rem; }
        .detail-list dt { font-weight: 600; color: var(--kg-text-muted); }
        .detail-list dd { margin: 0; color: var(--kg-text); }
        .detail-list .mono { font-family: var(--kg-font-mono); font-size: 0.8125rem; word-break: break-all; }
      `}</style>
    </>
  )
}
