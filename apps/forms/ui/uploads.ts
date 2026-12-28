import type { SurveyModel } from 'survey-core'

export type UploadedAsset = {
  id: string
  url: string
  fileName: string
  mimeType: string
  size: number
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

async function postImage(endpoint: string, file: File, extra?: Record<string, unknown>): Promise<UploadedAsset> {
  const body = {
    fileName: file.name,
    mimeType: file.type,
    data: await fileToBase64(file),
    ...extra,
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = typeof json.error === 'string' ? json.error : `upload failed (${res.status})`
    throw new Error(message)
  }
  return json as UploadedAsset
}

/** Designer/staff image upload (session-authenticated). */
export function uploadStaffImage(file: File): Promise<UploadedAsset> {
  return postImage('/api/forms/assets', file)
}

/** Customer image upload on a public form link (token-authenticated). */
export function uploadPublicImage(token: string, file: File): Promise<UploadedAsset> {
  return postImage(`/api/forms/public/${encodeURIComponent(token)}/upload`, file)
}

/**
 * Wire SurveyJS upload-capable questions (file) to our upload endpoint.
 * Returns an unsubscribe function. The upload callback resolves to the URL
 * stored as the file's `content`.
 */
export function wireSurveyUploads(
  model: SurveyModel,
  upload: (file: File) => Promise<string>,
): () => void {
  const handler = (_sender: SurveyModel, options: { files: File[]; callback: (data: any, errors?: any) => void }) => {
    void (async () => {
      const uploaded: Array<{ file: File; content: string }> = []
      const errors: string[] = []
      for (const file of options.files) {
        try {
          uploaded.push({ file, content: await upload(file) })
        } catch (e) {
          errors.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      if (uploaded.length > 0) {
        options.callback(uploaded, errors.length > 0 ? errors : undefined)
      } else {
        options.callback('error', errors.length > 0 ? errors : 'upload failed')
      }
    })()
  }
  model.onUploadFiles.add(handler)
  return () => model.onUploadFiles.remove(handler)
}
