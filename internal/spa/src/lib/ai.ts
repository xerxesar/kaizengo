/** Browser client for AI assistant status via the platform GraphQL schema. */

export type AiStatus = {
  configured: boolean
  provider: string
  model?: string
  baseUrl?: string
  maxSteps: number
  message?: string
}

type GqlAiSettings = {
  configured: boolean
  provider: string
  baseUrl: string
  model: string
  maxSteps: number
  missingReason: string
}

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(body.errors.map((e: { message?: string }) => e?.message?.trim() || 'GraphQL error').join(', '))
  }
  return body.data as T
}

export async function fetchAiStatus(): Promise<AiStatus> {
  const data = await gql<{ aiSettings: GqlAiSettings }>(
    `query {
      aiSettings { configured provider baseUrl model maxSteps missingReason }
    }`,
  )
  const s = data.aiSettings
  return {
    configured: s.configured,
    provider: s.provider,
    model: s.model || undefined,
    baseUrl: s.baseUrl || undefined,
    maxSteps: s.maxSteps,
    message: s.missingReason || undefined,
  }
}
