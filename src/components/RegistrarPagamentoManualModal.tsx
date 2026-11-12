import React, { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Member, Payment } from '@/types/association'
import { registrarPagamentoManual, RegistrarPagamentoManualResult } from '@/services/payments'
import { formatCompetenciaExtenso, formatCompetenciaAbrev } from '@/lib/competencia'
import { useAuth } from '@/contexts/AuthContext'
import { printReciboPagamento, type ReciboPagamentoData } from '@/lib/reciboPagamento'
import { useToast } from '@/hooks/use-toast'
import { CheckCircle2, Clock, DollarSign, Layers, AlertTriangle, Printer } from 'lucide-react'

interface RegistrarPagamentoManualModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  membersList: Member[]
  preSelectedMemberId?: string
  preSelectedPayment?: Payment | null
  onSuccess: () => void
}

export function RegistrarPagamentoManualModal({
  open,
  onOpenChange,
  membersList,
  preSelectedMemberId,
  preSelectedPayment,
  onSuccess,
}: RegistrarPagamentoManualModalProps) {
  const { toast } = useToast()
  const { user } = useAuth()

  const [selectedMemberId, setSelectedMemberId] = useState<string>('')
  const [valor, setValor] = useState<string>('105,00')
  const [jurosMulta, setJurosMulta] = useState<string>('0,00')
  const [dataPagamento, setDataPagamento] = useState<string>(
    new Date().toISOString().substring(0, 10),
  )
  const [formaCobranca, setFormaCobranca] = useState<string>('boleto')
  const [competenciaModo, setCompetenciaModo] = useState<'fifo' | 'especifica'>('fifo')
  const [mesEspecifico, setMesEspecifico] = useState<string>('')
  const [qtdCompetencias, setQtdCompetencias] = useState<string>('1')
  const [observacao, setObservacao] = useState<string>('')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  // Modal de confirmação / resumo de competências quitadas
  const [resumoResult, setResumoResult] = useState<RegistrarPagamentoManualResult | null>(null)
  const [resumoModalOpen, setResumoModalOpen] = useState<boolean>(false)
  const [isReciboLoading, setIsReciboLoading] = useState<boolean>(false)
  const [lastReciboData, setLastReciboData] = useState<ReciboPagamentoData | null>(null)

  // Associado selecionado
  const selectedMember = membersList.find((m) => m.id === selectedMemberId)

  useEffect(() => {
    if (open) {
      const initialMemberId = preSelectedMemberId || preSelectedPayment?.member || ''
      setSelectedMemberId(initialMemberId)

      const mem = membersList.find((m) => m.id === initialMemberId)
      const baseVal = preSelectedPayment?.valor ?? mem?.valormensal ?? 105.0
      setValor(baseVal.toFixed(2).replace('.', ','))
      setJurosMulta(
        preSelectedPayment?.juros_multa
          ? preSelectedPayment.juros_multa.toFixed(2).replace('.', ',')
          : '0,00',
      )
      setDataPagamento(new Date().toISOString().substring(0, 10))
      setFormaCobranca(preSelectedPayment?.forma_cobranca || 'boleto')
      setCompetenciaModo('fifo')
      if (preSelectedPayment?.mes_referencia) {
        setMesEspecifico(preSelectedPayment.mes_referencia.substring(0, 7))
      } else {
        const now = new Date()
        setMesEspecifico(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
      }
      setQtdCompetencias('1')
      setObservacao('')
      setResumoResult(null)
      setLastReciboData(null)
    }
  }, [open, preSelectedMemberId, preSelectedPayment, membersList])

  const handleMemberChange = (mId: string) => {
    setSelectedMemberId(mId)
    const mem = membersList.find((m) => m.id === mId)
    if (mem && mem.valormensal) {
      setValor(mem.valormensal.toFixed(2).replace('.', ','))
    }
  }

  const parseMoeda = (valStr: string) => {
    const cleaned = valStr.replace(/\./g, '').replace(',', '.')
    const parsed = parseFloat(cleaned)
    return isNaN(parsed) ? 0 : parsed
  }

  const handleImprimirRecibo = async () => {
    if (!lastReciboData) return
    try {
      setIsReciboLoading(true)
      await printReciboPagamento(lastReciboData)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao imprimir recibo',
        description: err instanceof Error ? err.message : 'Falha ao gerar o recibo em 2 vias.',
        variant: 'destructive',
      })
    } finally {
      setIsReciboLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!selectedMemberId) {
      toast({
        title: 'Selecione o associado',
        description: 'É necessário selecionar um associado para registrar a baixa.',
        variant: 'destructive',
      })
      return
    }

    const valorNum = parseMoeda(valor)
    const jurosNum = parseMoeda(jurosMulta)

    if (valorNum <= 0) {
      toast({
        title: 'Valor inválido',
        description: 'O valor da mensalidade deve ser maior que zero.',
        variant: 'destructive',
      })
      return
    }

    try {
      setIsSubmitting(true)
      const res = await registrarPagamentoManual({
        member_id: selectedMemberId,
        valor: valorNum,
        juros_multa: jurosNum,
        data_pagamento: dataPagamento ? `${dataPagamento}T12:00:00.000Z` : new Date().toISOString(),
        forma_cobranca: formaCobranca,
        mes_referencia: competenciaModo === 'fifo' ? 'auto' : mesEspecifico,
        qtd_competencias: parseInt(qtdCompetencias, 10) || 1,
        observacao,
      })

      setResumoResult(res)
      onOpenChange(false)
      setResumoModalOpen(true)
      onSuccess()

      // Dados para o Recibo em 2 vias (Via 1 Associado / Via 2 Balcão).
      // O número sequencial (RC-0001, RC-0002, ...) é gerado PELO BACKEND na
      // própria baixa (coleção app_counters) e já gravado em cada pagamento
      // quitado (numero_recibo) — reimpressão devolve o mesmo número.
      if (res.quitadas && res.quitadas.length > 0) {
        const valorTotalQuitado = res.quitadas.reduce((acc, q) => acc + (q.valor || 0), 0)
        const jurosTotal = res.quitadas.reduce((acc, q) => acc + (q.juros_multa || 0), 0)
        const numeroRecibo = res.numero_recibo || res.quitadas[0]?.numero_recibo || ''
        setLastReciboData({
          nome: res.member?.nome || '',
          cpf: res.member?.cpf || '',
          controle: selectedMember?.controle ? String(selectedMember.controle) : '',
          competencias: res.quitadas.map((q) => q.mes_referencia),
          valor: valorTotalQuitado,
          jurosMulta: jurosTotal,
          formaPagamento: formaCobranca,
          dataPagamento: dataPagamento || new Date().toISOString().substring(0, 10),
          numero: numeroRecibo,
          responsavel: user?.nome_completo || user?.name || '',
        })
      }

      toast({
        title: 'Baixa de Mensalidade Realizada',
        description: res.message,
      })
    } catch (err: unknown) {
      toast({
        title: 'Erro ao registrar pagamento',
        description:
          err instanceof Error
            ? err.message
            : 'Falha ao processar o registro manual de mensalidade.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-[560px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-[#0F3A4D] flex items-center gap-2">
              <DollarSign className="h-6 w-6 text-[#2E9E6B]" />
              Registrar Pagamento Manual
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Aplica regra FIFO estrita (competência mais antiga em aberto), cria competências caso
              não existam e permite quitação de competências futuras/adiantadas.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 py-2 text-xs">
            {/* Associado */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">
                Associado Contribuinte *
              </Label>
              <Select value={selectedMemberId} onValueChange={handleMemberChange}>
                <SelectTrigger className="h-9 bg-white text-xs">
                  <SelectValue placeholder="Selecione o associado..." />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {membersList.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.nome} — CPF: {m.cpf || 'S/ CPF'} (Mensal: R${' '}
                      {(m.valormensal || 105).toFixed(2)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Informações do Associado Selecionado */}
            {selectedMember && (
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-teal-950 text-xs">{selectedMember.nome}</div>
                  <div className="text-[11px] text-teal-700 font-mono">
                    CPF: {selectedMember.cpf || '-'} &bull; Matrícula:{' '}
                    {selectedMember.controle || '-'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-teal-600 uppercase font-medium">
                    Valor Mensal
                  </div>
                  <div className="text-sm font-bold text-teal-900">
                    R$ {(selectedMember.valormensal || 105).toFixed(2)}
                  </div>
                </div>
              </div>
            )}

            {/* Modo de Seleção de Competência (FIFO vs Específica) */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-[#2E9E6B]" />
                Regra de Baixa de Competência
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCompetenciaModo('fifo')}
                  className={`p-2.5 rounded-lg border text-left transition-all ${
                    competenciaModo === 'fifo'
                      ? 'border-[#2E9E6B] bg-emerald-50 text-emerald-950 font-semibold shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        competenciaModo === 'fifo' ? 'text-[#2E9E6B]' : 'text-slate-400'
                      }`}
                    />
                    FIFO Automático (Recomendado)
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    Quita a competência pendente mais antiga ou a próxima subsequente.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCompetenciaModo('especifica')}
                  className={`p-2.5 rounded-lg border text-left transition-all ${
                    competenciaModo === 'especifica'
                      ? 'border-[#2E9E6B] bg-emerald-50 text-emerald-950 font-semibold shadow-xs'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1">
                    <Clock
                      className={`h-3.5 w-3.5 ${
                        competenciaModo === 'especifica' ? 'text-[#2E9E6B]' : 'text-slate-400'
                      }`}
                    />
                    Competência Específica / Futura
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    Informar mês pontual (ex.: adiantamento do mês seguinte ou futuro).
                  </div>
                </button>
              </div>

              {competenciaModo === 'especifica' && (
                <div className="pt-2 border-t border-slate-200 flex items-center gap-2">
                  <div className="flex-1">
                    <Label className="text-[11px] font-medium text-slate-700 block mb-1">
                      Mês / Ano da Competência
                    </Label>
                    <Input
                      type="month"
                      value={mesEspecifico}
                      onChange={(e) => setMesEspecifico(e.target.value)}
                      className="h-8 bg-white text-xs"
                    />
                  </div>
                  <div className="w-36">
                    <Label className="text-[11px] font-medium text-slate-700 block mb-1">
                      Qtd. Competências
                    </Label>
                    <Select value={qtdCompetencias} onValueChange={setQtdCompetencias}>
                      <SelectTrigger className="h-8 bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">1 mês</SelectItem>
                        <SelectItem value="2">2 meses (adiantado)</SelectItem>
                        <SelectItem value="3">3 meses (trimestre)</SelectItem>
                        <SelectItem value="6">6 meses (semestre)</SelectItem>
                        <SelectItem value="12">12 meses (anual)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            {/* Valores, Juros e Data */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">
                  Valor da Mensalidade (R$)
                </Label>
                <Input
                  type="text"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  className="h-9 bg-white font-mono text-xs"
                  placeholder="105,00"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Juros / Multa (R$)</Label>
                <Input
                  type="text"
                  value={jurosMulta}
                  onChange={(e) => setJurosMulta(e.target.value)}
                  className="h-9 bg-white font-mono text-xs"
                  placeholder="0,00"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">
                  Data do Pagamento Real
                </Label>
                <Input
                  type="date"
                  value={dataPagamento}
                  onChange={(e) => setDataPagamento(e.target.value)}
                  className="h-9 bg-white text-xs"
                />
              </div>
            </div>

            {/* Forma de Cobrança e Observação */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Forma de Cobrança</Label>
                <Select value={formaCobranca} onValueChange={setFormaCobranca}>
                  <SelectTrigger className="h-9 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="dinheiro">Dinheiro (Espécie)</SelectItem>
                    <SelectItem value="boleto">Boleto Bancário</SelectItem>
                    <SelectItem value="debito">Débito em Conta</SelectItem>
                    <SelectItem value="holerite">Holerite / Folha</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2 space-y-1">
                <Label className="text-xs font-semibold text-slate-700">
                  Observação / Justificativa
                </Label>
                <Input
                  type="text"
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  className="h-9 bg-white text-xs"
                  placeholder="Ex.: Pagamento recebido na sede / boleto liquidado no banco"
                />
              </div>
            </div>

            <DialogFooter className="border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || !selectedMemberId}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1.5"
              >
                {isSubmitting ? (
                  'Registrando...'
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Confirmar Baixa Manual
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Resumo pós-baixa (Exibir QUAIS competências foram quitadas) */}
      <Dialog open={resumoModalOpen} onOpenChange={setResumoModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-emerald-600 p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              Resumo da Baixa Realizada
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              A baixa manual foi aplicada com sucesso de acordo com as regras FIFO do sistema.
            </DialogDescription>
          </DialogHeader>

          {resumoResult && (
            <div className="space-y-4 py-2 text-xs">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 space-y-1">
                <div className="font-bold text-emerald-950 text-sm">
                  {resumoResult.member?.nome}
                </div>
                <div className="text-emerald-700 font-mono text-[11px]">
                  CPF: {resumoResult.member?.cpf}
                </div>
              </div>

              {/* Competências Quitadas */}
              <div>
                <h4 className="font-bold text-slate-800 text-xs mb-1.5 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-[#2E9E6B]" />
                  Competência(s) Quitada(s) nesta Ação:
                </h4>
                <div className="space-y-1.5">
                  {resumoResult.quitadas && resumoResult.quitadas.length > 0 ? (
                    resumoResult.quitadas.map((q, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-emerald-200 bg-white"
                      >
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-[#0F3A4D] text-xs capitalize">
                            {formatCompetenciaExtenso(q.mes_referencia)} ({q.mes_referencia})
                          </span>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-emerald-800 font-mono text-xs">
                            R$ {q.valor.toFixed(2)}
                          </div>
                          {q.juros_multa > 0 && (
                            <div className="text-[10px] text-amber-700 font-medium">
                              + R$ {q.juros_multa.toFixed(2)} juros
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-3 text-slate-500 italic bg-slate-50 rounded-lg">
                      Nenhuma competência quitada.
                    </div>
                  )}
                </div>
              </div>

              {/* Competências que permanecem em aberto */}
              {resumoResult.em_aberto && resumoResult.em_aberto.length > 0 && (
                <div>
                  <h4 className="font-bold text-slate-800 text-xs mb-1.5 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Permanece(m) em Aberto:
                  </h4>
                  <div className="p-2.5 rounded-lg border border-amber-200 bg-amber-50/70 text-slate-700 text-xs flex flex-wrap gap-1.5">
                    {resumoResult.em_aberto.map((a, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center rounded bg-white px-2 py-0.5 border border-amber-300 font-medium text-amber-900"
                      >
                        {formatCompetenciaAbrev(a.mes_referencia)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="border-t border-slate-100 pt-3 flex sm:justify-between gap-2">
            <Button
              variant="outline"
              className="gap-1.5"
              disabled={isReciboLoading || !lastReciboData}
              onClick={handleImprimirRecibo}
            >
              <Printer className="h-4 w-4" />
              {isReciboLoading ? 'Preparando…' : 'Imprimir Recibo (2 vias)'}
            </Button>
            <Button
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
              onClick={() => setResumoModalOpen(false)}
            >
              Concluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
