import type { Data } from '@puckeditor/core'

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

/** Starter layouts for the boilerplate page editor. */
export const PAGE_TEMPLATES: Array<{ id: string; label: string; build: () => Data }> = [
  { id: 'blank', label: 'Blank', build: () => ({ root: { props: {} }, content: [] }) as unknown as Data },
  {
    id: 'landing',
    label: 'Landing page',
    build: () =>
      ({
        root: { props: {} },
        content: [
          block('Hero', {
            eyebrow: 'Welcome',
            title: 'Build something people love',
            subtitle: 'A simple landing page you can edit in the page builder.',
            align: 'center',
            height: 'lg',
            ctaText: 'Get started',
            ctaLink: '#contact',
            secondaryCtaText: 'Learn more',
            secondaryCtaLink: '#about',
          }),
          block('Section', {
            background: 'default',
            padding: 'lg',
            width: 'default',
            rounded: 'false',
            content: [
              block('Heading', {
                eyebrow: 'About',
                title: 'A clean starting point',
                subtitle: 'Replace this copy with your own story.',
                level: 'h2',
                align: 'left',
              }),
              block('RichText', {
                html: '<p>Use this starter page to learn how blocks, slots and the page builder work together.</p>',
                align: 'left',
              }),
            ],
          }),
          block('CTA', {
            title: 'Ready to launch?',
            text: 'Publish this page or add more blocks in the page builder.',
            buttonText: 'Contact us',
            buttonLink: '#contact',
            tone: 'primary',
            align: 'center',
          }),
        ],
      }) as unknown as Data,
  },
  {
    id: 'content',
    label: 'Content page',
    build: () =>
      ({
        root: { props: {} },
        content: [
          block('Heading', {
            eyebrow: 'Page',
            title: 'A clear content page',
            subtitle: 'Use headings and rich text for longer pages.',
            level: 'h1',
            align: 'left',
          }),
          block('RichText', {
            html: '<p>Introduce the page here, then add sections, images and calls to action.</p>',
            align: 'left',
          }),
          block('Columns', {
            ratio: '50-50',
            gap: 'lg',
            align: 'start',
            left: [block('RichText', { html: '<h2>Section one</h2><p>Describe the first topic.</p>', align: 'left' })],
            right: [block('RichText', { html: '<h2>Section two</h2><p>Describe the second topic.</p>', align: 'left' })],
          }),
        ],
      }) as unknown as Data,
  },
]
