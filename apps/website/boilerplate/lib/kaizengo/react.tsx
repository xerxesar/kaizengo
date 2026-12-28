'use client'

import { useCallback, useEffect, useState } from 'react'
import { getKaizenGoClient, type KaizenGoClient } from './client'
import type { AuthUser } from './types'

export type UseKaizenGoAuthResult = {
  user: AuthUser | null
  loading: boolean
  error: string
  authenticated: boolean
  refresh: () => Promise<AuthUser | null>
  login: (email: string, password: string) => Promise<AuthUser>
  logout: () => Promise<void>
}

/** Browser-side auth state hook for KaizenGo session cookies. */
export function useKaizenGoAuth(client: KaizenGoClient = getKaizenGoClient()): UseKaizenGoAuthResult {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    setLoading(true)
    setError('')
    try {
      const next = await client.auth.me()
      setUser(next)
      return next
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [client])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const login = useCallback(
    async (email: string, password: string): Promise<AuthUser> => {
      setError('')
      const next = await client.auth.login(email, password)
      setUser(next)
      return next
    },
    [client],
  )

  const logout = useCallback(async (): Promise<void> => {
    setError('')
    await client.auth.logout()
    setUser(null)
  }, [client])

  return {
    user,
    loading,
    error,
    authenticated: Boolean(user),
    refresh,
    login,
    logout,
  }
}
