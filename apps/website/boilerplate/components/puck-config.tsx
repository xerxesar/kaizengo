import type { ComponentType, ReactNode } from 'react'
import type { Config } from '@puckeditor/core'

type Props = Record<string, unknown>

function str(props: Props, key: string): string {
  const value = props[key]
  return value == null ? '' : String(value)
}

function num(props: Props, key: string, fallback: number): number {
  const value = Number(props[key])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function boolish(props: Props, key: string): boolean {
  const value = props[key]
  return value === true || value === 'true' || value === '1' || value === 'yes'
}

function RenderSlot({ slot }: { slot: unknown }) {
  if (typeof slot === 'function') {
    const Slot = slot as ComponentType
    return <Slot />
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

/**
 * Minimal starter block set. Add your own blocks here (renderer + editor
 * fields + defaultProps); the page builder at /edit/ and the public renderer
 * both use this single config.
 */
export const puckConfig: Config = {
  categories: {
    layout: {
      title: 'Layout',
      components: ['Section', 'Columns', 'Spacer', 'Divider'],
    },
    content: {
      title: 'Content',
      components: ['Heading', 'RichText', 'Image', 'Hero', 'CTA'],
    },
  },
  components: {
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
          label: 'Ratio',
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
        return (
          <div
            className={`kg-spacer kg-spacer-${size}`}
            style={size === 'custom' ? { height: `${num(props, 'height', 48)}px` } : undefined}
            aria-hidden="true"
          />
        )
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
        width: {
          type: 'select',
          label: 'Width',
          options: [
            { label: 'Short', value: 'short' },
            { label: 'Contained', value: 'contained' },
          ],
        },
      },
      defaultProps: { style: 'solid', spacing: 'md', width: 'contained' },
      render: (props) => (
        <div className={`kg-divider-wrap kg-divider-space-${str(props, 'spacing') || 'md'} kg-divider-width-${str(props, 'width') || 'contained'}`}>
          <hr className={`kg-divider kg-divider-${str(props, 'style') || 'solid'}`} />
        </div>
      ),
    },
    Heading: {
      label: 'Heading',
      fields: {
        eyebrow: { type: 'text', label: 'Eyebrow' },
        title: { type: 'text', label: 'Title' },
        subtitle: { type: 'textarea', label: 'Subtitle' },
        level: {
          type: 'select',
          label: 'Level',
          options: ['h1', 'h2', 'h3', 'h4'].map((value) => ({ label: value.toUpperCase(), value })),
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
              style={boolish(props, 'rounded') || str(props, 'rounded') === 'false' ? { borderRadius: 0 } : undefined}
            />
          ) : (
            <div className="kg-image-placeholder">Add an image URL</div>
          )}
          {str(props, 'caption') ? <figcaption>{str(props, 'caption')}</figcaption> : null}
        </figure>
      ),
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
        return (
          <section
            className={`kg-hero kg-hero-${str(props, 'height') || 'md'} kg-hero-${align} kg-hero-overlay-${str(props, 'overlay') || 'dark'}${bg ? ' has-image' : ''}`}
            style={bg ? { backgroundImage: `url("${bg}")` } : undefined}
          >
            <div className="kg-hero-inner">
              {str(props, 'badge') ? <span className="kg-hero-badge">{str(props, 'badge')}</span> : null}
              {str(props, 'eyebrow') ? <p className="kg-eyebrow">{str(props, 'eyebrow')}</p> : null}
              {str(props, 'title') ? <h1 className="kg-hero-title">{str(props, 'title')}</h1> : null}
              {str(props, 'subtitle') ? <p className="kg-hero-subtitle">{str(props, 'subtitle')}</p> : null}
              {str(props, 'ctaText') || str(props, 'secondaryCtaText') ? (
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
              ) : null}
            </div>
          </section>
        )
      },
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
            {str(props, 'buttonText') || str(props, 'secondaryText') ? (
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
            ) : null}
          </section>
        )
      },
    },
  },
  root: {
    render: ({ children }: { children?: ReactNode }) => <div className="kg-content-stack">{children}</div>,
  },
}
