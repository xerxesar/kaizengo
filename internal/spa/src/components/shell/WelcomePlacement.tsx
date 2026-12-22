import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib'
import { usePlacement } from '@/lib/placement'

/** Post-login welcome: pick the active company (and optionally site/project). */
export function WelcomePlacement() {
  const { companies, sites, projects, setSelection } = usePlacement()
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? '')
  const [siteId, setSiteId] = useState('')
  const [projectId, setProjectId] = useState('')

  const companySites = sites.filter((s) => !companyId || !s.companyId || s.companyId === companyId)
  const companyProjects = projects.filter((p) => !companyId || !p.companyId || p.companyId === companyId)

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[var(--kg-bg)] p-6">
      <div className="w-full max-w-lg rounded-xl border border-[var(--kg-border)] bg-[var(--kg-header-bg)] p-6 shadow-sm">
        <h1 className="text-xl font-semibold">{t('shell.welcome.title')}</h1>
        <p className="mt-1 text-sm text-[var(--kg-text-muted)]">{t('shell.welcome.subtitle')}</p>

        <label className="mt-5 block text-sm font-medium">{t('shell.placement.company')}</label>
        <div className="mt-2 flex flex-wrap gap-2">
          {companies.map((c) => (
            <Button
              key={c.id}
              variant={c.id === companyId ? 'primary' : 'secondary'}
              onClick={() => {
                setCompanyId(c.id)
                setSiteId('')
                setProjectId('')
              }}
            >
              {c.name}
            </Button>
          ))}
          {!companies.length && <span className="text-sm text-[var(--kg-text-muted)]">{t('shell.placement.none')}</span>}
        </div>

        {companySites.length > 1 ? (
          <>
            <label className="mt-5 block text-sm font-medium">{t('shell.placement.site')}</label>
            <select
              className="mt-2 w-full rounded-md border border-[var(--kg-border)] bg-transparent px-3 py-2 text-sm"
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
            >
              <option value="">{t('shell.placement.all')}</option>
              {companySites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </>
        ) : null}

        {companyProjects.length > 1 ? (
          <>
            <label className="mt-5 block text-sm font-medium">{t('shell.placement.project')}</label>
            <select
              className="mt-2 w-full rounded-md border border-[var(--kg-border)] bg-transparent px-3 py-2 text-sm"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">{t('shell.placement.all')}</option>
              {companyProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </>
        ) : null}

        <Button
          className="mt-6 w-full"
          disabled={!companyId && companies.length > 0}
          onClick={() => setSelection({ companyId, siteId, projectId })}
        >
          {t('shell.welcome.continue')}
        </Button>
      </div>
    </main>
  )
}
