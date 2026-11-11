import React, { useState, useEffect } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Printer,
  UserCheck,
  XCircle,
  HelpCircle,
  ArrowRight,
  ShieldCheck,
  Calendar,
  DollarSign,
  CreditCard,
  Hash,
  Mail,
  User,
  Info,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { formatCpf } from '@/lib/cpf'
import { Member, Payment, UnmatchedAsaasPayment } from '@/types/association'
import { formatCompetenciaAbrev } from '@/lib/competencia'
import { conciliarAsaasUnmatched, ignoreUnmatchedAsaasPayment } from '@/services/payments'
import pb from '@/lib/pocketbase/client'

interface UnmatchedAsaasDetailModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: UnmatchedAsaasPayment | null
  membersList: Member[]
  onSuccess: () => void
}

export function UnmatchedAsaasDetailModal({
  open,
  onOpenChange,
  item,
  membersList,
  onSuccess,
}: UnmatchedAsaasDetailModalProps) {
  const { toast } = useToast()

  // Submodais / Modos de Ação
  const [actionType, setActionType] = useState<
    'view' | 'baixa_manual' | 'marcar_conciliado' | 'ignorar'
  >('view')

  // Estado para Baixa Manual
  const [selectedMemberId, setSelectedMemberId] = useState<string>('')
  const [memberPayments, setMemberPayments] = useState<Payment[]>([])
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>('auto')
  const [manualReferenceMonth, setManualReferenceMonth] = useState<string>('')
  const [manualJustificativa, setManualJustificativa] = useState<string>('')
  const [manualJurosMulta, setManualJurosMulta] = useState<string>('')
  const [loadingPayments, setLoadingPayments] = useState<boolean>(false)

  // Estado para Marcar como Conciliado sem duplicar
  const [conciliadoJustificativa, setConciliadoJustificativa] = useState<string>('')

  // Estado para Ignorar / Descartar
  const [motivoIgnorado, setMotivoIgnorado] = useState<string>('')

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  // Resetar estados quando abrir com um novo item
  useEffect(() => {
    if (item && open) {
      setActionType('view')
      const initialMemberId = item.member_candidato || item.expand?.member_candidato?.id || ''
      setSelectedMemberId(initialMemberId)
      setSelectedPaymentId('auto')
      setManualReferenceMonth(item.due_date || item.payment_date || '')
      setManualJustificativa('')

      // Pré-preenche juros/multa a partir do raw_payload se disponível
      const rPayload = (item.raw_payload || {}) as Record<string, unknown>
      let initialJuros = ''
      if (typeof rPayload.interestValue === 'number' && rPayload.interestValue > 0) {
        initialJuros = rPayload.interestValue.toFixed(2)
      } else if (
        typeof rPayload.originalValue === 'number' &&
        item.valor &&
        item.valor > rPayload.originalValue
      ) {
        initialJuros = (item.valor - rPayload.originalValue).toFixed(2)
      }
      setManualJurosMulta(initialJuros)

      setConciliadoJustificativa(
        'Mensalidade já quitada anteriormente no sistema (sem duplicidade).',
      )
      setMotivoIgnorado('')
    }
  }, [item, open])

  // Carregar mensalidades do associado quando selectedMemberId mudar no modo baixa_manual
  useEffect(() => {
    if (!selectedMemberId || actionType !== 'baixa_manual') {
      setMemberPayments([])
      return
    }

    let isMounted = true
    setLoadingPayments(true)
    pb.collection('payments')
      .getFullList<Payment>({
        filter: `member = '${selectedMemberId}' && duplicado != true`,
        sort: '-mes_referencia',
      })
      .then((records) => {
        if (isMounted) {
          setMemberPayments(records)
        }
      })
      .catch((err) => {
        console.warn('Erro ao buscar mensalidades do membro:', err)
      })
      .finally(() => {
        if (isMounted) setLoadingPayments(false)
      })

    return () => {
      isMounted = false
    }
  }, [selectedMemberId, actionType])

  if (!item) return null

  // Extrai o bankSlipUrl seguro de dentro do raw_payload
  const rawPayload = (item.raw_payload || {}) as Record<string, unknown>
  const bankSlipUrl =
    typeof rawPayload.bankSlipUrl === 'string' && rawPayload.bankSlipUrl.startsWith('http')
      ? rawPayload.bankSlipUrl
      : typeof rawPayload.invoiceUrl === 'string' && rawPayload.invoiceUrl.startsWith('http')
        ? rawPayload.invoiceUrl
        : null

  const candidateMember =
    item.expand?.member_candidato ||
    membersList.find((m) => m.id === item.member_candidato || m.cpf === item.customer_cpf)

  // Desmembramento de valores a partir do raw_payload
  const originalValuePayload =
    typeof rawPayload.originalValue === 'number'
      ? rawPayload.originalValue
      : typeof rawPayload.originalValue === 'string'
        ? parseFloat(rawPayload.originalValue)
        : null
  const interestValuePayload =
    typeof rawPayload.interestValue === 'number'
      ? rawPayload.interestValue
      : typeof rawPayload.interestValue === 'string'
        ? parseFloat(rawPayload.interestValue)
        : null

  const displayPrincipal =
    originalValuePayload !== null && !isNaN(originalValuePayload) && originalValuePayload > 0
      ? originalValuePayload
      : item.valor || 0
  const displayEncargos =
    interestValuePayload !== null && !isNaN(interestValuePayload) && interestValuePayload >= 0
      ? interestValuePayload
      : (item.valor || 0) > displayPrincipal
        ? (item.valor || 0) - displayPrincipal
        : 0

  // Identifica se o motivo atual é de mensalidade já paga
  const motivoIsAlreadyPaid = (item.motivo || '').toLowerCase().includes('já está paga')

  // Ação 1: Imprimir / Abrir Boleto Oficial do Asaas
  const handleOpenBankSlip = () => {
    if (!bankSlipUrl) {
      toast({
        title: 'Boleto não disponível',
        description: 'Esta cobrança não possui link de boleto (ex.: pagamento feito via PIX).',
        variant: 'destructive',
      })
      return
    }
    // URLs públicas externas do Asaas podem ser abertas diretamente via window.open
    window.open(bankSlipUrl, '_blank', 'noopener,noreferrer')
  }

  // Ação 2: Marcar como Conciliado (Sem duplicar baixa)
  const handleConfirmMarcarConciliado = async () => {
    try {
      setIsSubmitting(true)
      const res = await conciliarAsaasUnmatched({
        unmatched_id: item.id,
        member_id: candidateMember?.id || item.member_candidato || undefined,
        apenas_marcar_conciliado: true,
        justificativa: conciliadoJustificativa.trim(),
      })
      toast({
        title: 'Conciliado com Sucesso',
        description: res.message || 'Registro marcado como conciliado sem duplicar baixa.',
      })
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao conciliar',
        description: err instanceof Error ? err.message : 'Falha ao conciliar pagamento.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Ação 3: Aplicar Baixa Manual (Selecionando associado e mensalidade se divergente)
  const handleConfirmBaixaManual = async () => {
    const finalMemberId = selectedMemberId || candidateMember?.id
    if (!finalMemberId) {
      toast({
        title: 'Selecione um Associado',
        description: 'É necessário indicar o associado para dar baixa na mensalidade.',
        variant: 'destructive',
      })
      return
    }

    try {
      setIsSubmitting(true)
      const params: {
        unmatched_id: string
        member_id: string
        payment_id?: string
        mes_referencia?: string
        justificativa?: string
        juros_multa?: number
      } = {
        unmatched_id: item.id,
        member_id: finalMemberId,
        justificativa: manualJustificativa.trim() || undefined,
      }

      if (manualJurosMulta && !isNaN(parseFloat(manualJurosMulta))) {
        params.juros_multa = Math.max(0, parseFloat(manualJurosMulta))
      }

      if (selectedPaymentId && selectedPaymentId !== 'auto') {
        params.payment_id = selectedPaymentId
      } else if (manualReferenceMonth) {
        params.mes_referencia = manualReferenceMonth
      }

      const res = await conciliarAsaasUnmatched(params)
      toast({
        title: 'Baixa Manual Concluída',
        description: res.message || 'Mensalidade baixada e conciliada com sucesso!',
      })
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro na baixa manual',
        description: err instanceof Error ? err.message : 'Falha ao processar conciliação.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Ação 4: Marcar como Ignorado com Motivo
  const handleConfirmIgnorar = async () => {
    try {
      setIsSubmitting(true)
      const res = await ignoreUnmatchedAsaasPayment(item.id, motivoIgnorado.trim())
      toast({
        title: 'Item Descartado',
        description: res.message || 'Cobrança descartada da fila com sucesso!',
      })
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao descartar',
        description: err instanceof Error ? err.message : 'Falha ao descartar item da fila.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[720px] max-h-[90vh] overflow-y-auto rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader className="border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-[#2E9E6B]" />
              Detalhes da Pendência Asaas
            </DialogTitle>
            <div className="flex items-center gap-2">
              {item.status === 'conciliado' ? (
                <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-none text-xs gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Conciliado
                </Badge>
              ) : item.status === 'ignorado' ? (
                <Badge className="bg-slate-200 text-slate-700 hover:bg-slate-200 border-none text-xs">
                  Ignorado
                </Badge>
              ) : (
                <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-none text-xs gap-1">
                  <Clock className="h-3 w-3" /> Pendente de Conciliação
                </Badge>
              )}
            </div>
          </div>
          <DialogDescription className="text-xs text-slate-500">
            Cobrança recebida via Asaas que necessita de conferência e ação manual do operador.
          </DialogDescription>
        </DialogHeader>

        {/* ============================================================== */}
        {/* MODO 1: VISÃO GERAL COMPLETA (VIEW) */}
        {/* ============================================================== */}
        {actionType === 'view' && (
          <div className="space-y-4 py-2 text-xs">
            {/* Box Motivo Completo em Destaque */}
            <div className="rounded-lg border border-amber-300 bg-amber-50/90 p-3.5 space-y-1.5 shadow-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-900 text-xs uppercase tracking-wide">
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
                Motivo da Pendência de Conciliação
              </div>
              <p className="text-xs text-amber-950 font-medium leading-relaxed whitespace-pre-wrap pl-5">
                {item.motivo || 'Nenhum motivo detalhado informado pelo webhook/sincronizador.'}
              </p>
            </div>

            {/* Grid com Dados do Pagamento e Pagador */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Card Dados da Cobrança Asaas */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <h4 className="font-semibold text-slate-800 text-xs flex items-center gap-1.5 border-b pb-1.5">
                  <CreditCard className="h-3.5 w-3.5 text-blue-600" />
                  Dados da Cobrança Asaas
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">ID da Cobrança:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {item.asaas_payment_id}
                    </span>
                  </div>
                  {item.description && (
                    <div className="rounded bg-sky-50 border border-sky-200 p-2 text-[11px] text-sky-950">
                      <span className="font-bold text-sky-900 block">
                        Descrição Asaas (Competência):
                      </span>
                      <span className="font-medium">{item.description}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Valor Pago:</span>
                    <span className="font-mono font-bold text-sm text-[#0F3A4D]">
                      R$ {(item.valor || 0).toFixed(2)}
                    </span>
                  </div>
                  {displayEncargos > 0.009 && (
                    <div className="rounded bg-amber-50 p-1.5 text-[11px] text-amber-900 border border-amber-200">
                      <strong>Desmembramento Asaas:</strong>
                      <div className="flex justify-between mt-0.5">
                        <span>Principal:</span>
                        <span className="font-mono font-bold">
                          R$ {displayPrincipal.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Juros/Multa:</span>
                        <span className="font-mono font-bold text-amber-800">
                          R$ {displayEncargos.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Forma de Pagamento:</span>
                    <span className="capitalize font-semibold text-slate-700">
                      {item.billing_type || 'Boleto'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Data do Pagamento:</span>
                    <span className="font-semibold text-slate-700">
                      {item.payment_date
                        ? new Date(item.payment_date).toLocaleDateString('pt-BR')
                        : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Data de Vencimento:</span>
                    <span className="text-slate-600">
                      {item.due_date ? new Date(item.due_date).toLocaleDateString('pt-BR') : '-'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Evento / Status Asaas:</span>
                    <span className="font-mono text-[11px] text-slate-700">
                      {item.event || 'CONFIRMED'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card Dados do Pagador / Cliente Asaas */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <h4 className="font-semibold text-slate-800 text-xs flex items-center gap-1.5 border-b pb-1.5">
                  <User className="h-3.5 w-3.5 text-teal-600" />
                  Dados do Cliente no Asaas
                </h4>
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Nome Pagador:</span>
                    <span className="font-semibold text-slate-800 text-right truncate max-w-[200px]">
                      {item.customer_name || 'Não informado'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">CPF informado:</span>
                    <span className="font-mono text-slate-800">
                      {item.customer_cpf ? formatCpf(item.customer_cpf) : 'Não informado'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">E-mail Asaas:</span>
                    <span className="text-slate-700 text-right truncate max-w-[200px]">
                      {item.customer_email || 'Não informado'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">ID Cliente Asaas:</span>
                    <span className="font-mono text-[11px] text-slate-600">
                      {item.asaas_customer_id || '-'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Associado Identificado pelo Sistema */}
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3.5 space-y-2">
              <h4 className="font-semibold text-teal-950 text-xs flex items-center justify-between border-b border-teal-200 pb-1.5">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Associado Identificado pelo Sistema
                </span>
                {candidateMember ? (
                  <Badge
                    variant="outline"
                    className="bg-emerald-100/80 text-emerald-900 border-emerald-300 text-[10px]"
                  >
                    Localizado
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-slate-200 text-slate-700 text-[10px]">
                    Não Localizado Automaticamente
                  </Badge>
                )}
              </h4>

              {candidateMember ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <div>
                    <span className="text-slate-500 block">Nome do Associado:</span>
                    <span className="font-bold text-slate-900">{candidateMember.nome}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">CPF Cadastrado:</span>
                    <span className="font-mono text-slate-800">
                      {candidateMember.cpf ? formatCpf(candidateMember.cpf) : '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Valor Mensal Previsto:</span>
                    <span className="font-mono font-bold text-teal-800">
                      R$ {(candidateMember.valormensal || 105).toFixed(2)}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-600 italic">
                  O CPF informado no Asaas não foi encontrado na base de membros ativos. Na baixa
                  manual você poderá selecionar o associado correspondente.
                </p>
              )}
            </div>

            {/* Auditoria / Histórico se já conciliado ou ignorado */}
            {(item.conciliado_por || item.data_conciliacao) && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 flex items-center justify-between">
                <span>
                  <strong>Operador / Histórico:</strong> {item.conciliado_por || 'Sistema'}
                </span>
                {item.data_conciliacao && (
                  <span>
                    <strong>Data da Ação:</strong>{' '}
                    {new Date(item.data_conciliacao).toLocaleString('pt-BR')}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* MODO 2: CONFIRMAR MARCAR COMO CONCILIADO (SEM DUPLICAR BAIXA) */}
        {/* ============================================================== */}
        {actionType === 'marcar_conciliado' && (
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 space-y-2 text-emerald-950">
              <h4 className="font-bold text-sm flex items-center gap-2 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Marcar como Conciliado (Sem Duplicar Baixa)
              </h4>
              <p className="text-xs leading-relaxed">
                Utilize esta opção quando a mensalidade do associado já tiver sido baixada
                anteriormente (no sistema ou em lote) e este registro na fila for apenas um reflexo
                da cobrança recebida.
              </p>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-emerald-900 font-medium">
                <li>
                  O registro sairá da fila de pendências e ficará com status &quot;Conciliado&quot;.
                </li>
                <li>Nenhuma nova mensalidade nem baixa duplicada será gerada.</li>
                <li>O histórico registrará seu usuário como operador da conciliação.</li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Justificativa / Observação da Conciliação:
              </Label>
              <Textarea
                rows={3}
                value={conciliadoJustificativa}
                onChange={(e) => setConciliadoJustificativa(e.target.value)}
                placeholder="Ex.: Mensalidade de 2026-10 já quitada em 09/10 sem pendências."
                className="text-xs bg-white"
              />
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* MODO 3: APLICAR BAIXA MANUAL COM SELEÇÃO DE MENSALIDADE */}
        {/* ============================================================== */}
        {actionType === 'baixa_manual' && (
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-blue-50/80 border border-blue-200 p-3.5 space-y-2 text-slate-800">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-blue-950 flex items-center gap-1.5">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  Aplicação de Baixa Manual com Auditoria
                </h4>
                <span className="font-mono font-bold text-blue-900">
                  Valor Pago: R$ {(item.valor || 0).toFixed(2)}
                </span>
              </div>
              {displayEncargos > 0.009 && (
                <div className="text-[11px] font-medium text-blue-800">
                  Desmembramento detectado: Principal R$ {displayPrincipal.toFixed(2)} + Encargos R${' '}
                  {displayEncargos.toFixed(2)}
                </div>
              )}
              <p className="text-xs text-slate-600 leading-relaxed">
                Selecione qual mensalidade em aberto este pagamento do Asaas deve quitar. O sistema
                manterá o valor da mensalidade como principal, gravará os encargos no campo próprio,
                atualizará o status para &quot;pago&quot; e registrará o operador.
              </p>
            </div>
            {/* Seleção do Associado */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Associado Correspondente:
              </Label>
              <Select value={selectedMemberId} onValueChange={setSelectedMemberId}>
                <SelectTrigger className="h-9 bg-white text-xs">
                  <SelectValue placeholder="Selecione o associado..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {membersList
                    .filter((m) => m.vinculo === 'associado')
                    .map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.nome} — CPF: {m.cpf ? formatCpf(m.cpf) : 'sem CPF'} (R${' '}
                        {(m.valormensal || 105).toFixed(2)})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* Seleção da Mensalidade de Destino */}
            {selectedMemberId && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                  <span>Mensalidade a ser Quitada:</span>
                  {loadingPayments && (
                    <span className="text-[10px] text-slate-400">Carregando mensalidades...</span>
                  )}
                </Label>
                <Select value={selectedPaymentId} onValueChange={setSelectedPaymentId}>
                  <SelectTrigger className="h-9 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="auto">
                      ⭐ Automático: Baixar a mensalidade pendente mais antiga ou do mês
                    </SelectItem>
                    {memberPayments.map((p) => {
                      const refStr = p.mes_referencia
                        ? formatCompetenciaAbrev(p.mes_referencia)
                        : 'Mês s/ ref'
                      return (
                        <SelectItem key={p.id} value={p.id}>
                          Mês: {refStr} — R$ {p.valor.toFixed(2)} — Status: {p.status.toUpperCase()}
                          {p.status === 'pago' ? ' (Já Pago)' : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-slate-500">
                  Caso o associado não tenha nenhuma mensalidade criada, o sistema gerará
                  automaticamente o lançamento e efetuará a baixa.
                </p>
              </div>
            )}

            {/* Campo de Juros / Multa */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                <span>Encargos (Juros e Multa) a Gravar (R$):</span>
                {displayEncargos > 0 && (
                  <span className="text-[10px] text-amber-700 font-normal">
                    Detectado da cobrança Asaas: R$ {displayEncargos.toFixed(2)}
                  </span>
                )}
              </Label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={manualJurosMulta}
                onChange={(e) => setManualJurosMulta(e.target.value)}
                placeholder="0.00"
                className="h-9 w-full rounded-md border border-input bg-white px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
              <p className="text-[11px] text-slate-500">
                Este valor será gravado no campo próprio de juros/multa da mensalidade, mantendo o
                valor da mensalidade como principal.
              </p>
            </div>

            {/* Justificativa da Baixa Manual */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Observação / Justificativa da Baixa Manual (Opcional):
              </Label>
              <Textarea
                rows={2}
                value={manualJustificativa}
                onChange={(e) => setManualJustificativa(e.target.value)}
                placeholder="Ex.: Valor divergente autorizado; quitação manual conferida no extrato Asaas."
                className="text-xs bg-white"
              />
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* MODO 4: MARCAR COMO IGNORADO / DESCARTAR */}
        {/* ============================================================== */}
        {actionType === 'ignorar' && (
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-red-50 border border-red-200 p-4 space-y-2 text-red-950">
              <h4 className="font-bold text-sm flex items-center gap-2 text-red-900">
                <XCircle className="h-5 w-5 text-red-600" />
                Descartar Cobrança da Fila
              </h4>
              <p className="text-xs leading-relaxed">
                Esta ação arquivará a cobrança sem efetuar baixa em nenhuma mensalidade. O item
                sairá da fila de pendências e ficará com status &quot;Ignorado&quot;.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Motivo do Descarte <span className="text-red-500">*</span>:
              </Label>
              <Textarea
                rows={3}
                value={motivoIgnorado}
                onChange={(e) => setMotivoIgnorado(e.target.value)}
                placeholder="Informe o motivo pelo qual este pagamento não deve dar baixa (ex.: pagamento em duplicidade devolvido, cobrança de terceiro não associado, etc.)."
                className="text-xs bg-white"
              />
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* FOOTER COM AÇÕES */}
        {/* ============================================================== */}
        <DialogFooter className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2">
          {actionType === 'view' ? (
            <>
              {/* Esquerda: Imprimir Boleto */}
              <div className="flex items-center gap-2">
                {bankSlipUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleOpenBankSlip}
                    className="h-9 text-xs font-semibold bg-white text-blue-700 border-blue-300 hover:bg-blue-50 gap-1.5 shadow-xs"
                    title="Abre o PDF oficial do boleto gerado no Asaas"
                  >
                    <Printer className="h-4 w-4 text-blue-600" />
                    Imprimir Boleto Oficial
                  </Button>
                ) : (
                  <span className="text-[11px] text-slate-400 italic">
                    (Sem boleto Asaas — {item.billing_type || 'PIX'})
                  </span>
                )}
              </div>

              {/* Direita: Ações de Conciliação */}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => onOpenChange(false)}
                  className="h-9 text-xs"
                >
                  Fechar
                </Button>

                {item.status === 'pendente' && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setActionType('ignorar')}
                      className="h-9 text-xs text-slate-600 hover:text-red-700 hover:bg-red-50 border-slate-300"
                    >
                      <XCircle className="h-3.5 w-3.5 mr-1" />
                      Marcar como Ignorado
                    </Button>

                    {motivoIsAlreadyPaid && (
                      <Button
                        type="button"
                        onClick={() => setActionType('marcar_conciliado')}
                        className="h-9 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                        title="Mensalidade já está paga: apenas arquiva como conciliado sem gerar baixa duplicada"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                        Marcar como Conciliado
                      </Button>
                    )}

                    <Button
                      type="button"
                      onClick={() => setActionType('baixa_manual')}
                      className="h-9 text-xs bg-[#2E9E6B] text-white hover:bg-[#258257] shadow-xs"
                    >
                      <UserCheck className="h-3.5 w-3.5 mr-1" />
                      Aplicar Baixa Manual
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Botão Voltar para a visualização */}
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setActionType('view')}
                className="h-9 text-xs"
              >
                Voltar aos Detalhes
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={isSubmitting}
                  onClick={() => onOpenChange(false)}
                  className="h-9 text-xs"
                >
                  Cancelar
                </Button>

                {actionType === 'marcar_conciliado' && (
                  <Button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleConfirmMarcarConciliado}
                    className="h-9 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                  >
                    {isSubmitting ? 'Salvando...' : 'Confirmar Conciliação (Sem Duplicar)'}
                  </Button>
                )}

                {actionType === 'baixa_manual' && (
                  <Button
                    type="button"
                    disabled={isSubmitting || !selectedMemberId}
                    onClick={handleConfirmBaixaManual}
                    className="h-9 text-xs bg-[#2E9E6B] text-white hover:bg-[#258257] shadow-xs"
                  >
                    {isSubmitting ? 'Processando Baixa...' : 'Confirmar e Baixar Mensalidade'}
                  </Button>
                )}

                {actionType === 'ignorar' && (
                  <Button
                    type="button"
                    disabled={isSubmitting || !motivoIgnorado.trim()}
                    onClick={handleConfirmIgnorar}
                    className="h-9 text-xs bg-red-600 hover:bg-red-700 text-white shadow-xs"
                  >
                    {isSubmitting ? 'Descartando...' : 'Confirmar Descarte'}
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
