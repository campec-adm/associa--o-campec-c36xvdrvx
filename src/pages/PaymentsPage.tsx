import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CreditCard,
  FileText,
  DollarSign,
  CheckCircle2,
  Clock,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Printer,
  Sparkles,
  Zap,
  RefreshCw,
  Search,
  Banknote,
  X,
  CopyX,
  Undo2,
} from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import {
  getPayments,
  generateBatchPayments,
  getUnmatchedAsaasPayments,
  conciliarAsaasUnmatched,
  ignoreUnmatchedAsaasPayment,
  syncAsaasPayments,
  SyncAsaasResult,
  reprocessarFilaUnmatchedAsaas,
  ReprocessarUnmatchedResult,
} from '@/services/payments'
import { getAllMembersSimple } from '@/services/members'
import {
  Payment,
  Member,
  PaymentStatus,
  PaymentMethod,
  UnmatchedAsaasPayment,
} from '@/types/association'
import { useRealtime } from '@/hooks/use-realtime'
import { UnmatchedAsaasDetailModal } from '@/components/UnmatchedAsaasDetailModal'
import { RegistrarPagamentoManualModal } from '@/components/RegistrarPagamentoManualModal'
import { EstornarPagamentoModal } from '@/components/EstornarPagamentoModal'
import { DesfazerEstornoModal } from '@/components/DesfazerEstornoModal'
import { isPagamentoAsaas } from '@/services/estornoPagamento'
import { InadimplenciaPanel } from '@/components/InadimplenciaPanel'
import { getInadimplenciaStats, InadimplenciaStatsResult } from '@/services/payments'
import { formatCompetenciaExtenso, formatCompetenciaAbrev } from '@/lib/competencia'

export default function PaymentsPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { perfil, user } = useAuth()
  const isGestorConciliacao = perfil === 'admin' || perfil === 'analista'
  const usuarioNome = user?.nome_completo?.trim() || user?.name?.trim() || user?.email || 'usuário'

  const [payments, setPayments] = useState<Payment[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros e Pesquisa
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [formaFilter, setFormaFilter] = useState('todas')
  const [mesFilter, setMesFilter] = useState('todos')

  // Debounce da pesquisa (300ms) para filtrar a lista em tempo real suavemente
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Membros para selects
  const [membersList, setMembersList] = useState<Member[]>([])

  // Bloco de Inadimplência
  const [inadimplenciaStats, setInadimplenciaStats] = useState<InadimplenciaStatsResult | null>(
    null,
  )
  const [inadimplenciaLoading, setInadimplenciaLoading] = useState(false)
  const [inadimplenciaError, setInadimplenciaError] = useState<string | null>(null)

  // Modais
  const [generateModalOpen, setGenerateModalOpen] = useState(false)
  const [manualPaymentModalOpen, setManualPaymentModalOpen] = useState(false)
  const [estornoPayment, setEstornoPayment] = useState<Payment | null>(null)
  const [desfazerEstornoPayment, setDesfazerEstornoPayment] = useState<Payment | null>(null)
  const [selectedPaymentForManual, setSelectedPaymentForManual] = useState<Payment | null>(null)
  const [viewDocModalOpen, setViewDocModalOpen] = useState(false)
  const [docType, setDocType] = useState<'holerite' | 'boleto' | 'debito' | 'cartao' | 'dinheiro'>(
    'holerite',
  )
  const [selectedPaymentForDoc, setSelectedPaymentForDoc] = useState<Payment | null>(null)

  // Estado Formulário Geração em Lote
  const [batchMes, setBatchMes] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString().substring(0, 7),
  ) // Próximo mês YYYY-MM
  const [batchForma, setBatchForma] = useState<PaymentMethod>('holerite')
  const [batchMemberId, setBatchMemberId] = useState('todos')
  const [isGenerating, setIsGenerating] = useState(false)

  // Fila de pagamentos não conciliados do Asaas
  const [unmatchedList, setUnmatchedList] = useState<UnmatchedAsaasPayment[]>([])
  const [, setUnmatchedLoading] = useState(false)
  const [unmatchedStatusFilter, setUnmatchedStatusFilter] = useState<
    'pendente' | 'todos' | 'conciliado'
  >('pendente')
  const [unmatchedDetailModalOpen, setUnmatchedDetailModalOpen] = useState(false)
  const [selectedUnmatched, setSelectedUnmatched] = useState<UnmatchedAsaasPayment | null>(null)
  const [isConciliating, setIsConciliating] = useState(false)

  // Estado Sincronização Asaas
  const [confirmSyncModalOpen, setConfirmSyncModalOpen] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncDays, setSyncDays] = useState(60)
  const [syncResultModalOpen, setSyncResultModalOpen] = useState(false)
  const [syncResult, setSyncResult] = useState<SyncAsaasResult | null>(null)

  // Estado Reprocessamento da Fila Unmatched
  const [isReprocessing, setIsReprocessing] = useState(false)
  const [reprocessResultModalOpen, setReprocessResultModalOpen] = useState(false)
  const [reprocessResult, setReprocessResult] = useState<ReprocessarUnmatchedResult | null>(null)

  const fetchPaymentsList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getPayments(
        page,
        perPage,
        statusFilter,
        formaFilter,
        mesFilter,
        debouncedSearch,
      )
      setPayments(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar mensalidades',
        description: 'Falha ao buscar registros de pagamentos.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, statusFilter, formaFilter, mesFilter, debouncedSearch, toast])

  const fetchInadimplencia = useCallback(async () => {
    try {
      setInadimplenciaLoading(true)
      setInadimplenciaError(null)
      const data = await getInadimplenciaStats()
      setInadimplenciaStats(data)
    } catch (err: unknown) {
      console.warn('Erro ao carregar estatísticas de inadimplência:', err)
      const errMsg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err && 'message' in err
            ? String((err as { message: unknown }).message)
            : 'Falha ao conectar com o serviço de inadimplência.'
      setInadimplenciaError(errMsg)
    } finally {
      setInadimplenciaLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchPaymentsList()
  }, [fetchPaymentsList])

  useEffect(() => {
    fetchInadimplencia()
  }, [fetchInadimplencia])

  useEffect(() => {
    getAllMembersSimple().then(setMembersList).catch(console.error)
  }, [])

  const fetchUnmatchedList = useCallback(async () => {
    try {
      setUnmatchedLoading(true)
      const res = await getUnmatchedAsaasPayments(1, 50, unmatchedStatusFilter)
      setUnmatchedList(res.items as unknown as UnmatchedAsaasPayment[])
    } catch (err) {
      console.warn('Erro ao carregar pagamentos não conciliados:', err)
    } finally {
      setUnmatchedLoading(false)
    }
  }, [unmatchedStatusFilter])

  useEffect(() => {
    if (isGestorConciliacao) {
      fetchUnmatchedList()
    }
  }, [fetchUnmatchedList, isGestorConciliacao])

  // Realtime com debounce de 1500ms para evitar tempestade de re-fetch quando múltiplos registros mudam
  const paymentsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unmatchedDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useRealtime('payments', () => {
    if (paymentsDebounceRef.current) clearTimeout(paymentsDebounceRef.current)
    paymentsDebounceRef.current = setTimeout(() => {
      fetchPaymentsList()
      fetchInadimplencia()
    }, 1500)
  })

  useRealtime('unmatched_asaas_payments', () => {
    if (!isGestorConciliacao) return
    if (unmatchedDebounceRef.current) clearTimeout(unmatchedDebounceRef.current)
    unmatchedDebounceRef.current = setTimeout(() => {
      fetchUnmatchedList()
    }, 1500)
  })

  useEffect(() => {
    return () => {
      if (paymentsDebounceRef.current) clearTimeout(paymentsDebounceRef.current)
      if (unmatchedDebounceRef.current) clearTimeout(unmatchedDebounceRef.current)
    }
  }, [])

  const handleReprocessarFila = async () => {
    try {
      setIsReprocessing(true)
      const res = await reprocessarFilaUnmatchedAsaas()
      setReprocessResult(res)
      setReprocessResultModalOpen(true)
      toast({
        title: 'Reprocessamento Concluído',
        description: `${res.conciliados_automaticamente} conciliados automaticamente · ${res.continuam_pendentes} continuam pendentes.`,
      })
      fetchUnmatchedList()
      fetchPaymentsList()
      fetchInadimplencia()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro no reprocessamento',
        description: err instanceof Error ? err.message : 'Falha ao reprocessar pendências.',
        variant: 'destructive',
      })
    } finally {
      setIsReprocessing(false)
    }
  }

  const handleOpenSyncConfirm = () => {
    setConfirmSyncModalOpen(true)
  }

  const handleExecuteSync = async () => {
    try {
      setIsSyncing(true)
      const res = await syncAsaasPayments(syncDays)
      setSyncResult(res)
      setConfirmSyncModalOpen(false)
      setSyncResultModalOpen(true)

      toast({
        title: 'Sincronização Concluída',
        description: `${res.total_consultados} consultados · ${res.baixas_aplicadas} baixas aplicadas · ${res.ja_estavam_pagos} já pagos · ${res.na_fila_nao_conciliados} na fila${res.total_erros ? ` · ${res.total_erros} aviso(s) de erro` : ''}.`,
      })

      fetchPaymentsList()
      fetchUnmatchedList()
      fetchInadimplencia()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Falha na Sincronização Asaas',
        description:
          err instanceof Error
            ? err.message
            : 'Erro ao comunicar com o Asaas ou baixar cobranças. Verifique a chave de API.',
        variant: 'destructive',
      })
    } finally {
      setIsSyncing(false)
    }
  }

  const handleGenerateBatch = async () => {
    try {
      setIsGenerating(true)
      const refDate = `${batchMes}-01T00:00:00.000Z`
      const memberParam = batchMemberId === 'todos' ? undefined : batchMemberId

      const res = await generateBatchPayments(refDate, batchForma, memberParam)

      toast({
        title: 'Geração Concluída',
        description: `${res.created} mensalidades criadas com sucesso. (${res.skipped} ignoradas/já existentes ou isentas).`,
      })

      setGenerateModalOpen(false)
      fetchPaymentsList()
      fetchInadimplencia()
    } catch (err: unknown) {
      toast({
        title: 'Erro na geração',
        description: err instanceof Error ? err.message : 'Falha ao gerar cobranças em lote.',
        variant: 'destructive',
      })
    } finally {
      setIsGenerating(false)
    }
  }

  const handleOpenUnmatchedDetail = (item: UnmatchedAsaasPayment) => {
    setSelectedUnmatched(item)
    setUnmatchedDetailModalOpen(true)
  }

  const handleQuickConciliate = async (item: UnmatchedAsaasPayment) => {
    // Se o item já tem member_candidato, concilia em 1 clique direto!
    if (item.member_candidato) {
      try {
        setIsConciliating(true)
        const res = await conciliarAsaasUnmatched({
          unmatched_id: item.id,
          member_id: item.member_candidato,
          mes_referencia: item.due_date || item.payment_date,
        })
        toast({
          title: 'Conciliação Concluída',
          description: res.message || 'Pagamento baixado com sucesso!',
        })
        fetchUnmatchedList()
        fetchPaymentsList()
        fetchInadimplencia()
      } catch (err: unknown) {
        toast({
          title: 'Erro ao conciliar',
          description: err instanceof Error ? err.message : 'Falha ao conciliar cobrança.',
          variant: 'destructive',
        })
      } finally {
        setIsConciliating(false)
      }
    } else {
      // Abre o modal completo para seleção e baixa manual
      handleOpenUnmatchedDetail(item)
    }
  }

  const handleIgnoreUnmatched = async (id: string) => {
    try {
      await ignoreUnmatchedAsaasPayment(id, 'Descartado da fila rápida de conciliação')
      toast({
        title: 'Item arquivado',
        description: 'Pagamento ignorado na fila de conciliação.',
      })
      fetchUnmatchedList()
    } catch (err) {
      toast({
        title: 'Erro ao ignorar',
        description: 'Falha ao atualizar status.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenManualPayment = (payment?: Payment) => {
    setSelectedPaymentForManual(payment || null)
    setManualPaymentModalOpen(true)
  }

  const handleMarkAsPaid = (payment: Payment) => {
    handleOpenManualPayment(payment)
  }

  const handleOpenDoc = (
    payment: Payment,
    type: 'holerite' | 'boleto' | 'debito' | 'cartao' | 'dinheiro',
  ) => {
    setSelectedPaymentForDoc(payment)
    setDocType(type)
    setViewDocModalOpen(true)
  }

  const getOrigemBadge = (p: Payment) => {
    const orig = (p.origem || '').toLowerCase().trim()
    if (orig === 'stripe' || p.stripe_session_id || p.stripe_payment_intent_id) {
      return (
        <span
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200"
          title={p.observacao || 'Stripe Checkout (Cartão de Crédito)'}
        >
          <Zap className="h-2.5 w-2.5 text-purple-600" /> Stripe
        </span>
      )
    }
    if (orig === 'asaas' || p.asaas_payment_id) {
      return (
        <span
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200"
          title={p.observacao || 'Baixa automática Asaas (Pix / Boleto)'}
        >
          Asaas
        </span>
      )
    }
    const isAuto =
      p.operador === 'sistema (automático)' ||
      (p.observacao || '').toLowerCase().includes('automação mensal')
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium border',
          isAuto
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : 'bg-slate-100 text-slate-600 border-slate-200',
        )}
        title={p.operador ? `Operador: ${p.operador} • ${p.observacao || ''}` : p.observacao || ''}
      >
        {isAuto ? 'Automático' : 'Manual-Lote'}
      </span>
    )
  }

  const getStatusBadge = (st: PaymentStatus) => {
    if (st === 'estornado') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-slate-200 text-slate-700">
          <X className="h-3 w-3" /> Estornado
        </span>
      )
    }
    if (st === 'pago') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#2E9E6B]">
          <CheckCircle2 className="h-3 w-3" /> Pago
        </span>
      )
    }
    if (st === 'atrasado') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-red-50 text-[#C0392B]">
          <AlertCircle className="h-3 w-3" /> Atrasado
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-amber-50 text-[#E07B39]">
        <Clock className="h-3 w-3" /> Pendente
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <CreditCard className="h-7 w-7 text-[#2E9E6B]" />
            Gestão de Mensalidades & Cobrança
          </h2>
          <p className="text-sm text-slate-500">
            Emissão em lote, conciliação e visualização de holerites, boletos e débitos em conta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/pagamento"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 h-10 px-4 rounded-md text-xs font-semibold bg-white text-[#0F3A4D] border border-slate-300 hover:bg-slate-50 shadow-xs transition-colors"
          >
            <CreditCard className="h-4 w-4 text-teal-600" />
            Portal Checkout / Pagamento Online
          </a>

          {isGestorConciliacao && (
            <Button
              type="button"
              variant="outline"
              onClick={handleOpenSyncConfirm}
              disabled={isSyncing}
              className="h-10 text-xs font-semibold bg-white text-blue-700 border-blue-300 hover:bg-blue-50 shadow-xs gap-2"
            >
              <RefreshCw className={`h-4 w-4 text-blue-600 ${isSyncing ? 'animate-spin' : ''}`} />
              {isSyncing ? 'Sincronizando...' : 'Sincronizar com Asaas'}
            </Button>
          )}

          <Button
            onClick={() => handleOpenManualPayment()}
            className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-2 h-10 shadow-sm"
          >
            <DollarSign className="h-4 w-4" />
            Baixa Manual (FIFO)
          </Button>

          {isGestorConciliacao && (
            <Button
              onClick={() => setGenerateModalOpen(true)}
              variant="outline"
              className="bg-white text-slate-700 hover:bg-slate-50 gap-2 h-10 shadow-xs border-slate-300"
            >
              <Sparkles className="h-4 w-4 text-emerald-600" />
              Gerar Mensalidades
            </Button>
          )}

          {isGestorConciliacao && (
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate('/mensalidades/duplicados')}
              className="h-10 text-xs font-semibold bg-white text-amber-700 border-amber-300 hover:bg-amber-50 shadow-xs gap-2"
            >
              <CopyX className="h-4 w-4 text-amber-600" />
              Conferência de Duplicados
            </Button>
          )}
        </div>
      </div>

      {/* Painel de Inadimplência com Recortes por Forma de Pagamento e Faixa de Mensalidades em Aberto */}
      <InadimplenciaPanel
        stats={inadimplenciaStats}
        loading={inadimplenciaLoading}
        error={inadimplenciaError}
        onRefresh={fetchInadimplencia}
        onSelectMember={(memberId) => navigate(`/associados/${memberId}`)}
      />

      {/* Warning Box for Isenção & Valor Padrão */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs text-teal-950 flex items-start gap-3 shadow-xs">
          <CheckCircle2 className="h-5 w-5 text-[#2E9E6B] shrink-0 mt-0.5" />
          <div>
            <strong className="font-bold text-teal-900">
              Valor Mensal Individual por Associado:
            </strong>
            <span className="ml-1 text-teal-800">
              A conciliação do Asaas reconhece o valor específico cadastrado para cada associado
              (ex.: padrão R$ 105,00 ou planos com seguro de R$ 156,13, R$ 291,31, etc.) e múltiplos
              de parcelas em aberto.
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-950 flex items-start gap-3 shadow-xs">
          <CheckCircle2 className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <strong className="font-bold text-blue-900">Regra de Isenção Automática:</strong>
            <span className="ml-1 text-blue-800">
              Vínculos funcional, diretoria e isenção adm. possuem isenção estatutária (R$ 0,00) e
              não geram mensalidades de cobrança.
            </span>
          </div>
        </div>
      </div>

      {/* Fila de Pagamentos Asaas Não Conciliados / Pendentes de Baixa (Apenas Admin e Analista) */}
      {isGestorConciliacao && unmatchedList.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/40 p-5 shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-amber-200/80 pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white font-bold text-xs">
                {unmatchedList.filter((u) => u.status === 'pendente').length}
              </span>
              <div>
                <h3 className="font-bold text-sm text-[#0F3A4D] flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                  Fila de Pagamentos do Asaas para Baixa Manual
                </h3>
                <p className="text-xs text-slate-600">
                  Boletos ou Pix recebidos no Asaas criados sem referência cruzada automática. Baixe
                  com 1 clique abaixo:
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={handleReprocessarFila}
                disabled={isReprocessing}
                className="h-8 text-xs bg-white border-amber-300 text-amber-900 hover:bg-amber-100 gap-1.5 shadow-xs"
                title="Reprocessar pendências usando a descrição da cobrança e regras automáticas"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isReprocessing ? 'animate-spin text-amber-600' : 'text-amber-700'}`}
                />
                {isReprocessing ? 'Reprocessando...' : 'Reprocessar Fila'}
              </Button>
              <Select
                value={unmatchedStatusFilter}
                onValueChange={(val) =>
                  setUnmatchedStatusFilter(val as 'pendente' | 'todos' | 'conciliado')
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white w-32 border-amber-300">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pendente">Pendentes</SelectItem>
                  <SelectItem value="conciliado">Conciliados</SelectItem>
                  <SelectItem value="todos">Todos</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-amber-100/70 text-slate-800 font-semibold border-b border-amber-200">
                  <th className="px-3 py-2">ID Cobrança Asaas</th>
                  <th className="px-3 py-2">Pagador (Cliente Asaas)</th>
                  <th className="px-3 py-2">CPF Asaas</th>
                  <th className="px-3 py-2">Valor</th>
                  <th className="px-3 py-2">Forma</th>
                  <th className="px-3 py-2">Data Pgto</th>
                  <th className="px-3 py-2">Candidato / Motivo</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-200/50 bg-white/70">
                {unmatchedList.map((item) => {
                  const isPendente = item.status === 'pendente'
                  const candidateName = item.expand?.member_candidato?.nome
                  return (
                    <tr
                      key={item.id}
                      onClick={() => handleOpenUnmatchedDetail(item)}
                      className="cursor-pointer hover:bg-amber-100/60 transition-colors duration-150 group"
                      title="Toque para abrir detalhes e ações desta cobrança Asaas"
                    >
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                        <span className="font-semibold text-blue-900 group-hover:underline">
                          {item.asaas_payment_id}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {item.customer_name || 'Não informado'}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">
                        {item.customer_cpf || '-'}
                      </td>
                      <td className="px-3 py-2 font-bold font-mono text-[#0F3A4D]">
                        <div>R$ {(item.valor || 0).toFixed(2)}</div>
                        {item.raw_payload &&
                          typeof item.raw_payload === 'object' &&
                          typeof (item.raw_payload as Record<string, unknown>).originalValue ===
                            'number' &&
                          typeof (item.raw_payload as Record<string, unknown>).interestValue ===
                            'number' &&
                          ((item.raw_payload as Record<string, unknown>).interestValue as number) >
                            0 && (
                            <div className="text-[10px] text-amber-700 font-normal">
                              Princ: R${' '}
                              {(
                                (item.raw_payload as Record<string, unknown>)
                                  .originalValue as number
                              ).toFixed(2)}{' '}
                              + Juros
                            </div>
                          )}
                      </td>
                      <td className="px-3 py-2 capitalize text-slate-600">
                        {item.billing_type || 'Boleto'}
                      </td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                        {item.payment_date
                          ? new Date(item.payment_date).toLocaleDateString('pt-BR')
                          : '-'}
                      </td>
                      <td className="px-3 py-2 min-w-[200px] max-w-[320px]">
                        {candidateName ? (
                          <div
                            className="font-semibold text-emerald-800 truncate mb-0.5"
                            title={candidateName}
                          >
                            Associado: {candidateName}
                          </div>
                        ) : null}
                        <div
                          className="text-[11px] text-slate-600 leading-snug line-clamp-3 group-hover:text-slate-900"
                          title={item.motivo || ''}
                        >
                          {item.motivo || 'Aguardando conciliação manual'}
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {item.status === 'conciliado' ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> Conciliado
                          </span>
                        ) : item.status === 'ignorado' ? (
                          <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium bg-slate-200 text-slate-700">
                            Ignorado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800">
                            <Clock className="h-3 w-3" /> Pendente
                          </span>
                        )}
                      </td>
                      <td
                        className="px-3 py-2 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isPendente && (
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              onClick={() => handleOpenUnmatchedDetail(item)}
                              className="h-7 text-xs bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] shadow-xs"
                              title="Abrir detalhes, imprimir boleto ou efetuar baixa manual"
                            >
                              Ver / Ações
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleQuickConciliate(item)}
                              disabled={isConciliating}
                              className="h-7 text-xs bg-[#2E9E6B] text-white hover:bg-[#258257] shadow-xs"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              {item.member_candidato ? 'Baixar 1 Clique' : 'Vincular'}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleIgnoreUnmatched(item.id)}
                              className="h-7 text-xs text-slate-400 hover:text-red-700"
                              title="Ignorar cobrança"
                            >
                              Ignorar
                            </Button>
                          </div>
                        )}
                        {!isPendente && (
                          <div className="flex items-center justify-end gap-2">
                            {item.conciliado_por && (
                              <span className="text-[10px] text-slate-400">
                                Por: {item.conciliado_por}
                              </span>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenUnmatchedDetail(item)}
                              className="h-6 text-[11px] text-slate-600 hover:text-slate-900"
                            >
                              Ver
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Campo de pesquisa por nome ou CPF */}
          <div className="sm:col-span-5">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input
                placeholder="Buscar por nome ou CPF..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 pr-8 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full hover:bg-slate-200/60 transition-colors"
                  title="Limpar busca"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Filtro por Status */}
          <div className="sm:col-span-2">
            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os Status</SelectItem>
                <SelectItem value="pendente">Pendente</SelectItem>
                <SelectItem value="pago">Pago</SelectItem>
                <SelectItem value="atrasado">Atrasado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Filtro por Forma de Cobrança */}
          <div className="sm:col-span-2">
            <Select
              value={formaFilter}
              onValueChange={(val) => {
                setFormaFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Forma de Cobrança" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as Formas</SelectItem>
                <SelectItem value="holerite">Holerite (Folha)</SelectItem>
                <SelectItem value="boleto">Boleto Bancário</SelectItem>
                <SelectItem value="debito">Débito em Conta</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Total de cobranças */}
          <div className="sm:col-span-3 flex items-center justify-start sm:justify-end text-xs text-slate-500 font-medium">
            Total de {totalItems} cobranças registradas
          </div>
        </div>
      </div>

      {/* Table of Payments */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b">
                <th className="px-4 py-3">Associado</th>
                <th className="px-3 py-3">Mês Referência</th>
                <th className="px-3 py-3">Forma Cobrança</th>
                <th className="px-3 py-3">Valor Bruto</th>
                <th className="px-3 py-3">Desconto / Juros</th>
                <th className="px-3 py-3">Valor Líquido</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Data Pagamento</th>
                <th className="px-3 py-3">Origem</th>
                <th className="px-3 py-3 text-right">Ações & Documentos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Carregando cobranças...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Nenhuma cobrança encontrada para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                payments.map((p) => {
                  const valorLiquido = (p.valor || 0) - (p.desconto || 0)
                  const memberName = p.expand?.member?.nome || 'Associado'
                  const memberCpf = p.expand?.member?.cpf || ''

                  const handleRowClick = () => {
                    handleOpenDoc(p, p.forma_cobranca || 'holerite')
                  }

                  return (
                    <tr
                      key={p.id}
                      onClick={handleRowClick}
                      className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150 group"
                    >
                      <td className="px-4 py-3">
                        {p.expand?.member?.id ? (
                          <div onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => navigate(`/associados/${p.expand?.member?.id}`)}
                              className="font-semibold text-[#0F3A4D] hover:underline text-left"
                            >
                              {memberName}
                            </button>
                            {memberCpf && (
                              <div className="text-[11px] text-slate-400 font-mono">
                                CPF: {memberCpf}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-[#1A2B3C]">{memberName}</div>
                            {memberCpf && (
                              <div className="text-[11px] text-slate-400 font-mono">
                                CPF: {memberCpf}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700 capitalize">
                        {p.mes_referencia ? formatCompetenciaExtenso(p.mes_referencia) : '-'}
                      </td>
                      <td className="px-3 py-3 capitalize font-medium text-slate-600">
                        {p.forma_cobranca === 'holerite'
                          ? 'Holerite'
                          : p.forma_cobranca === 'boleto'
                            ? 'Boleto'
                            : p.forma_cobranca === 'cartao'
                              ? 'Cartão (Stripe)'
                              : 'Débito em Conta'}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-700">
                        R$ {p.valor.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-500">
                        {p.desconto && p.desconto > 0 ? (
                          <div className="text-emerald-700">- R$ {p.desconto.toFixed(2)}</div>
                        ) : null}
                        {p.juros_multa && p.juros_multa > 0 ? (
                          <div className="text-amber-700 font-medium">
                            + R$ {p.juros_multa.toFixed(2)} (juros)
                          </div>
                        ) : null}
                        {!p.desconto && !p.juros_multa && <span>R$ 0,00</span>}
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-[#0F3A4D]">
                        R$ {valorLiquido.toFixed(2)}
                        {p.valor_total_pago &&
                        Math.abs(p.valor_total_pago - valorLiquido) > 0.01 ? (
                          <div className="text-[10px] text-slate-400 font-normal">
                            Total Pago: R$ {p.valor_total_pago.toFixed(2)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {getStatusBadge(p.status)}
                          {isGestorConciliacao && p.status === 'estornado' && (
                            <Button
                              size="sm"
                              variant="outline"
                              title="Desfazer estorno (restaura status, data e valor anteriores)"
                              onClick={() => setDesfazerEstornoPayment(p)}
                              className="h-6 px-2 text-[10px] font-semibold text-blue-700 hover:bg-blue-50 border-blue-200"
                            >
                              <Undo2 className="h-3 w-3 mr-0.5" /> Desfazer estorno
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                        {p.data_pagamento
                          ? new Date(p.data_pagamento).toLocaleDateString('pt-BR')
                          : '-'}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{getOrigemBadge(p)}</td>
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {p.status !== 'pago' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleMarkAsPaid(p)}
                              className="h-7 text-[11px] text-emerald-700 hover:bg-emerald-50 border-emerald-200"
                            >
                              Registrar Pagamento
                            </Button>
                          )}

                          {isGestorConciliacao && p.status === 'pago' && (
                            <Button
                              size="sm"
                              variant="outline"
                              title={
                                isPagamentoAsaas(p)
                                  ? 'Estornar baixa do Asaas (confira a cobrança no painel do Asaas)'
                                  : 'Estornar pagamento'
                              }
                              onClick={() => setEstornoPayment(p)}
                              className="h-7 text-[11px] text-red-700 hover:bg-red-50 border-red-200"
                            >
                              Estornar
                            </Button>
                          )}

                          {/* Botões de Visualização do Layout */}
                          {p.forma_cobranca === 'holerite' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenDoc(p, 'holerite')}
                              className="h-7 text-[11px] text-teal-800 hover:bg-teal-50"
                              title="Visualizar layout do Holerite"
                            >
                              <FileText className="h-3.5 w-3.5 mr-1 text-[#2E9E6B]" /> Holerite
                            </Button>
                          )}

                          {p.forma_cobranca === 'boleto' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenDoc(p, 'boleto')}
                              className="h-7 text-[11px] text-teal-800 hover:bg-teal-50"
                              title="Visualizar Boleto Bancário"
                            >
                              <FileText className="h-3.5 w-3.5 mr-1 text-amber-600" /> Boleto
                            </Button>
                          )}

                          {p.forma_cobranca === 'debito' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenDoc(p, 'debito')}
                              className="h-7 text-[11px] text-teal-800 hover:bg-teal-50"
                              title="Visualizar Débito em Conta"
                            >
                              <FileText className="h-3.5 w-3.5 mr-1 text-blue-600" /> Débito
                            </Button>
                          )}

                          {p.forma_cobranca === 'cartao' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenDoc(p, 'cartao')}
                              className="h-7 text-[11px] text-purple-800 hover:bg-purple-50"
                              title="Visualizar Comprovante Stripe"
                            >
                              <CreditCard className="h-3.5 w-3.5 mr-1 text-purple-600" /> Cartão
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Página <strong>{page}</strong> de <strong>{totalPages || 1}</strong>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 text-xs gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 text-xs gap-1"
            >
              Próximo <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Modal: Confirmação de Sincronização com Asaas */}
      <Dialog open={confirmSyncModalOpen} onOpenChange={setConfirmSyncModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-blue-600 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <RefreshCw className="h-5 w-5 text-blue-600" />
              Sincronizar com Asaas
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Rede de segurança para puxar e conciliar pagamentos confirmados diretamente da API do
              Asaas, mesmo se o webhook estiver instável.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-blue-50/80 border border-blue-200 p-3.5 space-y-2 text-slate-700">
              <p className="font-semibold text-blue-900">
                Vou consultar os pagamentos confirmados no Asaas e baixar as mensalidades
                correspondentes. Continuar?
              </p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600">
                <li>Busca cobranças com status Recebido e Confirmado.</li>
                <li>Casa automaticamente por ID de cobrança, referência e CPF do cliente.</li>
                <li>Baixa a mensalidade do mês ou a pendente mais antiga do associado.</li>
                <li>Cobranças não casadas irão para a fila de conferência manual.</li>
                <li>Idempotente: nunca desfaz baixas manuais nem duplica pagamentos.</li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <label className="font-semibold text-slate-700 block">
                Janela de busca recente (dias):
              </label>
              <Select
                value={String(syncDays)}
                onValueChange={(val) => setSyncDays(parseInt(val, 10))}
              >
                <SelectTrigger className="h-9 bg-white text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">Últimos 30 dias</SelectItem>
                  <SelectItem value="60">Últimos 60 dias (Recomendado)</SelectItem>
                  <SelectItem value="90">Últimos 90 dias</SelectItem>
                  <SelectItem value="180">Últimos 180 dias (~6 meses)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button
              variant="outline"
              onClick={() => setConfirmSyncModalOpen(false)}
              disabled={isSyncing}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleExecuteSync}
              disabled={isSyncing}
              className="bg-blue-600 text-white hover:bg-blue-700 gap-2"
            >
              {isSyncing ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Consultando Asaas...
                </>
              ) : (
                'Iniciar Sincronização'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Resumo da Sincronização Concluída */}
      <Dialog open={syncResultModalOpen} onOpenChange={setSyncResultModalOpen}>
        <DialogContent className="max-w-[620px] rounded-xl border-t-4 border-t-emerald-600 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Resultado da Sincronização Asaas
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Resumo da conciliação executada com a API oficial do Asaas.
            </DialogDescription>
          </DialogHeader>

          {syncResult && (
            <div className="space-y-4 py-2 text-xs">
              {/* Cards de Métricas */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-center">
                  <span className="text-[10px] text-slate-500 block uppercase font-medium">
                    Consultados
                  </span>
                  <span className="text-lg font-bold text-slate-800">
                    {syncResult.total_consultados}
                  </span>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-center">
                  <span className="text-[10px] text-emerald-700 block uppercase font-medium">
                    Baixas Aplicadas
                  </span>
                  <span className="text-lg font-bold text-emerald-800">
                    {syncResult.baixas_aplicadas}
                  </span>
                </div>
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-center">
                  <span className="text-[10px] text-blue-700 block uppercase font-medium">
                    Já Estavam Pagos
                  </span>
                  <span className="text-lg font-bold text-blue-800">
                    {syncResult.ja_estavam_pagos}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-center">
                  <span className="text-[10px] text-amber-700 block uppercase font-medium">
                    Não Conciliados
                  </span>
                  <span className="text-lg font-bold text-amber-800">
                    {syncResult.na_fila_nao_conciliados}
                  </span>
                </div>
              </div>

              {/* Informações de Cobranças Agrupadas Automáticas */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-purple-200 bg-purple-50 p-3 text-center">
                  <span className="text-[10px] text-purple-700 block uppercase font-medium">
                    Cobranças Agrupadas Criadas
                  </span>
                  <span className="text-lg font-bold text-purple-800">
                    {syncResult.agrupadas_criadas ?? 0}
                  </span>
                </div>
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-center">
                  <span className="text-[10px] text-rose-700 block uppercase font-medium">
                    Boletos Antigos Cancelados
                  </span>
                  <span className="text-lg font-bold text-rose-800">
                    {syncResult.boletos_cancelados ?? 0}
                  </span>
                </div>
              </div>

              {/* Mensagem explicativa */}
              <div className="rounded-lg bg-slate-100 p-3 text-slate-700 text-[11px] leading-relaxed">
                <strong>Resumo do processamento:</strong> {syncResult.total_consultados} cobranças
                foram avaliadas na API do Asaas. {syncResult.baixas_aplicadas} novas mensalidades
                foram marcadas como pagas com sucesso. {syncResult.ja_estavam_pagos} já estavam
                quitadas anteriormente e foram preservadas.
                {typeof syncResult.agrupadas_criadas === 'number' &&
                  syncResult.agrupadas_criadas > 0 &&
                  ` Foram geradas ${syncResult.agrupadas_criadas} cobrança(s) agrupada(s) de atrasos no Asaas com cancelamento de ${syncResult.boletos_cancelados ?? 0} boleto(s) antigo(s).`}
                {syncResult.na_fila_nao_conciliados > 0 &&
                  ` ${syncResult.na_fila_nao_conciliados} cobrança(s) foram enviadas para a fila de conferência manual.`}
              </div>

              {/* Lista detalhada das baixas aplicadas ou itens da fila */}
              {syncResult.detalhes && syncResult.detalhes.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="font-semibold text-slate-800 text-xs">
                    Detalhes dos Pagamentos Processados ({syncResult.detalhes.length}):
                  </h4>
                  <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 bg-white">
                    {syncResult.detalhes.map((item, idx) => {
                      const isBaixado = item.status === 'baixado'
                      const isAlreadyPaid = item.status === 'already_paid'
                      return (
                        <div
                          key={idx}
                          className="p-2 text-[11px] flex items-center justify-between"
                        >
                          <div className="space-y-0.5 truncate max-w-[340px]">
                            <div className="flex items-center gap-1.5 font-medium text-slate-800 truncate">
                              <span className="font-mono text-[10px] text-slate-500">
                                {item.asaasPaymentId}
                              </span>
                              {item.memberNome && <span>&bull; {item.memberNome}</span>}
                              {item.cliente && !item.memberNome && (
                                <span>&bull; {item.cliente}</span>
                              )}
                            </div>
                            {item.mesReferencia && (
                              <div className="text-[10px] text-slate-400 capitalize">
                                Mês Ref: {formatCompetenciaAbrev(item.mesReferencia)}
                              </div>
                            )}
                            {item.motivo && (
                              <div className="text-[10px] text-amber-700 truncate">
                                {item.motivo}
                              </div>
                            )}
                          </div>
                          <div>
                            {isBaixado && (
                              <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-none text-[10px]">
                                Nova Baixa
                              </Badge>
                            )}
                            {isAlreadyPaid && (
                              <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 border-none text-[10px]">
                                Já Pago
                              </Badge>
                            )}
                            {!isBaixado && !isAlreadyPaid && (
                              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-none text-[10px]">
                                Fila Manual
                              </Badge>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
              onClick={() => setSyncResultModalOpen(false)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Completo: Detalhes da Pendência Asaas & Ações de Conciliação */}
      <UnmatchedAsaasDetailModal
        open={unmatchedDetailModalOpen}
        onOpenChange={setUnmatchedDetailModalOpen}
        item={selectedUnmatched}
        membersList={membersList}
        onSuccess={() => {
          fetchUnmatchedList()
          fetchPaymentsList()
        }}
      />

      {/* Modal: Registro Manual de Pagamento de Mensalidade com FIFO */}
      <RegistrarPagamentoManualModal
        open={manualPaymentModalOpen}
        onOpenChange={setManualPaymentModalOpen}
        membersList={membersList}
        preSelectedPayment={selectedPaymentForManual}
        preSelectedMemberId={
          selectedPaymentForManual?.expand?.member?.id || selectedPaymentForManual?.member
        }
        onSuccess={() => {
          fetchPaymentsList()
          fetchInadimplencia()
        }}
      />

      {/* Modal: Estorno de pagamento pago (motivo obrigatório) */}
      <EstornarPagamentoModal
        open={!!estornoPayment}
        onOpenChange={(open) => {
          if (!open) setEstornoPayment(null)
        }}
        payment={estornoPayment}
        onSuccess={() => {
          fetchPaymentsList()
          fetchInadimplencia()
        }}
      />

      {/* Modal: Desfazer estorno (admin/analista; restaura snapshot do estorno) */}
      <DesfazerEstornoModal
        payment={desfazerEstornoPayment}
        usuarioNome={usuarioNome}
        open={!!desfazerEstornoPayment}
        onClose={() => setDesfazerEstornoPayment(null)}
        onSucesso={() => {
          fetchPaymentsList()
          fetchInadimplencia()
        }}
      />

      {/* Modal: Gerar Mensalidades em Lote */}
      <Dialog open={generateModalOpen} onOpenChange={setGenerateModalOpen}>
        <DialogContent className="max-w-[550px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-[#0F3A4D]">
              Gerar Cobranças de Mensalidades
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Gere os lançamentos para um associado específico ou para todos os associados
              contribuintes elegíveis.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Associado(s) Contemplado(s)
              </label>
              <Select value={batchMemberId} onValueChange={setBatchMemberId}>
                <SelectTrigger className="h-9 bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  <SelectItem value="todos">
                    Todos os Associados Elegíveis (Exceto Isentos)
                  </SelectItem>
                  {membersList
                    .filter((m) => m.vinculo === 'associado')
                    .map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.nome} (R$ {(m.valormensal || 0).toFixed(2)})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Mês de Referência (YYYY-MM)
              </label>
              <Input
                type="month"
                value={batchMes}
                onChange={(e) => setBatchMes(e.target.value)}
                className="h-9 bg-white"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">
                Forma de Cobrança Fallback (caso não definida no associado)
              </label>
              <Select
                value={batchForma}
                onValueChange={(val) => setBatchForma(val as PaymentMethod)}
              >
                <SelectTrigger className="h-9 bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="holerite">Holerite (Desconto em Folha)</SelectItem>
                  <SelectItem value="boleto">Boleto Bancário</SelectItem>
                  <SelectItem value="debito">Débito em Conta</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-slate-500 mt-1">
                O sistema usa prioritariamente a forma de desconto cadastrada em cada associado
                (Holerite, Débito ou Boleto).
              </p>
            </div>

            <div className="rounded-lg bg-teal-50 p-3 text-[11px] text-teal-800 border border-teal-200">
              <strong>Atenção:</strong> A forma de cobrança é herdada automaticamente do cadastro de
              cada associado. Cobranças já geradas para o mesmo mês e associado não serão
              duplicadas. Membros com vínculo funcionário, diretoria ou isenção adm. são ignorados
              automaticamente por isenção de mensalidade.
            </div>
          </div>

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button variant="outline" onClick={() => setGenerateModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleGenerateBatch}
              disabled={isGenerating}
              className="bg-[#2E9E6B] text-white hover:bg-[#258257]"
            >
              {isGenerating ? 'Processando Lote...' : 'Confirmar e Gerar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Visualizar Layout do Documento (Holerite / Boleto / Débito) */}
      <Dialog open={viewDocModalOpen} onOpenChange={setViewDocModalOpen}>
        <DialogContent className="max-w-[650px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-[#0F3A4D]">
              <Printer className="h-5 w-5 text-[#2E9E6B]" />
              {docType === 'holerite' && 'Layout de Desconto em Holerite'}
              {docType === 'boleto' && 'Visualização do Boleto de Mensalidade'}
              {docType === 'debito' && 'Layout de Arquivo de Remessa / Débito em Conta'}
              {docType === 'cartao' && 'Comprovante / Dados da Cobrança em Cartão (Stripe)'}
            </DialogTitle>
          </DialogHeader>

          {selectedPaymentForDoc && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-5 text-xs space-y-4">
              <div className="border-b pb-3 flex justify-between items-start">
                <div>
                  <h4 className="font-bold text-sm text-[#0F3A4D]">SACCAMPEC - ASSOCIAÇÃO</h4>
                  <p className="text-slate-500">CNPJ: 12.345.678/0001-90 &bull; São Paulo - SP</p>
                </div>
                <Badge variant="outline" className="uppercase font-semibold">
                  {docType}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 block">Associado:</span>
                  <span className="font-bold text-slate-800">
                    {selectedPaymentForDoc.expand?.member?.nome || 'Associado'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">CPF:</span>
                  <span className="font-mono text-slate-800">
                    {selectedPaymentForDoc.expand?.member?.cpf || '-'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Mês Referência:</span>
                  <span className="font-semibold text-slate-800 capitalize">
                    {formatCompetenciaExtenso(selectedPaymentForDoc.mes_referencia)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Valor a Cobrar:</span>
                  <span className="text-base font-bold text-[#0F3A4D]">
                    R${' '}
                    {(
                      (selectedPaymentForDoc.valor || 0) - (selectedPaymentForDoc.desconto || 0)
                    ).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Operador / Emissor:</span>
                  <span className="font-medium text-slate-700">
                    {selectedPaymentForDoc.operador || 'Sistema'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Origem / Status:</span>
                  <span className="font-medium text-slate-700 capitalize">
                    {selectedPaymentForDoc.origem || 'Lote'} ({selectedPaymentForDoc.status})
                  </span>
                </div>
              </div>
              {/* Informações específicas conforme tipo */}
              {docType === 'holerite' && (
                <div className="rounded border border-dashed border-teal-300 bg-teal-50/60 p-3 font-mono text-[11px] text-teal-950">
                  <div>RUBRICA: 9021 - MENSALIDADE ASSOCIATIVA</div>
                  <div>VALOR DO DESCONTO: R$ {selectedPaymentForDoc.valor.toFixed(2)}</div>
                  <div>
                    CÓDIGO DE CONTROLE DO CONSIGNATÁRIO:{' '}
                    {selectedPaymentForDoc.expand?.member?.NumCtrlConsigrio || 'SC-48529'}
                  </div>
                </div>
              )}

              {docType === 'boleto' && (
                <div className="space-y-2 border-t pt-2">
                  <div className="text-[11px] font-mono text-slate-600 bg-slate-200/60 p-2 rounded text-center tracking-wider">
                    23793.38128 60000.000004 01000.000000 8 98760000008500
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Beneficiário: Associação SACCAMPEC</span>
                    <span>Vencimento: 10 do mês subsequente</span>
                  </div>
                </div>
              )}

              {docType === 'debito' && (
                <div className="rounded border bg-blue-50/60 p-3 font-mono text-[11px] text-blue-950 space-y-1">
                  <div>BANCO: {selectedPaymentForDoc.expand?.member?.banco || '341'}</div>
                  <div>AGÊNCIA: {selectedPaymentForDoc.expand?.member?.agencia || '0456'}</div>
                  <div>
                    CONTA CORRENTE: {selectedPaymentForDoc.expand?.member?.conta || '12398'}
                  </div>
                  <div>REGISTRO DE REMESSA FEBRABAN: GERADO</div>
                </div>
              )}

              {docType === 'cartao' && (
                <div className="rounded border bg-purple-50/60 p-3 font-mono text-[11px] text-purple-950 space-y-1">
                  <div>OPERADORA: STRIPE CHECKOUT (CARTÃO DE CRÉDITO)</div>
                  <div>
                    SESSÃO STRIPE: {selectedPaymentForDoc.stripe_session_id || 'Checkout Online'}
                  </div>
                  {selectedPaymentForDoc.stripe_payment_intent_id && (
                    <div>PAYMENT INTENT: {selectedPaymentForDoc.stripe_payment_intent_id}</div>
                  )}
                  <div>
                    OBSERVAÇÃO:{' '}
                    {selectedPaymentForDoc.observacao || 'Baixa automática Stripe Checkout'}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="pt-2">
            <Button variant="outline" onClick={() => setViewDocModalOpen(false)}>
              Fechar
            </Button>
            <Button
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2"
              onClick={() => {
                window.print()
              }}
            >
              <Printer className="h-4 w-4" /> Imprimir Documento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
