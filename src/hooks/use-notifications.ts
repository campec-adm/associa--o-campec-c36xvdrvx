import { useState, useEffect, useCallback, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { getPendingNotifications, PendingCounts } from '@/services/notifications'
import pb from '@/lib/pocketbase/client'

const INITIAL_COUNTS: PendingCounts = {
  total: 0,
  adhesions: 0,
  benefits: 0,
  payments: 0,
  triagens: 0,
  systems: 0,
  items: [],
}

interface UseNotificationsOptions {
  enabled?: boolean
  userCpf?: string
  userPerfil?: string
  pollingIntervalMs?: number // padrão 45s
}

export function useNotifications({
  enabled = true,
  userCpf,
  userPerfil,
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
      const res = await getPendingNotifications({
        userCpf,
        userPerfil,
      })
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
  }, [enabled, userCpf, userPerfil])

  // Refetch ao montar e ao navegar entre rotas com defasagem (debounce/delay de 1.2s)
  // para evitar rajada de consultas simultâneas quando uma tela pesada ou especializada
  // (como /juridico/:id) é carregada no mesmo instante da navegação.
  useEffect(() => {
    isMountedRef.current = true
    const timer = setTimeout(() => {
      if (isMountedRef.current) {
        fetchCounts()
      }
    }, 1200)

    return () => {
      isMountedRef.current = false
      clearTimeout(timer)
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

  // Realtime subscription para respostas imediatas quando adhesion, benefit_request ou benefit_payment for criado/atualizado
  useEffect(() => {
    if (!enabled) return

    let unsubAdhesions: (() => void) | undefined
    let unsubBenefits: (() => void) | undefined
    let unsubPayments: (() => void) | undefined
    let unsubSystems: (() => void) | undefined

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

      pb.collection('benefit_payments')
        .subscribe('*', () => {
          fetchCounts()
        })
        .then((unsub) => {
          unsubPayments = unsub
        })
        .catch(() => {})

      pb.collection('system_notifications')
        .subscribe('*', () => {
          fetchCounts()
        })
        .then((unsub) => {
          unsubSystems = unsub
        })
        .catch(() => {})
    } catch {
      /* intentionally ignored */
    }

    return () => {
      if (unsubAdhesions) unsubAdhesions()
      if (unsubBenefits) unsubBenefits()
      if (unsubPayments) unsubPayments()
      if (unsubSystems) unsubSystems()
    }
  }, [enabled, fetchCounts])

  return {
    ...data,
    loading,
    error,
    refetch: fetchCounts,
  }
}
