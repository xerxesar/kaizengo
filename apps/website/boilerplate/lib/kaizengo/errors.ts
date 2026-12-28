/** Base error for all KaizenGo SDK failures. */
export class KaizenGoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KaizenGoError'
  }
}

/** Non-2xx HTTP response from the KaizenGo API. */
export class KaizenGoHttpError extends KaizenGoError {
  readonly status: number
  readonly body: unknown

  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.name = 'KaizenGoHttpError'
    this.status = status
    this.body = body
  }
}

/** Authentication is missing or the session has expired. */
export class KaizenGoAuthError extends KaizenGoHttpError {
  constructor(message = 'Authentication required') {
    super(401, message)
    this.name = 'KaizenGoAuthError'
  }
}

/** GraphQL returned one or more errors. */
export class KaizenGoGraphQLError extends KaizenGoError {
  readonly errors: string[]

  constructor(errors: string[]) {
    super(errors.join('; ') || 'GraphQL error')
    this.name = 'KaizenGoGraphQLError'
    this.errors = errors
  }
}

export function errorMessageFromBody(body: unknown): string | undefined {
  if (typeof body === 'string') {
    const text = body.trim()
    return text || undefined
  }
  if (!body || typeof body !== 'object') return undefined
  const record = body as Record<string, unknown>
  if (typeof record.error === 'string' && record.error.trim()) return record.error.trim()
  if (typeof record.message === 'string' && record.message.trim()) return record.message.trim()
  if (Array.isArray(record.errors)) {
    const messages = record.errors
      .map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && 'message' in item) {
          return String((item as { message?: unknown }).message ?? '')
        }
        return ''
      })
      .filter(Boolean)
    if (messages.length) return messages.join('; ')
  }
  return undefined
}
