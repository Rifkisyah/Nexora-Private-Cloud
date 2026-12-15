import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext } from 'react'
import { api, ApiError, type Account } from './api'

export const AccountContext = createContext<{
  account: Account
  onUnauthorized: (scope: string) => void
} | null>(null)

export function useAccount() {
  const context = useContext(AccountContext)
  if (!context) throw new Error('Account context is required')
  return context
}

export function useAccountQuery<T>(path: string, enabled = true, refetchInterval?: number) {
  const { account, onUnauthorized } = useAccount()
  return useQuery({
    queryKey: ['account', account.cache_scope, path],
    enabled,
    queryFn: async ({ signal }) => {
      try {
        return await api<T>(path, { signal })
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) onUnauthorized(account.cache_scope)
        throw error
      }
    },
    retry: false,
    staleTime: 20000,
    refetchInterval,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })
}

export function useFileMutation() {
  const { account, onUnauthorized } = useAccount()
  const client = useQueryClient()
  const invalidate = useCallback(() => client.invalidateQueries({
    queryKey: ['account', account.cache_scope],
    predicate: ({ queryKey }) => queryKey[2] !== '/uploads/limits',
  }), [account.cache_scope, client])
  const mutate = useCallback(async <T = { ok: true }>(route: string, body: object, signal?: AbortSignal) => {
    try {
      return await api<T>(route, { post: true, body, csrf: account.csrf_token, signal })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized(account.cache_scope)
      throw error
    }
  }, [account.cache_scope, account.csrf_token, onUnauthorized])
  return { mutate, invalidate }
}
