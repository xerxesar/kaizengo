import type { KaizenGoClient } from './client'
import { KaizenGoAuthError, KaizenGoHttpError } from './errors'
import type { AuthUser } from './types'

/**
 * Session-cookie auth integration for KaizenGo.
 *
 * Uses `/auth/login`, `/auth/logout`, and `/auth/me` on the platform origin.
 * When the site is served under KaizenGo (`/s/<siteSlug>/`) the platform is
 * same-origin, so `credentials: 'include'` sends the HttpOnly session cookie
 * automatically. On the server pass a Cookie header via `fetchOptions`.
 */
export class KaizenGoAuth {
  constructor(private readonly client: KaizenGoClient) {}

  async login(email: string, password: string): Promise<AuthUser> {
    return this.client.request<AuthUser>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      { target: 'platform' },
    )
  }

  async logout(): Promise<void> {
    await this.client.request<void>('/auth/logout', { method: 'POST' }, { target: 'platform' })
  }

  /** Current session user, or `null` when unauthenticated/expired. */
  async me(): Promise<AuthUser | null> {
    try {
      return await this.client.request<AuthUser>('/auth/me', {}, { target: 'platform' })
    } catch (error) {
      if (error instanceof KaizenGoHttpError && error.status === 401) return null
      throw error
    }
  }

  async requireUser(): Promise<AuthUser> {
    const user = await this.me()
    if (!user) throw new KaizenGoAuthError()
    return user
  }

  async hasRole(role: string): Promise<boolean> {
    const user = await this.me()
    return Boolean(user?.roles?.includes(role))
  }
}
