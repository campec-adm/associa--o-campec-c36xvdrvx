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
  pollingIntervalMs?: number // padrão 60s
}

/**
 * Intervalo mínimo entre duas consultas automáticas do sino.
 * Cada ciclo consulta várias coleções (adesões, benefícios, triagens, pagamentos
 * e system_notifications): sem esse piso, eventos de realtime e navegação geram
 * rajadas de requisições (429 Too Many Requests no backend).
 */
const MIN_FETCH_GAP_MS = 20000
/** Debounce para eventos de realtime: vários eventos em sequência viram UMA consulta. */
const REALTIME_DEBOUNCE_MS = 3000
/** Atraso após a montagem/navegação antes da primeira consulta da rota. */
const ROUTE_DELAY_MS = 1200

export function useNotifications({
  enabled = true,
  userCpf,
  userPerfil,
  pollingIntervalMs = 60000,
}: UseNotificationsOptions = {}) {
  const [data, setData] = useState<PendingCounts>(INITIAL_COUNTS)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const location = useLocation()
  const isMountedRef = useRef(true)

  // Guarda anti-concorrência: só UMA consulta em voo por vez.
  const inFlightRef = useRef(false)
  // Se algo pediu atualização durante a consulta em voo, agenda um refetch ao terminar.
  const rerunQueuedRef = useRef(false)
  // Início da última consulta automática (piso de intervalo).
  const lastStartRef = useRef(0)
  // Após um erro (ex.: 429), suprime consultas automáticas por um ciclo inteiro.
  const backoffUntilRef = useRef(0)

  const routeTimerRef = useRef<number | undefined>(undefined)
  const realtimeTimerRef = useRef<number | undefined>(undefined)
  const gapTimerRef = useRef<number | undefined>(undefined)
  // Sempre aponta para a versão mais recente de runFetch (usado nos timers/agendamentos).
  const runFetchRef = useRef<typeof runFetch | undefined>(undefined)

  const clearTimers = useCallback(() => {
    if (routeTimerRef.current) window.clearTimeout(routeTimerRef.current)
    if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current)
    if (gapTimerRef.current) window.clearTimeout(gapTimerRef.current)
  }, [])

  const runFetch = useCallback(async () => {
    if (!enabled || inFlightRef.current) return
    inFlightRef.current = true
    lastStartRef.current = Date.now()
    try {
      setLoading(true)
      const res = await getPendingNotifications({
        userCpf,
        userPerfil,
      })
      if (isMountedRef.current) {
        setData(res)
        setError(null)
        backoffUntilRef.current = 0
      }
    } catch (err: unknown) {
      if (isMountedRef.current) {
        console.error('Falha ao atualizar notificações:', err)
        setError(err instanceof Error ? err : new Error('Erro ao buscar notificações'))
        // Backoff: após erro (ex.: 429), não repete consulta automática no mesmo ciclo.
        backoffUntilRef.current = Date.now() + Math.max(pollingIntervalMs, 30000)
      }
    } finally {
      inFlightRef.current = false
      if (isMountedRef.current) {
        setLoading(false)
      }
      // Consulta que chegou durante a em voo é coalescida em uma nova, após o piso de intervalo.
      if (rerunQueuedRef.current && isMountedRef.current) {
        rerunQueuedRef.current = false
        const wait = Math.max(0, MIN_FETCH_GAP_MS - (Date.now() - lastStartRef.current))
        if (gapTimerRef.current) window.clearTimeout(gapTimerRef.current)
        gapTimerRef.current = window.setTimeout(() => {
          if (isMountedRef.current) void runFetchRef.current?.()
        }, wait)
      }
    }
  }, [enabled, userCpf, userPerfil, pollingIntervalMs])

  // Sempre que runFetch é recriado, atualiza o ref usado pelos temporizadores,
  // para que os callbacks agendados chamem sempre a versão mais recente.
  useEffect(() => {
    runFetchRef.current = runFetch
  }, [runFetch])

  /**
   * Consulta automática (polling, realtime, navegação, voltar para a aba):
   * respeita o piso de intervalo, o backoff de erro e não empilha consultas concorrentes.
   */
  const scheduleFetch = useCallback(() => {
    if (!enabled) return
    if (inFlightRef.current) {
      rerunQueuedRef.current = true
      return
    }
    if (backoffUntilRef.current > Date.now()) return
    const sinceLast = Date.now() - lastStartRef.current
    if (sinceLast < MIN_FETCH_GAP_MS) {
      const wait = MIN_FETCH_GAP_MS - sinceLast
      if (gapTimerRef.current) window.clearTimeout(gapTimerRef.current)
      gapTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current && backoffUntilRef.current <= Date.now())
          void runFetchRef.current?.()
      }, wait)
      return
    }
    void runFetch()
  }, [enabled, runFetch])

  /**
   * Consulta manual (botão de atualizar do sino, ações que concluem pendência):
   * força a consulta imediatamente, mas sem concorrência — se já houver uma em voo,
   * apenas marca que deve rodar de novo ao terminar.
   */
  const refetch = useCallback(() => {
    if (!enabled) return
    if (inFlightRef.current) {
      rerunQueuedRef.current = true
      return
    }
    void runFetch()
  }, [enabled, runFetch])

  // Consulta ao montar e ao navegar entre rotas, com atraso (debounce) para evitar
  // rajada quando uma tela pesada é carregada no mesmo instante da navegação.
  useEffect(() => {
    isMountedRef.current = true
    if (routeTimerRef.current) window.clearTimeout(routeTimerRef.current)
    routeTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) scheduleFetch()
    }, ROUTE_DELAY_MS)

    return () => {
      isMountedRef.current = false
      if (routeTimerRef.current) window.clearTimeout(routeTimerRef.current)
    }
  }, [scheduleFetch, location.pathname])

  // Polling em segundo plano (apenas se a janela estiver visível).
  useEffect(() => {
    if (!enabled || pollingIntervalMs <= 0) return

    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      scheduleFetch()
    }, pollingIntervalMs)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [enabled, pollingIntervalMs, scheduleFetch])

  // Ao voltar para a aba, atualiza uma única vez (respeitando o piso de intervalo),
  // para que o contador não fique defasado durante a pausa em background.
  useEffect(() => {
    if (!enabled) return

    const onVisible = () => {
      if (document.visibilityState === 'visible') scheduleFetch()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [enabled, scheduleFetch])

  // Realtime subscription para respostas imediatas quando adhesion, benefit_request,
  // benefit_payment ou system_notification for criado/atualizado. Vários eventos em
  // sequência são agrupados em UMA consulta (debounce), evitando rajadas de 429.
  useEffect(() => {
    if (!enabled) return

    let unsubAdhesions: (() => void) | undefined
    let unsubBenefits: (() => void) | undefined
    let unsubPayments: (() => void) | undefined
    let unsubSystems: (() => void) | undefined

    const queueRealtimeFetch = () => {
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current)
      realtimeTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) scheduleFetch()
      }, REALTIME_DEBOUNCE_MS)
    }

    try {
      pb.collection('adhesion_requests')
        .subscribe('*', queueRealtimeFetch)
        .then((unsub) => {
          unsubAdhesions = unsub
        })
        .catch(() => {})

      pb.collection('benefit_requests')
        .subscribe('*', queueRealtimeFetch)
        .then((unsub) => {
          unsubBenefits = unsub
        })
        .catch(() => {})

      pb.collection('benefit_payments')
        .subscribe('*', queueRealtimeFetch)
        .then((unsub) => {
          unsubPayments = unsub
        })
        .catch(() => {})

      pb.collection('system_notifications')
        .subscribe('*', queueRealtimeFetch)
        .then((unsub) => {
          unsubSystems = unsub
        })
        .catch(() => {})
    } catch {
      /* intentionally ignored */
    }

    return () => {
      if (realtimeTimerRef.current) window.clearTimeout(realtimeTimerRef.current)
      if (unsubAdhesions) unsubAdhesions()
      if (unsubBenefits) unsubBenefits()
      if (unsubPayments) unsubPayments()
      if (unsubSystems) unsubSystems()
    }
  }, [enabled, scheduleFetch])

  // Limpa timers pendentes no desmonte definitivo do hook.
  useEffect(() => {
    return () => {
      clearTimers()
    }
  }, [clearTimers])

  return {
    ...data,
    loading,
    error,
    refetch,
  }
}
