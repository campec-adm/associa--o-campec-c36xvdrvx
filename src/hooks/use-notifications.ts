import { useState, useEffect, useCallback, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { getPendingNotifications, PendingCounts } from '@/services/notifications'
import pb from '@/lib/pocketbase/client'

const INITIAL_COUNTS: PendingCounts = {
  total: 0,
  adhesions: 0,
  benefits: 0,
  items: [],
}

interface UseNotificationsOptions {
  enabled?: boolean
  pollingIntervalMs?: number // padrão 45s
}

export function useNotifications({
  enabled = true,
  pollingIntervalMs = 45000,
}: UseNotificationsOptions = {}) {
  const [data, setData] = useState<PendingCounts>(INITIAL_COUNTS)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const location = useLocation()
  const isMountedRef = useRef(true)

  const fetchCounts = useCallback(async () => {
    if (!enabled) return
    try {
      setLoading(true)
      const res = await getPendingNotifications()
      if (isMountedRef.current) {
        setData(res)
        setError(null)
      }
    } catch (err: unknown) {
      if (isMountedRef.current) {
        console.error('Falha ao atualizar notificações:', err)
        setError(err instanceof Error ? err : new Error('Erro ao buscar notificações'))
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false)
      }
    }
  }, [enabled])

  // Refetch ao montar e ao navegar entre rotas
  useEffect(() => {
    isMountedRef.current = true
    fetchCounts()

    return () => {
      isMountedRef.current = false
    }
  }, [fetchCounts, location.pathname])

  // Polling leve em segundo plano (apenas se a janela estiver visível)
  useEffect(() => {
    if (!enabled || pollingIntervalMs <= 0) return

    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      fetchCounts()
    }, pollingIntervalMs)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [enabled, pollingIntervalMs, fetchCounts])

  // Realtime subscription opcional para respostas imediatas quando uma ficha ou benefício for criado/atualizado
  useEffect(() => {
    if (!enabled) return

    let unsubAdhesions: (() => void) | undefined
    let unsubBenefits: (() => void) | undefined

    try {
      pb.collection('adhesion_requests')
        .subscribe('*', () => {
          fetchCounts()
        })
        .then((unsub) => {
          unsubAdhesions = unsub
        })
        .catch(() => {})

      pb.collection('benefit_requests')
        .subscribe('*', () => {
          fetchCounts()
        })
        .then((unsub) => {
          unsubBenefits = unsub
        })
        .catch(() => {})
    } catch {
      /* intentionally ignored */
    }

    return () => {
      if (unsubAdhesions) unsubAdhesions()
      if (unsubBenefits) unsubBenefits()
    }
  }, [enabled, fetchCounts])

  return {
    ...data,
    loading,
    error,
    refetch: fetchCounts,
  }
}
