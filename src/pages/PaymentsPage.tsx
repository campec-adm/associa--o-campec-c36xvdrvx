import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CreditCard,
  PlusCircle,
  FileText,
  DollarSign,
  Download,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Printer,
  Sparkles,
  Zap,
} from 'lucide-react'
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
import {
  getPayments,
  updatePayment,
  createPayment,
  generateBatchPayments,
} from '@/services/payments'
import { getAllMembersSimple } from '@/services/members'
import { Payment, Member, PaymentStatus, PaymentMethod } from '@/types/association'
import { useRealtime } from '@/hooks/use-realtime'

export default function PaymentsPage() {
  const navigate = useNavigate()
  const { toast } = useToast()

  const [payments, setPayments] = useState<Payment[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [statusFilter, setStatusFilter] = useState('todos')
  const [formaFilter, setFormaFilter] = useState('todas')
  const [mesFilter, setMesFilter] = useState('todos')

  // Membros para selects
  const [membersList, setMembersList] = useState<Member[]>([])

  // Modais
  const [generateModalOpen, setGenerateModalOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [viewDocModalOpen, setViewDocModalOpen] = useState(false)
  const [docType, setDocType] = useState<'holerite' | 'boleto' | 'debito' | 'cartao'>('holerite')
  const [selectedPaymentForDoc, setSelectedPaymentForDoc] = useState<Payment | null>(null)

  // Estado Formulário Geração em Lote
  const [batchMes, setBatchMes] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString().substring(0, 7),
  ) // Próximo mês YYYY-MM
  const [batchForma, setBatchForma] = useState<PaymentMethod>('holerite')
  const [batchMemberId, setBatchMemberId] = useState('todos')
  const [isGenerating, setIsGenerating] = useState(false)

  // Estado Registro Pagamento individual
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null)

  const fetchPaymentsList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getPayments(page, perPage, statusFilter, formaFilter, mesFilter)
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
  }, [page, perPage, statusFilter, formaFilter, mesFilter, toast])

  useEffect(() => {
    fetchPaymentsList()
  }, [fetchPaymentsList])

  useEffect(() => {
    getAllMembersSimple().then(setMembersList).catch(console.error)
  }, [])

  useRealtime('payments', () => {
    fetchPaymentsList()
  })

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

  const handleMarkAsPaid = async (payment: Payment) => {
    try {
      await updatePayment(payment.id, {
        status: 'pago',
        data_pagamento: new Date().toISOString(),
      })
      toast({ title: 'Sucesso', description: 'Pagamento registrado com sucesso!' })
      fetchPaymentsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Falha ao atualizar pagamento.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenDoc = (payment: Payment, type: 'holerite' | 'boleto' | 'debito' | 'cartao') => {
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
    return (
      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
        Manual-Lote
      </span>
    )
  }

  const getStatusBadge = (st: PaymentStatus) => {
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

          <Button
            onClick={() => setGenerateModalOpen(true)}
            className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-2 h-10 shadow-sm"
          >
            <Sparkles className="h-4 w-4" />
            Gerar Mensalidades
          </Button>
        </div>
      </div>

      {/* Warning Box for Isenção */}
      <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs text-teal-950 flex items-start gap-3 shadow-xs">
        <CheckCircle2 className="h-5 w-5 text-[#2E9E6B] shrink-0 mt-0.5" />
        <div>
          <strong className="font-bold text-teal-900">Regra de Isenção Automática Ativa:</strong>
          <span className="ml-1 text-teal-800">
            Associados com vínculo funcional ou diretoria são automaticamente isentos pelo sistema e
            não geram mensalidade nos lotes automáticos.
          </span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50">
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

          <div>
            <Select
              value={formaFilter}
              onValueChange={(val) => {
                setFormaFilter(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50">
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

          <div className="sm:col-span-2 flex items-center justify-end text-xs text-slate-500 font-medium">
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
                <th className="px-3 py-3">Desconto</th>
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
                        {p.mes_referencia
                          ? new Date(p.mes_referencia).toLocaleDateString('pt-BR', {
                              month: 'long',
                              year: 'numeric',
                              timeZone: 'UTC',
                            })
                          : '-'}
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
                        R$ {(p.desconto || 0).toFixed(2)}
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-[#0F3A4D]">
                        R$ {valorLiquido.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{getStatusBadge(p.status)}</td>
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
                Forma de Cobrança Padrão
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
            </div>

            <div className="rounded-lg bg-teal-50 p-3 text-[11px] text-teal-800 border border-teal-200">
              <strong>Atenção:</strong> Cobranças já geradas para o mesmo mês e associado não serão
              duplicadas. Membros com vínculo funcionário ou diretoria são ignorados automaticamente
              por isenção de mensalidade.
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
                    {new Date(selectedPaymentForDoc.mes_referencia).toLocaleDateString('pt-BR', {
                      month: 'long',
                      year: 'numeric',
                    })}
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
