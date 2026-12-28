import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { Code2, LayoutTemplate, Plus } from 'lucide-react'
import { Puck, type Config, type Data } from '@puckeditor/core'
import '@puckeditor/core/puck.css'
import './website-blocks.css'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/lib'
import { parseJsonMap } from './content-api'
import { themeCssVars } from './theme'

type BlockProps = Record<string, unknown>
type SlotFn = ComponentType | undefined

function str(props: BlockProps, key: string): string {
  const v = props[key]
  return v == null ? '' : String(v)
}
function num(props: BlockProps, key: string, fallback: number): number {
  const n = Number(props[key])
  return Number.isFinite(n) && n > 0 ? n : fallback
}
function list<T>(props: BlockProps, key: string): T[] {
  const v = props[key]
  return Array.isArray(v) ? (v as T[]) : []
}
function boolish(props: BlockProps, key: string): boolean {
  const v = props[key]
  return v === true || v === 'true' || v === '1' || v === 'yes'
}
function RenderSlot({ slot }: { slot: unknown }) {
  if (typeof slot === 'function') {
    const Slot = slot as ComponentType
    return <Slot />
  }
  return null
}
function lines(value: string): string[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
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

const toneOptions = [
  { label: 'Default', value: 'default' },
  { label: 'Surface', value: 'surface' },
  { label: 'Primary', value: 'primary' },
  { label: 'Dark', value: 'dark' },
  { label: 'Muted', value: 'muted' },
]
const alignOptions = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
]
const padOptions = [
  { label: 'None', value: 'none' },
  { label: 'Small', value: 'sm' },
  { label: 'Medium', value: 'md' },
  { label: 'Large', value: 'lg' },
  { label: 'Extra large', value: 'xl' },
]
const widthOptions = [
  { label: 'Narrow', value: 'narrow' },
  { label: 'Default', value: 'default' },
  { label: 'Wide', value: 'wide' },
  { label: 'Full width', value: 'full' },
]
const gapOptions = [
  { label: 'Small', value: 'sm' },
  { label: 'Medium', value: 'md' },
  { label: 'Large', value: 'lg' },
]
const columnOptions = [
  { label: '2 columns', value: '2' },
  { label: '3 columns', value: '3' },
  { label: '4 columns', value: '4' },
]

export const puckConfig: Config = {
  categories: {
    layout: {
      title: 'Layout',
      components: ['Section', 'Columns', 'ThreeColumns', 'Spacer', 'Divider'],
    },
    landing: {
      title: 'Landing & marketing',
      components: [
        'LandingHeader',
        'Hero',
        'FeatureShowcase',
        'FeatureGrid',
        'Stats',
        'LogoCloud',
        'Testimonials',
        'PricingTable',
        'Steps',
        'CTA',
      ],
    },
    content: {
      title: 'Content',
      components: ['Heading', 'RichText', 'Quote', 'FAQ', 'Team', 'Timeline', 'Callout', 'ContactInfo'],
    },
    media: {
      title: 'Media',
      components: ['Image', 'Gallery', 'Video'],
    },
  },
  components: {
    // ---------------------------------------------------------------- Layout
    Section: {
      label: 'Section',
      fields: {
        content: { type: 'slot', label: 'Content' },
        background: { type: 'select', label: 'Background', options: toneOptions },
        backgroundImage: { type: 'text', label: 'Background image URL' },
        padding: { type: 'select', label: 'Padding', options: padOptions },
        width: { type: 'select', label: 'Content width', options: widthOptions },
        rounded: {
          type: 'select',
          label: 'Rounded corners',
          options: [
            { label: 'No', value: 'false' },
            { label: 'Yes', value: 'true' },
          ],
        },
      },
      defaultProps: {
        background: 'default',
        backgroundImage: '',
        padding: 'md',
        width: 'default',
        rounded: 'false',
        content: [],
      },
      render: (props) => {
        const bg = str(props, 'background') || 'default'
        const image = str(props, 'backgroundImage')
        return (
          <section
            className={`kg-layout-section kg-tone-${bg} kg-pad-${str(props, 'padding') || 'md'} kg-width-${str(props, 'width') || 'default'}${boolish(props, 'rounded') ? ' kg-rounded' : ''}`}
            style={image ? { backgroundImage: `url("${image}")` } : undefined}
          >
            <div className="kg-section-inner">
              <RenderSlot slot={props.content} />
            </div>
          </section>
        )
      },
    },
    Columns: {
      label: '2 columns',
      fields: {
        ratio: {
          type: 'select',
          label: 'Column ratio',
          options: [
            { label: '50 / 50', value: '50-50' },
            { label: '60 / 40', value: '60-40' },
            { label: '40 / 60', value: '40-60' },
          ],
        },
        gap: { type: 'select', label: 'Gap', options: gapOptions },
        align: {
          type: 'select',
          label: 'Vertical alignment',
          options: [
            { label: 'Top', value: 'start' },
            { label: 'Center', value: 'center' },
            { label: 'Bottom', value: 'end' },
            { label: 'Stretch', value: 'stretch' },
          ],
        },
        left: { type: 'slot', label: 'Left column' },
        right: { type: 'slot', label: 'Right column' },
      },
      defaultProps: { ratio: '50-50', gap: 'md', align: 'start', left: [], right: [] },
      render: (props) => (
        <div className={`kg-columns kg-cols-2 kg-ratio-${str(props, 'ratio') || '50-50'} kg-gap-${str(props, 'gap') || 'md'} kg-align-${str(props, 'align') || 'start'}`}>
          <div className="kg-col">
            <RenderSlot slot={props.left} />
          </div>
          <div className="kg-col">
            <RenderSlot slot={props.right} />
          </div>
        </div>
      ),
    },
    ThreeColumns: {
      label: '3 columns',
      fields: {
        gap: { type: 'select', label: 'Gap', options: gapOptions },
        align: {
          type: 'select',
          label: 'Vertical alignment',
          options: [
            { label: 'Top', value: 'start' },
            { label: 'Center', value: 'center' },
            { label: 'Bottom', value: 'end' },
            { label: 'Stretch', value: 'stretch' },
          ],
        },
        one: { type: 'slot', label: 'Column 1' },
        two: { type: 'slot', label: 'Column 2' },
        three: { type: 'slot', label: 'Column 3' },
      },
      defaultProps: { gap: 'md', align: 'start', one: [], two: [], three: [] },
      render: (props) => (
        <div className={`kg-columns kg-cols-3 kg-gap-${str(props, 'gap') || 'md'} kg-align-${str(props, 'align') || 'start'}`}>
          <div className="kg-col">
            <RenderSlot slot={props.one} />
          </div>
          <div className="kg-col">
            <RenderSlot slot={props.two} />
          </div>
          <div className="kg-col">
            <RenderSlot slot={props.three} />
          </div>
        </div>
      ),
    },
    Spacer: {
      label: 'Spacer',
      fields: {
        size: {
          type: 'select',
          label: 'Height',
          options: [
            { label: 'Extra small', value: 'xs' },
            { label: 'Small', value: 'sm' },
            { label: 'Medium', value: 'md' },
            { label: 'Large', value: 'lg' },
            { label: 'Extra large', value: 'xl' },
            { label: 'Custom', value: 'custom' },
          ],
        },
        height: { type: 'number', label: 'Custom height (px)', min: 0, max: 400 },
      },
      defaultProps: { size: 'md', height: 48 },
      render: (props) => {
        const size = str(props, 'size') || 'md'
        const style = size === 'custom' ? { height: `${num(props, 'height', 48)}px` } : undefined
        return <div className={`kg-spacer kg-spacer-${size}`} style={style} aria-hidden="true" />
      },
    },
    Divider: {
      label: 'Divider',
      fields: {
        style: {
          type: 'select',
          label: 'Style',
          options: [
            { label: 'Solid', value: 'solid' },
            { label: 'Dashed', value: 'dashed' },
            { label: 'Dotted', value: 'dotted' },
          ],
        },
        spacing: {
          type: 'select',
          label: 'Spacing',
          options: [
            { label: 'Small', value: 'sm' },
            { label: 'Medium', value: 'md' },
            { label: 'Large', value: 'lg' },
          ],
        },
        tone: {
          type: 'select',
          label: 'Tone',
          options: [
            { label: 'Subtle', value: 'subtle' },
            { label: 'Default', value: 'default' },
            { label: 'Strong', value: 'strong' },
            { label: 'Primary', value: 'primary' },
          ],
        },
        width: {
          type: 'select',
          label: 'Width',
          options: [
            { label: 'Full', value: 'full' },
            { label: 'Contained', value: 'contained' },
            { label: 'Short', value: 'short' },
          ],
        },
      },
      defaultProps: { style: 'solid', spacing: 'md', tone: 'default', width: 'contained' },
      render: (props) => (
        <div className={`kg-divider-wrap kg-divider-space-${str(props, 'spacing') || 'md'} kg-divider-width-${str(props, 'width') || 'contained'}`}>
          <hr className={`kg-divider kg-divider-${str(props, 'style') || 'solid'} kg-divider-${str(props, 'tone') || 'default'}`} />
        </div>
      ),
    },

    // --------------------------------------------------------------- Landing
    LandingHeader: {
      label: 'Landing header',
      fields: {
        brandName: { type: 'text', label: 'Brand name' },
        logoUrl: { type: 'text', label: 'Logo URL' },
        links: {
          type: 'array',
          label: 'Navigation links',
          getItemSummary: (item: { label?: string }) => item?.label || 'Link',
          defaultItemProps: { label: 'Link', href: '#' },
          arrayFields: {
            label: { type: 'text', label: 'Label' },
            href: { type: 'text', label: 'Link URL' },
          },
        },
        ctaText: { type: 'text', label: 'CTA text' },
        ctaLink: { type: 'text', label: 'CTA link' },
        tone: {
          type: 'select',
          label: 'Tone',
          options: [
            { label: 'Transparent', value: 'transparent' },
            { label: 'Surface', value: 'surface' },
            { label: 'Dark', value: 'dark' },
          ],
        },
        sticky: {
          type: 'select',
          label: 'Sticky header',
          options: [
            { label: 'Yes', value: 'true' },
            { label: 'No', value: 'false' },
          ],
        },
      },
      defaultProps: {
        brandName: 'Brand',
        logoUrl: '',
        links: [
          { label: 'Features', href: '#features' },
          { label: 'Pricing', href: '#pricing' },
          { label: 'About', href: '#about' },
        ],
        ctaText: 'Get started',
        ctaLink: '#',
        tone: 'transparent',
        sticky: 'false',
      },
      render: (props) => {
        const brand = str(props, 'brandName') || 'Brand'
        const logo = str(props, 'logoUrl')
        const links = list<{ label?: string; href?: string }>(props, 'links')
        return (
          <header className={`kg-landing-header kg-header-${str(props, 'tone') || 'transparent'}${boolish(props, 'sticky') ? ' is-sticky' : ''}`}>
            <div className="kg-landing-header-inner">
              <a className="kg-landing-brand" href={links[0]?.href || '#'}>
                {logo ? <img src={logo} alt={brand} className="kg-landing-logo" /> : <span className="kg-landing-mark">{brand.slice(0, 1).toUpperCase()}</span>}
                <span>{brand}</span>
              </a>
              <nav className="kg-landing-nav">
                {links.map((link, index) => (
                  <a key={index} href={link.href || '#'}>
                    {link.label || 'Link'}
                  </a>
                ))}
              </nav>
              {str(props, 'ctaText') ? (
                <a className="kg-btn kg-btn-primary" href={str(props, 'ctaLink') || '#'}>
                  {str(props, 'ctaText')}
                </a>
              ) : null}
            </div>
          </header>
        )
      },
    },
    Hero: {
      label: 'Hero',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        badge: { type: 'text', label: 'Badge' },
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        align: { type: 'select', label: 'Alignment', options: alignOptions },
        height: {
          type: 'select',
          label: 'Height',
          options: [
            { label: 'Small', value: 'sm' },
            { label: 'Medium', value: 'md' },
            { label: 'Large', value: 'lg' },
          ],
        },
        backgroundImage: { type: 'text', label: 'Background image URL' },
        overlay: {
          type: 'select',
          label: 'Image overlay',
          options: [
            { label: 'Dark', value: 'dark' },
            { label: 'Light', value: 'light' },
            { label: 'None', value: 'none' },
          ],
        },
        ctaText: { type: 'text', label: 'Primary button text' },
        ctaLink: { type: 'text', label: 'Primary button link' },
        secondaryCtaText: { type: 'text', label: 'Secondary button text' },
        secondaryCtaLink: { type: 'text', label: 'Secondary button link' },
      },
      defaultProps: {
        eyebrow: '',
        badge: '',
        title: 'Hero title',
        subtitle: 'A short supporting line',
        align: 'center',
        height: 'md',
        backgroundImage: '',
        overlay: 'dark',
        ctaText: '',
        ctaLink: '',
        secondaryCtaText: '',
        secondaryCtaLink: '',
      },
      render: (props) => {
        const bg = str(props, 'backgroundImage')
        const align = ['left', 'center', 'right'].includes(str(props, 'align')) ? str(props, 'align') : 'center'
        const overlay = str(props, 'overlay') || 'dark'
        return (
          <section
            className={`kg-hero kg-hero-${str(props, 'height') || 'md'} kg-hero-${align} kg-hero-overlay-${overlay}${bg ? ' has-image' : ''}`}
            style={bg ? { backgroundImage: `url("${bg}")` } : undefined}
          >
            <div className="kg-hero-inner">
              {str(props, 'badge') ? <span className="kg-hero-badge">{str(props, 'badge')}</span> : null}
              {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
              {str(props, 'title') ? <h1 className="kg-hero-title">{str(props, 'title')}</h1> : null}
              {str(props, 'subtitle') ? <p className="kg-hero-subtitle">{str(props, 'subtitle')}</p> : null}
              {(str(props, 'ctaText') || str(props, 'secondaryCtaText')) && (
                <div className="kg-hero-actions">
                  {str(props, 'ctaText') ? (
                    <a className="kg-btn kg-btn-primary" href={str(props, 'ctaLink') || '#'}>
                      {str(props, 'ctaText')}
                    </a>
                  ) : null}
                  {str(props, 'secondaryCtaText') ? (
                    <a className="kg-btn kg-btn-outline" href={str(props, 'secondaryCtaLink') || '#'}>
                      {str(props, 'secondaryCtaText')}
                    </a>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        )
      },
    },
    FeatureShowcase: {
      label: 'Feature showcase',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        title: { type: 'text', label: 'Title' },
        description: { type: 'textarea', label: 'Description' },
        imageUrl: { type: 'text', label: 'Image URL' },
        imagePosition: {
          type: 'select',
          label: 'Image position',
          options: [
            { label: 'Left', value: 'left' },
            { label: 'Right', value: 'right' },
          ],
        },
        features: {
          type: 'array',
          label: 'Feature list',
          getItemSummary: (item: { title?: string }) => item?.title || 'Feature',
          defaultItemProps: { title: 'Feature', description: 'Describe this capability.' },
          arrayFields: {
            title: { type: 'text', label: 'Title' },
            description: { type: 'textarea', label: 'Description' },
          },
        },
        ctaText: { type: 'text', label: 'CTA text' },
        ctaLink: { type: 'text', label: 'CTA link' },
      },
      defaultProps: {
        eyebrow: 'Feature',
        title: 'Showcase your product',
        description: 'Explain the value of this feature with a short paragraph and a visual.',
        imageUrl: '',
        imagePosition: 'right',
        features: [
          { title: 'Highlight one', description: 'Short detail about this capability.' },
          { title: 'Highlight two', description: 'Short detail about this capability.' },
          { title: 'Highlight three', description: 'Short detail about this capability.' },
        ],
        ctaText: '',
        ctaLink: '',
      },
      render: (props) => {
        const position = str(props, 'imagePosition') === 'left' ? 'left' : 'right'
        const image = str(props, 'imageUrl')
        const features = list<{ title?: string; description?: string }>(props, 'features')
        return (
          <section className={`kg-split kg-split-${position}`}>
            <div className="kg-split-content">
              {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'description') ? <p className="kg-lead">{str(props, 'description')}</p> : null}
              {features.length > 0 ? (
                <ul className="kg-split-list">
                  {features.map((item, index) => (
                    <li key={index}>
                      <span className="kg-split-check" aria-hidden="true">✓</span>
                      <div>
                        <strong>{item.title}</strong>
                        <p>{item.description}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {str(props, 'ctaText') ? (
                <a className="kg-text-link" href={str(props, 'ctaLink') || '#'}>
                  {str(props, 'ctaText')} →
                </a>
              ) : null}
            </div>
            <div className="kg-split-media">
              {image ? (
                <img src={image} alt={str(props, 'title')} />
              ) : (
                <div className="kg-split-placeholder">Add an image URL</div>
              )}
            </div>
          </section>
        )
      },
    },
    FeatureGrid: {
      label: 'Feature grid',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        columns: { type: 'select', label: 'Columns', options: columnOptions },
        items: {
          type: 'array',
          label: 'Features',
          getItemSummary: (item: { title?: string }) => item?.title || 'Feature',
          defaultItemProps: { title: 'Feature title', description: 'Describe the feature.' },
          arrayFields: {
            title: { type: 'text', label: 'Title' },
            description: { type: 'textarea', label: 'Description' },
          },
        },
      },
      defaultProps: {
        eyebrow: '',
        title: 'Features',
        subtitle: '',
        columns: '3',
        items: [
          { title: 'Feature one', description: 'A short description of this capability.' },
          { title: 'Feature two', description: 'A short description of this capability.' },
          { title: 'Feature three', description: 'A short description of this capability.' },
        ],
      },
      render: (props) => {
        const cols = [2, 3, 4].includes(num(props, 'columns', 3)) ? num(props, 'columns', 3) : 3
        const items = list<{ title?: string; description?: string }>(props, 'items')
        return (
          <section className="kg-section">
            {str(props, 'eyebrow') || str(props, 'title') || str(props, 'subtitle') ? (
              <div className="kg-section-head">
                {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
                {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
                {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {items.map((item, index) => (
                <div className="kg-card" key={index}>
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
      label: 'Stats',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        items: {
          type: 'array',
          label: 'Statistics',
          getItemSummary: (item: { value?: string; label?: string }) => `${item?.value || ''} ${item?.label || ''}`.trim() || 'Stat',
          defaultItemProps: { value: '100+', label: 'Something' },
          arrayFields: {
            value: { type: 'text', label: 'Value' },
            label: { type: 'text', label: 'Label' },
          },
        },
      },
      defaultProps: {
        title: '',
        subtitle: '',
        items: [
          { value: '3+1', label: 'architecture layers' },
          { value: 'GraphQL', label: 'single client API' },
          { value: 'Go + React', label: 'host & shell' },
        ],
      },
      render: (props) => (
        <section className="kg-section kg-band">
          {str(props, 'title') || str(props, 'subtitle') ? (
            <div className="kg-section-head">
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-metrics">
            {list<{ value?: string; label?: string }>(props, 'items').map((item, i) => (
              <div key={i} className="kg-stat">
                <strong>{item.value}</strong>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </section>
      ),
    },
    LogoCloud: {
      label: 'Logo cloud',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        columns: { type: 'select', label: 'Columns', options: columnOptions },
        items: {
          type: 'array',
          label: 'Logos',
          getItemSummary: (item: { name?: string }) => item?.name || 'Logo',
          defaultItemProps: { name: 'Company', logoUrl: '', href: '' },
          arrayFields: {
            name: { type: 'text', label: 'Name' },
            logoUrl: { type: 'text', label: 'Logo image URL' },
            href: { type: 'text', label: 'Link' },
          },
        },
      },
      defaultProps: {
        title: 'Trusted by teams',
        subtitle: '',
        columns: '4',
        items: [
          { name: 'Acme', logoUrl: '', href: '' },
          { name: 'Globex', logoUrl: '', href: '' },
          { name: 'Initech', logoUrl: '', href: '' },
          { name: 'Umbrella', logoUrl: '', href: '' },
        ],
      },
      render: (props) => {
        const cols = [2, 3, 4].includes(num(props, 'columns', 4)) ? num(props, 'columns', 4) : 4
        return (
          <section className="kg-section">
            {str(props, 'title') || str(props, 'subtitle') ? (
              <div className="kg-section-head kg-align-center">
                {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
                {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-logo-grid kg-grid-${cols}`}>
              {list<{ name?: string; logoUrl?: string; href?: string }>(props, 'items').map((item, i) => {
                const content = item.logoUrl ? <img src={item.logoUrl} alt={item.name || ''} /> : <span>{item.name}</span>
                return item.href ? (
                  <a key={i} className="kg-logo-card" href={item.href}>
                    {content}
                  </a>
                ) : (
                  <div key={i} className="kg-logo-card">
                    {content}
                  </div>
                )
              })}
            </div>
          </section>
        )
      },
    },
    Testimonials: {
      label: 'Testimonials',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        columns: { type: 'select', label: 'Columns', options: columnOptions },
        items: {
          type: 'array',
          label: 'Testimonials',
          getItemSummary: (item: { author?: string }) => item?.author || 'Testimonial',
          defaultItemProps: { quote: 'Great product!', author: 'Jane Doe', role: 'Customer', avatarUrl: '' },
          arrayFields: {
            quote: { type: 'textarea', label: 'Quote' },
            author: { type: 'text', label: 'Author' },
            role: { type: 'text', label: 'Role' },
            avatarUrl: { type: 'text', label: 'Avatar URL' },
          },
        },
      },
      defaultProps: {
        title: 'What customers say',
        subtitle: '',
        columns: '3',
        items: [
          { quote: 'This changed how our team works.', author: 'Jane Doe', role: 'COO, Acme', avatarUrl: '' },
          { quote: 'Fast to launch and easy to customize.', author: 'Ali Rezaei', role: 'CTO, Globex', avatarUrl: '' },
          { quote: 'Our operations finally live in one place.', author: 'Sara Lee', role: 'Ops Lead, Initech', avatarUrl: '' },
        ],
      },
      render: (props) => {
        const cols = [2, 3, 4].includes(num(props, 'columns', 3)) ? num(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {str(props, 'title') || str(props, 'subtitle') ? (
              <div className="kg-section-head">
                {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
                {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {list<{ quote?: string; author?: string; role?: string; avatarUrl?: string }>(props, 'items').map((item, i) => (
                <blockquote key={i} className="kg-testimonial">
                  <p>“{item.quote}”</p>
                  <footer>
                    {item.avatarUrl ? <img src={item.avatarUrl} alt={item.author || ''} /> : null}
                    <div>
                      <strong>{item.author}</strong>
                      {item.role ? <span>{item.role}</span> : null}
                    </div>
                  </footer>
                </blockquote>
              ))}
            </div>
          </section>
        )
      },
    },
    PricingTable: {
      label: 'Pricing table',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        plans: {
          type: 'array',
          label: 'Plans',
          getItemSummary: (item: { name?: string }) => item?.name || 'Plan',
          defaultItemProps: { name: 'Starter', price: '$19', period: '/month', description: 'For small teams', features: 'Feature one\nFeature two', ctaText: 'Choose plan', ctaLink: '#', highlighted: 'false' },
          arrayFields: {
            name: { type: 'text', label: 'Name' },
            price: { type: 'text', label: 'Price' },
            period: { type: 'text', label: 'Period' },
            description: { type: 'textarea', label: 'Description' },
            features: { type: 'textarea', label: 'Features (one per line)' },
            ctaText: { type: 'text', label: 'Button text' },
            ctaLink: { type: 'text', label: 'Button link' },
            highlighted: { type: 'select', label: 'Highlighted', options: [{ label: 'Yes', value: 'true' }, { label: 'No', value: 'false' }] },
          },
        },
      },
      defaultProps: {
        title: 'Simple pricing',
        subtitle: 'Choose the plan that fits your team.',
        plans: [
          { name: 'Starter', price: '$19', period: '/month', description: 'For small teams', features: 'Up to 5 users\nCore apps\nEmail support', ctaText: 'Get started', ctaLink: '#', highlighted: 'false' },
          { name: 'Growth', price: '$49', period: '/month', description: 'For growing operations', features: 'Up to 25 users\nAll apps\nPriority support\nWorkflow automation', ctaText: 'Get started', ctaLink: '#', highlighted: 'true' },
          { name: 'Enterprise', price: 'Custom', period: '', description: 'For large organizations', features: 'Unlimited users\nSSO & audit\nDedicated support\nCustom plugins', ctaText: 'Contact us', ctaLink: '#', highlighted: 'false' },
        ],
      },
      render: (props) => (
        <section className="kg-section">
          {str(props, 'title') || str(props, 'subtitle') ? (
            <div className="kg-section-head kg-align-center">
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-pricing-grid">
            {list<{ name?: string; price?: string; period?: string; description?: string; features?: string; ctaText?: string; ctaLink?: string; highlighted?: string }>(props, 'plans').map((plan, i) => (
              <div key={i} className={`kg-plan${boolish(plan as BlockProps, 'highlighted') ? ' is-highlighted' : ''}`}>
                <h3>{plan.name}</h3>
                {plan.description ? <p className="kg-plan-desc">{plan.description}</p> : null}
                <div className="kg-plan-price">
                  <strong>{plan.price}</strong>
                  {plan.period ? <span>{plan.period}</span> : null}
                </div>
                <ul>
                  {lines(plan.features || '').map((feature, j) => (
                    <li key={j}>{feature}</li>
                  ))}
                </ul>
                {plan.ctaText ? (
                  <a className={`kg-btn ${boolish(plan as BlockProps, 'highlighted') ? 'kg-btn-primary' : 'kg-btn-outline'}`} href={plan.ctaLink || '#'}>
                    {plan.ctaText}
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ),
    },
    Steps: {
      label: 'Steps',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        steps: {
          type: 'array',
          label: 'Steps',
          getItemSummary: (item: { title?: string }) => item?.title || 'Step',
          defaultItemProps: { title: 'Step title', description: 'What happens in this step.' },
          arrayFields: {
            title: { type: 'text', label: 'Title' },
            description: { type: 'textarea', label: 'Description' },
          },
        },
      },
      defaultProps: {
        title: 'How it works',
        subtitle: '',
        steps: [
          { title: 'Connect', description: 'Describe the first step in your workflow.' },
          { title: 'Configure', description: 'Describe the second step in your workflow.' },
          { title: 'Launch', description: 'Describe the final step in your workflow.' },
        ],
      },
      render: (props) => (
        <section className="kg-section">
          {str(props, 'title') || str(props, 'subtitle') ? (
            <div className="kg-section-head">
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <ol className="kg-steps">
            {list<{ title?: string; description?: string }>(props, 'steps').map((step, i) => (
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
      label: 'Call to action',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        title: { type: 'text', label: 'Title' },
        text: { type: 'textarea', label: 'Text' },
        buttonText: { type: 'text', label: 'Primary button text' },
        buttonLink: { type: 'text', label: 'Primary button link' },
        secondaryText: { type: 'text', label: 'Secondary button text' },
        secondaryLink: { type: 'text', label: 'Secondary button link' },
        tone: {
          type: 'select',
          label: 'Tone',
          options: [
            { label: 'Surface', value: 'surface' },
            { label: 'Primary', value: 'primary' },
            { label: 'Dark', value: 'dark' },
          ],
        },
        align: { type: 'select', label: 'Alignment', options: alignOptions },
      },
      defaultProps: {
        eyebrow: '',
        title: 'Ready to get started?',
        text: 'Add a short call to action.',
        buttonText: 'Get started',
        buttonLink: '#',
        secondaryText: '',
        secondaryLink: '',
        tone: 'surface',
        align: 'center',
      },
      render: (props) => {
        const tone = str(props, 'tone') || 'surface'
        return (
          <section className={`kg-cta-block kg-cta-${tone} kg-align-${str(props, 'align') || 'center'}`}>
            <div className="kg-cta-copy">
              {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'text') ? <p className="kg-lead">{str(props, 'text')}</p> : null}
            </div>
            {(str(props, 'buttonText') || str(props, 'secondaryText')) && (
              <div className="kg-cta-actions">
                {str(props, 'buttonText') ? (
                  <a className={`kg-btn ${tone === 'surface' ? 'kg-btn-primary' : 'kg-btn-inverse'}`} href={str(props, 'buttonLink') || '#'}>
                    {str(props, 'buttonText')}
                  </a>
                ) : null}
                {str(props, 'secondaryText') ? (
                  <a className={`kg-btn ${tone === 'surface' ? 'kg-btn-outline' : 'kg-btn-inverse-outline'}`} href={str(props, 'secondaryLink') || '#'}>
                    {str(props, 'secondaryText')}
                  </a>
                ) : null}
              </div>
            )}
          </section>
        )
      },
    },

    // --------------------------------------------------------------- Content
    Heading: {
      label: 'Heading',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        level: {
          type: 'select',
          label: 'Level',
          options: ['h1', 'h2', 'h3', 'h4'].map((v) => ({ label: v.toUpperCase(), value: v })),
        },
        align: { type: 'select', label: 'Alignment', options: alignOptions },
      },
      defaultProps: { eyebrow: '', title: 'Section heading', subtitle: '', level: 'h2', align: 'left' },
      render: (props) => {
        const level = ['h1', 'h2', 'h3', 'h4'].includes(str(props, 'level')) ? str(props, 'level') : 'h2'
        const Tag = level as 'h1' | 'h2' | 'h3' | 'h4'
        return (
          <section className={`kg-heading-block kg-align-${str(props, 'align') || 'left'}`}>
            {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
            <Tag>{str(props, 'title')}</Tag>
            {str(props, 'subtitle') ? <p className="kg-heading-subtitle">{str(props, 'subtitle')}</p> : null}
          </section>
        )
      },
    },
    RichText: {
      label: 'Rich text',
      fields: {
        html: { type: 'textarea', label: 'HTML content' },
        align: { type: 'select', label: 'Alignment', options: alignOptions },
      },
      defaultProps: { html: '<p>Write your content here. You can use HTML tags.</p>', align: 'left' },
      render: (props) => (
        <div
          className={`kg-prose kg-align-${str(props, 'align') || 'left'}`}
          dangerouslySetInnerHTML={{ __html: str(props, 'html') }}
        />
      ),
    },
    Quote: {
      label: 'Quote',
      fields: {
        quote: { type: 'textarea', label: 'Quote' },
        author: { type: 'text', label: 'Author' },
        role: { type: 'text', label: 'Role' },
        avatarUrl: { type: 'text', label: 'Avatar URL' },
        style: {
          type: 'select',
          label: 'Style',
          options: [
            { label: 'Simple', value: 'simple' },
            { label: 'Card', value: 'card' },
          ],
        },
      },
      defaultProps: { quote: 'A memorable quote from a customer or leader.', author: 'Name', role: 'Role', avatarUrl: '', style: 'simple' },
      render: (props) => (
        <blockquote className={`kg-quote-block kg-quote-${str(props, 'style') || 'simple'}`}>
          <p>“{str(props, 'quote')}”</p>
          {str(props, 'author') || str(props, 'role') ? (
            <footer>
              {str(props, 'avatarUrl') ? <img src={str(props, 'avatarUrl')} alt={str(props, 'author')} /> : null}
              <div>
                <strong>{str(props, 'author')}</strong>
                {str(props, 'role') ? <span>{str(props, 'role')}</span> : null}
              </div>
            </footer>
          ) : null}
        </blockquote>
      ),
    },
    FAQ: {
      label: 'FAQ',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        items: {
          type: 'array',
          label: 'Questions',
          getItemSummary: (item: { question?: string }) => item?.question || 'Question',
          defaultItemProps: { question: 'Question?', answer: 'Answer.' },
          arrayFields: {
            question: { type: 'text', label: 'Question' },
            answer: { type: 'textarea', label: 'Answer' },
          },
        },
      },
      defaultProps: {
        title: 'Frequently asked questions',
        subtitle: '',
        items: [
          { question: 'How does this work?', answer: 'Explain the answer here.' },
          { question: 'Can I customize it?', answer: 'Yes — edit the text or remove this block.' },
        ],
      },
      render: (props) => (
        <section className="kg-section">
          {str(props, 'title') || str(props, 'subtitle') ? (
            <div className="kg-section-head">
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
            </div>
          ) : null}
          <div className="kg-faq-list">
            {list<{ question?: string; answer?: string }>(props, 'items').map((item, i) => (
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
      label: 'Team',
      fields: {
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        columns: { type: 'select', label: 'Columns', options: columnOptions },
        members: {
          type: 'array',
          label: 'Members',
          getItemSummary: (item: { name?: string }) => item?.name || 'Member',
          defaultItemProps: { name: 'Name', role: 'Role', imageUrl: '', bio: '' },
          arrayFields: {
            name: { type: 'text', label: 'Name' },
            role: { type: 'text', label: 'Role' },
            imageUrl: { type: 'text', label: 'Photo URL' },
            bio: { type: 'textarea', label: 'Short bio' },
          },
        },
      },
      defaultProps: {
        title: 'Meet the team',
        subtitle: '',
        columns: '3',
        members: [
          { name: 'Alex Morgan', role: 'Founder', imageUrl: '', bio: 'Leads product and strategy.' },
          { name: 'Sam Patel', role: 'Engineering', imageUrl: '', bio: 'Builds the platform.' },
          { name: 'Nika Karimi', role: 'Design', imageUrl: '', bio: 'Crafts the experience.' },
        ],
      },
      render: (props) => {
        const cols = [2, 3, 4].includes(num(props, 'columns', 3)) ? num(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {str(props, 'title') || str(props, 'subtitle') ? (
              <div className="kg-section-head">
                {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
                {str(props, 'subtitle') ? <p className="kg-lead">{str(props, 'subtitle')}</p> : null}
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {list<{ name?: string; role?: string; imageUrl?: string; bio?: string }>(props, 'members').map((member, i) => (
                <div key={i} className="kg-team-card">
                  {member.imageUrl ? (
                    <img src={member.imageUrl} alt={member.name || ''} />
                  ) : (
                    <div className="kg-team-avatar">{(member.name || '?').slice(0, 1).toUpperCase()}</div>
                  )}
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
      label: 'Timeline',
      fields: {
        title: { type: 'text', label: 'Title' },
        items: {
          type: 'array',
          label: 'Events',
          getItemSummary: (item: { title?: string }) => item?.title || 'Event',
          defaultItemProps: { date: '2026', title: 'Milestone', description: 'What happened.' },
          arrayFields: {
            date: { type: 'text', label: 'Date' },
            title: { type: 'text', label: 'Title' },
            description: { type: 'textarea', label: 'Description' },
          },
        },
      },
      defaultProps: {
        title: 'Our story',
        items: [
          { date: '2024', title: 'Founded', description: 'Started building the platform.' },
          { date: '2025', title: 'First customers', description: 'Launched with early teams.' },
          { date: '2026', title: 'Scale', description: 'Expanded the app ecosystem.' },
        ],
      },
      render: (props) => (
        <section className="kg-section">
          {str(props, 'title') ? (
            <div className="kg-section-head">
              <h2>{str(props, 'title')}</h2>
            </div>
          ) : null}
          <ol className="kg-timeline">
            {list<{ date?: string; title?: string; description?: string }>(props, 'items').map((item, i) => (
              <li key={i} className="kg-timeline-item">
                <span className="kg-timeline-date">{item.date}</span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ),
    },
    Callout: {
      label: 'Callout',
      fields: {
        tone: {
          type: 'select',
          label: 'Tone',
          options: [
            { label: 'Info', value: 'info' },
            { label: 'Success', value: 'success' },
            { label: 'Warning', value: 'warning' },
            { label: 'Danger', value: 'danger' },
            { label: 'Note', value: 'note' },
          ],
        },
        title: { type: 'text', label: 'Title' },
        text: { type: 'textarea', label: 'Text' },
        linkText: { type: 'text', label: 'Link text' },
        linkHref: { type: 'text', label: 'Link URL' },
      },
      defaultProps: { tone: 'info', title: 'Good to know', text: 'Add an important note or announcement here.', linkText: '', linkHref: '' },
      render: (props) => (
        <aside className={`kg-callout kg-callout-${str(props, 'tone') || 'info'}`}>
          <div>
            {str(props, 'title') ? <strong>{str(props, 'title')}</strong> : null}
            {str(props, 'text') ? <p>{str(props, 'text')}</p> : null}
          </div>
          {str(props, 'linkText') ? (
            <a className="kg-text-link" href={str(props, 'linkHref') || '#'}>
              {str(props, 'linkText')} →
            </a>
          ) : null}
        </aside>
      ),
    },
    ContactInfo: {
      label: 'Contact info',
      fields: {
        title: { type: 'text', label: 'Title' },
        description: { type: 'textarea', label: 'Description' },
        email: { type: 'text', label: 'Email' },
        phone: { type: 'text', label: 'Phone' },
        address: { type: 'textarea', label: 'Address' },
        hours: { type: 'text', label: 'Hours' },
        mapUrl: { type: 'text', label: 'Map embed URL' },
      },
      defaultProps: {
        title: 'Get in touch',
        description: 'We would love to hear from you.',
        email: 'hello@example.com',
        phone: '+1 555 0100',
        address: '123 Main Street\nSuite 100',
        hours: 'Mon–Fri, 9:00–17:00',
        mapUrl: '',
      },
      render: (props) => (
        <section className="kg-section">
          <div className="kg-contact-grid">
            <div>
              {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
              {str(props, 'description') ? <p className="kg-lead">{str(props, 'description')}</p> : null}
              <dl className="kg-contact-list">
                {str(props, 'email') ? (
                  <div><dt>Email</dt><dd><a href={`mailto:${str(props, 'email')}`}>{str(props, 'email')}</a></dd></div>
                ) : null}
                {str(props, 'phone') ? (
                  <div><dt>Phone</dt><dd><a href={`tel:${str(props, 'phone')}`}>{str(props, 'phone')}</a></dd></div>
                ) : null}
                {str(props, 'address') ? (
                  <div><dt>Address</dt><dd>{str(props, 'address').split('\n').map((line, i) => <span key={i}>{line}<br /></span>)}</dd></div>
                ) : null}
                {str(props, 'hours') ? <div><dt>Hours</dt><dd>{str(props, 'hours')}</dd></div> : null}
              </dl>
            </div>
            <div className="kg-contact-card">
              {str(props, 'mapUrl') ? (
                <iframe title="Map" src={str(props, 'mapUrl')} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
              ) : (
                <div className="kg-contact-placeholder">Add a map embed URL</div>
              )}
            </div>
          </div>
        </section>
      ),
    },

    // ----------------------------------------------------------------- Media
    Image: {
      label: 'Image',
      fields: {
        src: { type: 'text', label: 'Image URL' },
        alt: { type: 'text', label: 'Alt text' },
        caption: { type: 'text', label: 'Caption' },
        rounded: {
          type: 'select',
          label: 'Corners',
          options: [
            { label: 'Rounded', value: 'true' },
            { label: 'Square', value: 'false' },
          ],
        },
        width: {
          type: 'select',
          label: 'Width',
          options: [
            { label: 'Small', value: 'sm' },
            { label: 'Medium', value: 'md' },
            { label: 'Wide', value: 'lg' },
            { label: 'Full', value: 'full' },
          ],
        },
        align: { type: 'select', label: 'Alignment', options: alignOptions },
      },
      defaultProps: { src: '', alt: '', caption: '', rounded: 'true', width: 'full', align: 'center' },
      render: (props) => (
        <figure className={`kg-image-block kg-align-${str(props, 'align') || 'center'} kg-image-${str(props, 'width') || 'full'}`}>
          {str(props, 'src') ? (
            <img
              src={str(props, 'src')}
              alt={str(props, 'alt')}
              style={boolish(props, 'rounded') || str(props, 'rounded') !== 'false' ? undefined : { borderRadius: 0 }}
            />
          ) : (
            <div className="kg-image-placeholder">Add an image URL</div>
          )}
          {str(props, 'caption') ? <figcaption>{str(props, 'caption')}</figcaption> : null}
        </figure>
      ),
    },
    Gallery: {
      label: 'Gallery',
      fields: {
        title: { type: 'text', label: 'Title' },
        columns: { type: 'select', label: 'Columns', options: columnOptions },
        images: {
          type: 'array',
          label: 'Images',
          getItemSummary: (item: { alt?: string; src?: string }) => item?.alt || item?.src || 'Image',
          defaultItemProps: { src: '', alt: '', caption: '' },
          arrayFields: {
            src: { type: 'text', label: 'Image URL' },
            alt: { type: 'text', label: 'Alt text' },
            caption: { type: 'text', label: 'Caption' },
          },
        },
      },
      defaultProps: { title: 'Gallery', columns: '3', images: [] },
      render: (props) => {
        const cols = [2, 3, 4].includes(num(props, 'columns', 3)) ? num(props, 'columns', 3) : 3
        return (
          <section className="kg-section">
            {str(props, 'title') ? (
              <div className="kg-section-head">
                <h2>{str(props, 'title')}</h2>
              </div>
            ) : null}
            <div className={`kg-grid kg-grid-${cols}`}>
              {list<{ src?: string; alt?: string; caption?: string }>(props, 'images').map((image, index) => (
                <figure key={index} className="kg-image">
                  {image.src ? <img src={image.src} alt={image.alt || ''} /> : null}
                  {image.caption ? <figcaption>{image.caption}</figcaption> : null}
                </figure>
              ))}
            </div>
          </section>
        )
      },
    },
    Video: {
      label: 'Video',
      fields: {
        title: { type: 'text', label: 'Title' },
        url: { type: 'text', label: 'Video URL (YouTube, Vimeo or .mp4)' },
        caption: { type: 'text', label: 'Caption' },
        aspect: {
          type: 'select',
          label: 'Aspect ratio',
          options: [
            { label: '16:9', value: '16-9' },
            { label: '4:3', value: '4-3' },
            { label: '1:1', value: '1-1' },
          ],
        },
      },
      defaultProps: { title: '', url: '', caption: '', aspect: '16-9' },
      render: (props) => {
        const url = str(props, 'url')
        const embed = embedUrl(url)
        return (
          <figure className="kg-video-block">
            {str(props, 'title') ? <h2>{str(props, 'title')}</h2> : null}
            <div className={`kg-video-frame kg-aspect-${str(props, 'aspect') || '16-9'}`}>
              {embed ? (
                <iframe src={embed} title={str(props, 'title') || 'Video'} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
              ) : url ? (
                <video src={url} controls playsInline />
              ) : (
                <div className="kg-video-placeholder">Add a video URL</div>
              )}
            </div>
            {str(props, 'caption') ? <figcaption>{str(props, 'caption')}</figcaption> : null}
          </figure>
        )
      },
    },
  },
  root: {
    render: ({ children }) => <div className="kg-content-stack">{children}</div>,
  },
}

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    /* ignore */
  }
  return `blk_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

function block(type: string, props: Record<string, unknown> = {}) {
  return { type, props: { ...props, id: `${type}-${randomId()}` } }
}

function normalizeBlocks(rawContent: unknown): Array<{ type: string; props: Record<string, unknown> }> {
  if (!Array.isArray(rawContent)) return []
  return rawContent
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const props = parseJsonMap(item.props)
      // Recursively assign ids to slot content arrays.
      const normalizedProps: Record<string, unknown> = { ...props }
      for (const [key, value] of Object.entries(normalizedProps)) {
        if (Array.isArray(value) && value.some((v) => v && typeof v === 'object' && 'type' in (v as object))) {
          normalizedProps[key] = normalizeBlocks(value)
        }
      }
      return {
        type: String(item.type ?? ''),
        props: {
          ...normalizedProps,
          id: typeof normalizedProps.id === 'string' && normalizedProps.id.trim() ? normalizedProps.id : randomId(),
        },
      }
    })
}

function toPuckData(value: string): Data {
  const doc = parseJsonMap(value)
  const root = parseJsonMap(doc.root)
  const rootProps = parseJsonMap(root.props)
  const content = normalizeBlocks(doc.content)
  const zones = doc.zones && typeof doc.zones === 'object' ? parseJsonMap(doc.zones) : undefined
  return { root: { props: rootProps }, content, ...(zones ? { zones: zones as never } : {}) } as unknown as Data
}

function serialise(data: Data): string {
  return JSON.stringify({ ...(data as Record<string, unknown>), schemaVersion: 3 }, null, 2)
}

const TEMPLATES: Array<{ id: string; label: string; build: () => Data }> = [
  { id: 'blank', label: 'Blank', build: () => ({ root: { props: {} }, content: [] }) as unknown as Data },
  {
    id: 'landing',
    label: 'Landing page',
    build: () =>
      ({
        root: { props: {} },
        content: [
          block('LandingHeader', {
            brandName: 'KaizenGo',
            logoUrl: '',
            links: [
              { label: 'Features', href: '#features' },
              { label: 'Pricing', href: '#pricing' },
              { label: 'FAQ', href: '#faq' },
            ],
            ctaText: 'Get started',
            ctaLink: '#',
            tone: 'transparent',
            sticky: 'false',
          }),
          block('Hero', {
            eyebrow: 'New platform',
            title: 'Build something people love',
            subtitle: 'A customizable landing page built with the KaizenGo page builder.',
            align: 'center',
            height: 'lg',
            ctaText: 'Get started',
            ctaLink: '#',
            secondaryCtaText: 'Learn more',
            secondaryCtaLink: '#features',
          }),
          block('Stats', {
            items: [
              { value: '3+1', label: 'architecture layers' },
              { value: 'GraphQL', label: 'single API' },
              { value: 'Go + React', label: 'host & shell' },
            ],
          }),
          block('Section', {
            background: 'default',
            padding: 'lg',
            width: 'default',
            rounded: 'false',
            content: [
              block('FeatureGrid', {
                eyebrow: 'Features',
                title: 'Why choose us',
                subtitle: 'Three simple reasons to get started.',
                columns: '3',
                items: [
                  { title: 'Fast', description: 'Ship pages in minutes using reusable blocks.' },
                  { title: 'Flexible', description: 'Drag, drop, reorder and customize every section.' },
                  { title: 'Connected', description: 'Content comes from your KaizenGo backend.' },
                ],
              }),
            ],
          }),
          block('FeatureShowcase', {
            eyebrow: 'Showcase',
            title: 'A better way to build pages',
            description: 'Combine layout, content and marketing blocks to create any landing page without code.',
            imageUrl: '',
            imagePosition: 'right',
            features: [
              { title: 'Reusable components', description: 'Every section is a reusable, editable block.' },
              { title: 'Theme aware', description: 'Colors and typography follow your site theme.' },
              { title: 'Responsive', description: 'Looks great on desktop and mobile.' },
            ],
            ctaText: 'Explore the platform',
            ctaLink: '#',
          }),
          block('Testimonials', { title: 'Loved by teams', columns: '3' }),
          block('CTA', {
            title: 'Ready to launch?',
            text: 'Publish your page and connect it to your frontend.',
            buttonText: 'Start now',
            buttonLink: '#',
          }),
        ],
      }) as unknown as Data,
  },
  {
    id: 'about',
    label: 'About page',
    build: () =>
      ({
        root: { props: {} },
        content: [
          block('Hero', { title: 'About us', subtitle: 'Who we are and what we do', align: 'left', height: 'sm' }),
          block('Columns', {
            left: [
              block('RichText', {
                html: '<p>Introduce your team and mission here. Replace this copy with your own story.</p><p>Use <strong>rich text</strong> and <strong>columns</strong> to structure longer pages.</p>',
              }),
            ],
            right: [block('Image', { src: '', alt: 'Office', caption: 'Our workspace' })],
          }),
          block('Team', { title: 'Meet the team', columns: '3' }),
          block('Timeline', { title: 'Our story' }),
          block('FAQ', { title: 'Common questions' }),
        ],
      }) as unknown as Data,
  },
  {
    id: 'pricing',
    label: 'Pricing page',
    build: () =>
      ({
        root: { props: {} },
        content: [
          block('Heading', { eyebrow: 'Pricing', title: 'Simple, transparent pricing', subtitle: 'Choose the plan that fits your team.', level: 'h1', align: 'center' }),
          block('PricingTable', { title: '', subtitle: '' }),
          block('FAQ', { title: 'Billing questions', items: [{ question: 'Can I change plans later?', answer: 'Yes, upgrade or downgrade at any time.' }, { question: 'Do you offer annual billing?', answer: 'Yes — contact us for annual pricing.' }] }),
          block('CTA', { title: 'Still have questions?', text: 'Talk to our team about the right plan.', buttonText: 'Contact us', buttonLink: '#', tone: 'primary' }),
        ],
      }) as unknown as Data,
  },
]

export function PageBuilder({
  value,
  onChange,
  siteTheme,
}: {
  value: string
  onChange: (next: string) => void
  siteTheme?: string | null
}) {
  const [rawMode, setRawMode] = useState(false)
  const [rawDraft, setRawDraft] = useState(value)
  const [rawError, setRawError] = useState('')
  const [puckData, setPuckData] = useState<Data>(() => toPuckData(value))
  const lastEmitted = useRef<string | null>(null)
  const initialValueRef = useRef(value)
  const cssVars = useMemo(() => themeCssVars(parseJsonMap(siteTheme)) as CSSProperties, [siteTheme])

  useEffect(() => {
    if (lastEmitted.current === value) return
    if (initialValueRef.current === value) return
    initialValueRef.current = value
    setPuckData(toPuckData(value))
    setRawDraft(value)
  }, [value])

  const emit = (data: Data) => {
    const next = serialise(data)
    lastEmitted.current = next
    initialValueRef.current = next
    setPuckData(data)
    setRawDraft(next)
    onChange(next)
  }

  const applyTemplate = (id: string) => {
    const template = TEMPLATES.find((item) => item.id === id)
    if (!template) return
    emit(template.build())
  }

  return (
    <div className="space-y-2" style={cssVars}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--kg-text-secondary)]">
            <LayoutTemplate className="size-3.5" />
            {t('website.ui.templates')}
          </span>
          {TEMPLATES.map((template) => (
            <Button
              key={template.id}
              type="button"
              size="sm"
              variant="secondary"
              disabled={rawMode}
              onClick={() => applyTemplate(template.id)}
            >
              <Plus className="size-3.5" />
              {template.label}
            </Button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant={rawMode ? 'primary' : 'ghost'}
          onClick={() => {
            if (rawMode) {
              setRawMode(false)
              setPuckData(toPuckData(rawDraft))
            } else {
              setRawDraft(value)
              setRawMode(true)
            }
          }}
        >
          <Code2 className="size-3.5" />
          {t('website.ui.raw_layout')}
        </Button>
      </div>

      {rawMode ? (
        <div className="space-y-2">
          <Textarea
            rows={18}
            dir="ltr"
            className="font-mono text-xs"
            value={rawDraft}
            onChange={(event) => {
              const next = event.target.value
              setRawDraft(next)
              try {
                JSON.parse(next)
                setRawError('')
                lastEmitted.current = next
                initialValueRef.current = next
                onChange(next)
              } catch {
                setRawError('Invalid JSON')
              }
            }}
          />
          {rawError ? <p className="text-xs text-[var(--kg-danger)]">{rawError}</p> : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]">
          <Puck
            config={puckConfig}
            data={puckData}
            onChange={emit}
            onPublish={emit}
            overrides={{ headerActions: () => null }}
            height="72vh"
            headerTitle="Page builder"
          />
        </div>
      )}
      <p className="text-[11px] text-[var(--kg-text-muted)]">
        Powered by Puck visual editor. Layouts are stored as versioned JSON on the page record.
      </p>
    </div>
  )
}
