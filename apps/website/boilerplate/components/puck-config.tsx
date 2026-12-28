import type { ComponentType, ReactNode } from 'react'
import type { Config } from '@puckeditor/core'

type P = Record<string, unknown>

function s(props: P, key: string): string {
  const v = props[key]
  return v == null ? '' : String(v)
}
function n(props: P, key: string, fallback: number): number {
  const v = Number(props[key])
  return Number.isFinite(v) && v > 0 ? v : fallback
}
function arr<T>(props: P, key: string): T[] {
  const v = props[key]
  return Array.isArray(v) ? (v as T[]) : []
}
function truthy(props: P, key: string): boolean {
  const v = props[key]
  return v === true || v === 'true' || v === '1' || v === 'yes'
}
function Slot({ slot }: { slot: unknown }) {
  if (typeof slot === 'function') {
    const Component = slot as ComponentType
    return <Component />
  }
  return null
}
function lines(value: string): string[] {
  return value.split('\n').map((x) => x.trim()).filter(Boolean)
}
function embedUrl(raw: string): string | null {
  const url = raw.trim()
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.hostname.includes('youtube.com') || u.hostname === 'youtu.be') {
      const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v')
      return id ? `https://www.youtube.com/embed/${id}` : null
    }
    if (u.hostname.includes('vimeo.com')) {
      const id = u.pathname.split('/').filter(Boolean).pop()
      return id ? `https://player.vimeo.com/video/${id}` : null
    }
  } catch {
    return null
  }
  return null
}

/**
 * Client/runtime Puck renderer — component names, props and class names mirror
 * `apps/website/ui/PageBuilder.tsx`. No fields needed: editing happens in KaizenGo.
 */
export const puckConfig: Config = {
  components: {
    Section: {
      fields: { content: { type: 'slot' } },
      render: (props: P) => (
        <section
          className={`kg-layout-section kg-tone-${s(props, 'background') || 'default'} kg-pad-${s(props, 'padding') || 'md'} kg-width-${s(props, 'width') || 'default'}${truthy(props, 'rounded') ? ' kg-rounded' : ''}`}
          style={s(props, 'backgroundImage') ? { backgroundImage: `url("${s(props, 'backgroundImage')}")` } : undefined}
        >
          <div className="kg-section-inner">
            <Slot slot={props.content} />
          </div>
        </section>
      ),
    },
    Columns: {
      fields: { left: { type: 'slot' }, right: { type: 'slot' } },
      render: (props: P) => (
        <div className={`kg-columns kg-cols-2 kg-ratio-${s(props, 'ratio') || '50-50'} kg-gap-${s(props, 'gap') || 'md'} kg-align-${s(props, 'align') || 'start'}`}>
          <div className="kg-col"><Slot slot={props.left} /></div>
          <div className="kg-col"><Slot slot={props.right} /></div>
        </div>
      ),
    },
    ThreeColumns: {
      fields: { one: { type: 'slot' }, two: { type: 'slot' }, three: { type: 'slot' } },
      render: (props: P) => (
        <div className={`kg-columns kg-cols-3 kg-gap-${s(props, 'gap') || 'md'} kg-align-${s(props, 'align') || 'start'}`}>
          <div className="kg-col"><Slot slot={props.one} /></div>
          <div className="kg-col"><Slot slot={props.two} /></div>
          <div className="kg-col"><Slot slot={props.three} /></div>
        </div>
      ),
    },
    Spacer: {
      render: (props: P) => {
        const size = s(props, 'size') || 'md'
        return (
          <div
            className={`kg-spacer kg-spacer-${size}`}
            style={size === 'custom' ? { height: `${n(props, 'height', 48)}px` } : undefined}
            aria-hidden="true"
          />
        )
      },
    },
    Divider: {
      render: (props: P) => (
        <div className={`kg-divider-wrap kg-divider-space-${s(props, 'spacing') || 'md'} kg-divider-width-${s(props, 'width') || 'contained'}`}>
          <hr className={`kg-divider kg-divider-${s(props, 'style') || 'solid'} kg-divider-${s(props, 'tone') || 'default'}`} />
        </div>
      ),
    },
    LandingHeader: {
      render: (props: P) => {
        const brand = s(props, 'brandName') || 'Brand'
        const logo = s(props, 'logoUrl')
        const links = arr<{ label?: string; href?: string }>(props, 'links')
        return (
          <header className={`kg-landing-header kg-header-${s(props, 'tone') || 'transparent'}${truthy(props, 'sticky') ? ' is-sticky' : ''}`}>
            <div className="kg-landing-header-inner">
              <a className="kg-landing-brand" href={links[0]?.href || '#'}>
                {logo ? <img src={logo} alt={brand} className="kg-landing-logo" /> : <span className="kg-landing-mark">{brand.slice(0, 1).toUpperCase()}</span>}
                <span>{brand}</span>
              </a>
              <nav className="kg-landing-nav">
                {links.map((link, i) => (
                  <a key={i} href={link.href || '#'}>{link.label || 'Link'}</a>
                ))}
              </nav>
              {s(props, 'ctaText') ? <a className="kg-btn kg-btn-primary" href={s(props, 'ctaLink') || '#'}>{s(props, 'ctaText')}</a> : null}
            </div>
          </header>
        )
      },
    },
    Hero: {
      render: (props: P) => {
        const bg = s(props, 'backgroundImage')
        const align = ['left', 'center', 'right'].includes(s(props, 'align')) ? s(props, 'align') : 'center'
        return (
          <section
            className={`kg-hero kg-hero-${s(props, 'height') || 'md'} kg-hero-${align} kg-hero-overlay-${s(props, 'overlay') || 'dark'}${bg ? ' has-image' : ''}`}
            style={bg ? { backgroundImage: `url("${bg}")` } : undefined}
          >
            <div className="kg-hero-inner">
              {s(props, 'badge') ? <span className="kg-hero-badge">{s(props, 'badge')}</span> : null}
              {s(props, 'eyebrow') ? <p className="kg-eyebrow">{s(props, 'eyebrow')}</p> : null}
              {s(props, 'title') ? <h1 className="kg-hero-title">{s(props, 'title')}</h1> : null}
              {s(props, 'subtitle') ? <p className="kg-hero-subtitle">{s(props, 'subtitle')}</p> : null}
              {s(props, 'ctaText') || s(props, 'secondaryCtaText') ? (
                <div className="kg-hero-actions">
                  {s(props, 'ctaText') ? <a className="kg-btn kg-btn-primary" href={s(props, 'ctaLink') || '#'}>{s(props, 'ctaText')}</a> : null}
                  {s(props, 'secondaryCtaText') ? <a className="kg-btn kg-btn-outline" href={s(props, 'secondaryCtaLink') || '#'}>{s(props, 'secondaryCtaText')}</a> : null}
                </div>
              ) : null}
            </div>
          </section>
        )
      },
    },
    FeatureShowcase: {
      render: (props: P) => {
        const position = s(props, 'imagePosition') === 'left' ? 'left' : 'right'
        const image = s(props, 'imageUrl')
        const features = arr<{ title?: string; description?: string }>(props, 'features')
        return (
          <section className={`kg-split kg-split-${position}`}>
            <div className="kg-split-content">
              {s(props, 'eyebrow') ? <p className="kg-eyebrow">{s(props, 'eyebrow')}</p> : null}
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'description') ? <p className="kg-lead">{s(props, 'description')}</p> : null}
              {features.length > 0 ? (
                <ul className="kg-split-list">
                  {features.map((item, i) => (
                    <li key={i}>
                      <span className="kg-split-check" aria-hidden="true">✓</span>
                      <div><strong>{item.title}</strong><p>{item.description}</p></div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {s(props, 'ctaText') ? <a className="kg-text-link" href={s(props, 'ctaLink') || '#'}>{s(props, 'ctaText')} →</a> : null}
            </div>
            <div className="kg-split-media">
              {image ? <img src={image} alt={s(props, 'title')} /> : <div className="kg-split-placeholder">Add an image URL</div>}
            </div>
          </section>
        )
      },
    },
    FeatureGrid: {
      render: (props: P) => {
        const cols = [2, 3, 4].includes(n(props, 'columns', 3)) ? n(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {s(props, 'eyebrow') || s(props, 'title') || s(props, 'subtitle') ? (
              <div className="kg-section-head">
                {s(props, 'eyebrow') ? <p className="kg-eyebrow">{s(props, 'eyebrow')}</p> : null}
                {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
                {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {arr<{ title?: string; description?: string }>(props, 'items').map((item, i) => (
                <div className="kg-card" key={i}>
                  <div className="kg-num">{String(item.title || '?').trim().slice(0, 1).toUpperCase()}</div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
              ))}
            </div>
          </section>
        )
      },
    },
    Stats: {
      render: (props: P) => (
        <section className="kg-section kg-band">
          {s(props, 'title') || s(props, 'subtitle') ? (
            <div className="kg-section-head">
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-metrics">
            {arr<{ value?: string; label?: string }>(props, 'items').map((item, i) => (
              <div className="kg-stat" key={i}><strong>{item.value}</strong><span>{item.label}</span></div>
            ))}
          </div>
        </section>
      ),
    },
    LogoCloud: {
      render: (props: P) => {
        const cols = [2, 3, 4].includes(n(props, 'columns', 4)) ? n(props, 'columns', 4) : 4
        return (
          <section className="kg-section">
            {s(props, 'title') || s(props, 'subtitle') ? (
              <div className="kg-section-head kg-align-center">
                {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
                {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-logo-grid kg-grid-${cols}`}>
              {arr<{ name?: string; logoUrl?: string; href?: string }>(props, 'items').map((item, i) => {
                const inner = item.logoUrl ? <img src={item.logoUrl} alt={item.name || ''} /> : <span>{item.name}</span>
                return item.href ? <a key={i} className="kg-logo-card" href={item.href}>{inner}</a> : <div key={i} className="kg-logo-card">{inner}</div>
              })}
            </div>
          </section>
        )
      },
    },
    Testimonials: {
      render: (props: P) => {
        const cols = [2, 3, 4].includes(n(props, 'columns', 3)) ? n(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {s(props, 'title') || s(props, 'subtitle') ? (
              <div className="kg-section-head">
                {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
                {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {arr<{ quote?: string; author?: string; role?: string; avatarUrl?: string }>(props, 'items').map((item, i) => (
                <blockquote key={i} className="kg-testimonial">
                  <p>“{item.quote}”</p>
                  <footer>
                    {item.avatarUrl ? <img src={item.avatarUrl} alt={item.author || ''} /> : null}
                    <div><strong>{item.author}</strong>{item.role ? <span>{item.role}</span> : null}</div>
                  </footer>
                </blockquote>
              ))}
            </div>
          </section>
        )
      },
    },
    PricingTable: {
      render: (props: P) => (
        <section className="kg-section">
          {s(props, 'title') || s(props, 'subtitle') ? (
            <div className="kg-section-head kg-align-center">
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-pricing-grid">
            {arr<{ name?: string; price?: string; period?: string; description?: string; features?: string; ctaText?: string; ctaLink?: string; highlighted?: string }>(props, 'plans').map((plan, i) => {
              const highlighted = truthy(plan as P, 'highlighted')
              return (
                <div key={i} className={`kg-plan${highlighted ? ' is-highlighted' : ''}`}>
                  <h3>{plan.name}</h3>
                  {plan.description ? <p className="kg-plan-desc">{plan.description}</p> : null}
                  <div className="kg-plan-price"><strong>{plan.price}</strong>{plan.period ? <span>{plan.period}</span> : null}</div>
                  <ul>{lines(plan.features || '').map((f, j) => <li key={j}>{f}</li>)}</ul>
                  {plan.ctaText ? <a className={`kg-btn ${highlighted ? 'kg-btn-primary' : 'kg-btn-outline'}`} href={plan.ctaLink || '#'}>{plan.ctaText}</a> : null}
                </div>
              )
            })}
          </div>
        </section>
      ),
    },
    Steps: {
      render: (props: P) => (
        <section className="kg-section">
          {s(props, 'title') || s(props, 'subtitle') ? (
            <div className="kg-section-head">
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <ol className="kg-steps">
            {arr<{ title?: string; description?: string }>(props, 'steps').map((step, i) => (
              <li key={i} className="kg-step">
                <span className="kg-step-num">{String(i + 1).padStart(2, '0')}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </li>
            ))}
          </ol>
        </section>
      ),
    },
    CTA: {
      render: (props: P) => {
        const tone = s(props, 'tone') || 'surface'
        return (
          <section className={`kg-cta-block kg-cta-${tone} kg-align-${s(props, 'align') || 'center'}`}>
            <div className="kg-cta-copy">
              {s(props, 'eyebrow') ? <p className="kg-eyebrow">{s(props, 'eyebrow')}</p> : null}
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'text') ? <p className="kg-lead">{s(props, 'text')}</p> : null}
            </div>
            {s(props, 'buttonText') || s(props, 'secondaryText') ? (
              <div className="kg-cta-actions">
                {s(props, 'buttonText') ? <a className={`kg-btn ${tone === 'surface' ? 'kg-btn-primary' : 'kg-btn-inverse'}`} href={s(props, 'buttonLink') || '#'}>{s(props, 'buttonText')}</a> : null}
                {s(props, 'secondaryText') ? <a className={`kg-btn ${tone === 'surface' ? 'kg-btn-outline' : 'kg-btn-inverse-outline'}`} href={s(props, 'secondaryLink') || '#'}>{s(props, 'secondaryText')}</a> : null}
              </div>
            ) : null}
          </section>
        )
      },
    },
    Heading: {
      render: (props: P) => {
        const level = ['h1', 'h2', 'h3', 'h4'].includes(s(props, 'level')) ? s(props, 'level') : 'h2'
        const title = s(props, 'title')
        return (
          <section className={`kg-heading-block kg-align-${s(props, 'align') || 'left'}`}>
            {s(props, 'eyebrow') ? <p className="kg-eyebrow">{s(props, 'eyebrow')}</p> : null}
            {level === 'h1' ? <h1>{title}</h1> : level === 'h2' ? <h2>{title}</h2> : level === 'h3' ? <h3>{title}</h3> : <h4>{title}</h4>}
            {s(props, 'subtitle') ? <p className="kg-heading-subtitle">{s(props, 'subtitle')}</p> : null}
          </section>
        )
      },
    },
    RichText: {
      render: (props: P) => (
        <div className={`kg-prose kg-align-${s(props, 'align') || 'left'}`} dangerouslySetInnerHTML={{ __html: s(props, 'html') }} />
      ),
    },
    Quote: {
      render: (props: P) => (
        <blockquote className={`kg-quote-block kg-quote-${s(props, 'style') || 'simple'}`}>
          <p>“{s(props, 'quote')}”</p>
          {s(props, 'author') || s(props, 'role') ? (
            <footer>
              {s(props, 'avatarUrl') ? <img src={s(props, 'avatarUrl')} alt={s(props, 'author')} /> : null}
              <div><strong>{s(props, 'author')}</strong>{s(props, 'role') ? <span>{s(props, 'role')}</span> : null}</div>
            </footer>
          ) : null}
        </blockquote>
      ),
    },
    FAQ: {
      render: (props: P) => (
        <section className="kg-section">
          {s(props, 'title') || s(props, 'subtitle') ? (
            <div className="kg-section-head">
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-faq-list">
            {arr<{ question?: string; answer?: string }>(props, 'items').map((item, i) => (
              <details key={i} className="kg-faq-item">
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ),
    },
    Team: {
      render: (props: P) => {
        const cols = [2, 3, 4].includes(n(props, 'columns', 3)) ? n(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {s(props, 'title') || s(props, 'subtitle') ? (
              <div className="kg-section-head">
                {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
                {s(props, 'subtitle') ? <p className="kg-lead">{s(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {arr<{ name?: string; role?: string; imageUrl?: string; bio?: string }>(props, 'members').map((member, i) => (
                <div key={i} className="kg-team-card">
                  {member.imageUrl ? <img src={member.imageUrl} alt={member.name || ''} /> : <div className="kg-team-avatar">{(member.name || '?').slice(0, 1).toUpperCase()}</div>}
                  <h3>{member.name}</h3>
                  {member.role ? <p className="kg-team-role">{member.role}</p> : null}
                  {member.bio ? <p>{member.bio}</p> : null}
                </div>
              ))}
            </div>
          </section>
        )
      },
    },
    Timeline: {
      render: (props: P) => (
        <section className="kg-section">
          {s(props, 'title') ? <div className="kg-section-head"><h2>{s(props, 'title')}</h2></div> : null}
          <ol className="kg-timeline">
            {arr<{ date?: string; title?: string; description?: string }>(props, 'items').map((item, i) => (
              <li key={i} className="kg-timeline-item">
                <span className="kg-timeline-date">{item.date}</span>
                <div><h3>{item.title}</h3><p>{item.description}</p></div>
              </li>
            ))}
          </ol>
        </section>
      ),
    },
    Callout: {
      render: (props: P) => (
        <aside className={`kg-callout kg-callout-${s(props, 'tone') || 'info'}`}>
          <div>
            {s(props, 'title') ? <strong>{s(props, 'title')}</strong> : null}
            {s(props, 'text') ? <p>{s(props, 'text')}</p> : null}
          </div>
          {s(props, 'linkText') ? <a className="kg-text-link" href={s(props, 'linkHref') || '#'}>{s(props, 'linkText')} →</a> : null}
        </aside>
      ),
    },
    ContactInfo: {
      render: (props: P) => (
        <section className="kg-section">
          <div className="kg-contact-grid">
            <div>
              {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
              {s(props, 'description') ? <p className="kg-lead">{s(props, 'description')}</p> : null}
              <dl className="kg-contact-list">
                {s(props, 'email') ? <div><dt>Email</dt><dd><a href={`mailto:${s(props, 'email')}`}>{s(props, 'email')}</a></dd></div> : null}
                {s(props, 'phone') ? <div><dt>Phone</dt><dd><a href={`tel:${s(props, 'phone')}`}>{s(props, 'phone')}</a></dd></div> : null}
                {s(props, 'address') ? <div><dt>Address</dt><dd>{s(props, 'address').split('\n').map((line, i) => <span key={i}>{line}<br /></span>)}</dd></div> : null}
                {s(props, 'hours') ? <div><dt>Hours</dt><dd>{s(props, 'hours')}</dd></div> : null}
              </dl>
            </div>
            <div className="kg-contact-card">
              {s(props, 'mapUrl') ? (
                <iframe title="Map" src={s(props, 'mapUrl')} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
              ) : (
                <div className="kg-contact-placeholder">Add a map embed URL</div>
              )}
            </div>
          </div>
        </section>
      ),
    },
    Image: {
      render: (props: P) => (
        <figure className={`kg-image-block kg-align-${s(props, 'align') || 'center'} kg-image-${s(props, 'width') || 'full'}`}>
          {s(props, 'src') ? (
            <img src={s(props, 'src')} alt={s(props, 'alt')} style={s(props, 'rounded') === 'false' ? { borderRadius: 0 } : undefined} />
          ) : (
            <div className="kg-image-placeholder">Add an image URL</div>
          )}
          {s(props, 'caption') ? <figcaption>{s(props, 'caption')}</figcaption> : null}
        </figure>
      ),
    },
    Gallery: {
      render: (props: P) => {
        const cols = [2, 3, 4].includes(n(props, 'columns', 3)) ? n(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {s(props, 'title') ? <div className="kg-section-head"><h2>{s(props, 'title')}</h2></div> : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {arr<{ src?: string; alt?: string; caption?: string }>(props, 'images').map((img, i) => (
                <figure key={i} className="kg-image">
                  {img.src ? <img src={img.src} alt={img.alt || ''} /> : null}
                  {img.caption ? <figcaption>{img.caption}</figcaption> : null}
                </figure>
              ))}
            </div>
          </section>
        )
      },
    },
    Video: {
      render: (props: P) => {
        const url = s(props, 'url')
        const embed = embedUrl(url)
        return (
          <figure className="kg-video-block">
            {s(props, 'title') ? <h2>{s(props, 'title')}</h2> : null}
            <div className={`kg-video-frame kg-aspect-${s(props, 'aspect') || '16-9'}`}>
              {embed ? (
                <iframe src={embed} title={s(props, 'title') || 'Video'} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
              ) : url ? (
                <video src={url} controls playsInline />
              ) : (
                <div className="kg-video-placeholder">Add a video URL</div>
              )}
            </div>
            {s(props, 'caption') ? <figcaption>{s(props, 'caption')}</figcaption> : null}
          </figure>
        )
      },
    },
  },
  root: {
    render: ({ children }: { children?: ReactNode }) => <div className="kg-content-stack">{children}</div>,
  },
}
