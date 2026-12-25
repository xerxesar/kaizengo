import type { AttachmentAdapter } from '@assistant-ui/react'
import { t } from '@/lib/i18n-runtime'

export const AI_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'
export const AI_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const AI_MAX_IMAGES_PER_MESSAGE = 4

function generateAttachmentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function fileToDataURL(file: File, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Attachment read aborted', 'AbortError'))
      return
    }
    const reader = new FileReader()
    const onAbort = () => {
      reader.abort()
      reject(new DOMException('Attachment read aborted', 'AbortError'))
    }
    reader.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve(String(reader.result ?? ''))
    }
    reader.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(reader.error ?? new Error(t('shell.ai.image_read_failed')))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    reader.readAsDataURL(file)
  })
}

export const aiImageAttachmentAdapter: AttachmentAdapter = {
  accept: AI_IMAGE_ACCEPT,

  async add({ file }) {
    if (!AI_IMAGE_ACCEPT.split(',').includes(file.type)) {
      throw new Error(t('shell.ai.unsupported_image'))
    }
    if (file.size > AI_IMAGE_MAX_BYTES) {
      throw new Error(t('shell.ai.image_too_large'))
    }
    return {
      id: generateAttachmentId(),
      type: 'image',
      name: file.name || 'image',
      contentType: file.type,
      file,
      status: { type: 'requires-action', reason: 'composer-send' },
    }
  },

  async send(attachment, options) {
    return {
      ...attachment,
      status: { type: 'complete' },
      content: [
        {
          type: 'image',
          image: await fileToDataURL(attachment.file, options?.signal),
          filename: attachment.name,
        },
      ],
    }
  },

  async remove() {
    // The browser owns the File; nothing to revoke on the server.
  },
}
