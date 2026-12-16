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
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  CheckCircle2,
  XCircle,
  FileCheck,
  AlertTriangle,
  UserCheck,
  DollarSign,
  Loader2,
  Check,
  X,
  ExternalLink,
  Archive,
  Info,
} from 'lucide-react'
import { BenefitRequest } from '@/types/association'
import {
  BENEFIT_TYPE_LABELS,
  getBenefitRequestFileUrl,
  registrarPrimeiraAprovacao,
  registrarSegundaAprovacao,
} from '@/services/benefitRequests'
import { getActiveDiretoriaList, ActiveDiretorInfo } from '@/services/benefitPayments'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { useToast } from '@/hooks/use-toast'
import { HistoricoAprovacoesSection } from '@/components/HistoricoAprovacoesSection'
import { getBenefitHistoricoPdfUrl } from '@/services/historicoAprovacoes'

export interface BenefitApprovalModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  request: BenefitRequest | null
  etapa: 'aprovacao1' | 'aprovacao2'
  currentDiretorCpf?: string
  currentDiretorNome?: string
  /** 0.0.460: quando o aprovador é Diretoria/Admin, assina como diretor; Analista assina como Analista */
  assinaturaEhDiretoria?: boolean
  onApprovalSaved: (updatedRequest: BenefitRequest) => void
}

export function BenefitApprovalModal({
  open,
  onOpenChange,
  request,
  etapa,
  currentDiretorCpf,
  currentDiretorNome,
  assinaturaEhDiretoria = true,
  onApprovalSaved,
}: BenefitApprovalModalProps) {
  const { toast } = useToast()
  const [diretores, setDiretores] = useState<ActiveDiretorInfo[]>([])
  const [loadingDiretores, setLoadingDiretores] = useState(false)

  // Diretor selecionado para assinar a etapa
  const [selectedDiretorCpf, setSelectedDiretorCpf] = useState<string>('')
  // Decisão: 'aprovada' | 'reprovada'
  const [decisao, setDecisao] = useState<'aprovada' | 'reprovada'>('aprovada')
  // Valor aprovado (editável na 1ª aprovação; somente leitura na 2ª)
  const [valorAprovadoStr, setValorAprovadoStr] = useState<string>('')
  // Observação da etapa
  const [observacao, setObservacao] = useState<string>('')

  const [submitting, setSubmitting] = useState(false)
  const [openingDocId, setOpeningDocId] = useState<string | null>(null)

  // Carrega a lista oficial de diretores em mandato ativo (sem data_fim).
  // 0.0.460: analista assina com os próprios dados — não precisa da lista da diretoria.
  useEffect(() => {
    if (!open || !assinaturaEhDiretoria) return
    let active = true
    setLoadingDiretores(true)
    getActiveDiretoriaList()
      .then((list) => {
        if (!active) return
        setDiretores(list)

        // Se o usuário logado tiver CPF que está na diretoria, pré-seleciona-o
        const userNorm = currentDiretorCpf ? normalizeCpf(currentDiretorCpf) : ''
        const matchUser = list.find((d) => normalizeCpf(d.cpf) === userNorm)
        if (matchUser) {
          setSelectedDiretorCpf(matchUser.cpf)
        } else if (list.length > 0) {
          setSelectedDiretorCpf(list[0].cpf)
        }
      })
      .finally(() => {
        if (active) setLoadingDiretores(false)
      })

    return () => {
      active = false
    }
  }, [open, currentDiretorCpf, assinaturaEhDiretoria])

  // Inicializa o valor e observação ao abrir para o requerimento
  useEffect(() => {
    if (!open || !request) return

    setDecisao('aprovada')
    setObservacao('')

    if (etapa === 'aprovacao1') {
      // 1ª aprovação: valor é definido pela diretoria nesta etapa
      // Se já houver valor_aprovado ou valor_solicitado legado, preenche como referência
      const val =
        request.valor_aprovado !== undefined && request.valor_aprovado > 0
          ? request.valor_aprovado
          : request.valor_solicitado !== undefined && request.valor_solicitado > 0
            ? request.valor_solicitado
            : 0
      setValorAprovadoStr(val > 0 ? String(val) : '')
      if (request.aprovacao1_observacao) {
        setObservacao(request.aprovacao1_observacao)
      }
    } else {
      // 2ª aprovação: valor já foi fixado na 1ª aprovação
      const val =
        request.valor_aprovado !== undefined && request.valor_aprovado > 0
          ? request.valor_aprovado
          : request.valor_solicitado !== undefined && request.valor_solicitado > 0
            ? request.valor_solicitado
            : 0
      setValorAprovadoStr(val > 0 ? String(val) : '')
      if (request.aprovacao2_observacao) {
        setObservacao(request.aprovacao2_observacao)
      }
    }
  }, [open, request, etapa])

  if (!request) return null

  const meta = BENEFIT_TYPE_LABELS[request.tipo]
  const isEtapa1 = etapa === 'aprovacao1'
  const isEtapa2 = etapa === 'aprovacao2'

  const selectedDiretor = diretores.find(
    (d) => normalizeCpf(d.cpf) === normalizeCpf(selectedDiretorCpf),
  )
  // 0.0.460: analista assina com os próprios dados — validação própria em vez da lista da diretoria
  const validadorOk = assinaturaEhDiretoria
    ? Boolean(selectedDiretor)
    : Boolean(currentDiretorNome || currentDiretorCpf)

  const handleOpenDoc = async (filename?: string, label?: string) => {
    if (!request || !filename) return
    const url = getBenefitRequestFileUrl(request, filename, false)
    if (!url) return

    setOpeningDocId(filename)
    try {
      await openBackendFileUrl(url, { filename: label || filename })
    } catch {
      toast({
        title: 'Falha ao abrir documento',
        description: 'Não foi possível carregar o anexo.',
        variant: 'destructive',
      })
    } finally {
      setOpeningDocId(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!validadorOk) {
      toast({
        title: assinaturaEhDiretoria ? 'Diretor Obrigatório' : 'Analista não identificado',
        description: assinaturaEhDiretoria
          ? 'Selecione o membro da Diretoria responsável pela assinatura desta aprovação.'
          : 'Não foi possível identificar o analista logado para assinar esta aprovação.',
        variant: 'destructive',
      })
      return
    }

    if (decisao === 'reprovada' && !observacao.trim()) {
      toast({
        title: 'Motivo Obrigatório',
        description:
          'Informe a justificativa formal para a reprovação do benefício pela Diretoria.',
        variant: 'destructive',
      })
      return
    }

    const valorNum = parseFloat(valorAprovadoStr) || 0
    if (decisao === 'aprovada' && isEtapa1 && valorNum <= 0) {
      toast({
        title: 'Valor Aprovado Obrigatório',
        description:
          'Informe o valor aprovado do benefício (campo editável pelo Diretor na 1ª Aprovação).',
        variant: 'destructive',
      })
      return
    }

    setSubmitting(true)
    try {
      const diretorInput = assinaturaEhDiretoria
        ? {
            cpf: selectedDiretor.cpf,
            nome: selectedDiretor.nome || currentDiretorNome || 'Diretor',
            cargo: selectedDiretor.cargo || 'Diretor',
          }
        : {
            // 0.0.460: analista não é da coleção diretoria — assina com os próprios dados
            cpf: currentDiretorCpf || selectedDiretor.cpf,
            nome: currentDiretorNome || 'Analista',
            cargo: 'Analista',
          }

      if (isEtapa1) {
        const updated = await registrarPrimeiraAprovacao({
          requestId: request.id,
          resultado: decisao,
          diretor: diretorInput,
          valorAprovado: valorNum,
          observacao: observacao.trim(),
        })

        toast({
          title: decisao === 'aprovada' ? '1ª Aprovação Concluída!' : 'Requerimento Reprovado',
          description:
            decisao === 'aprovada'
              ? `Benefício com valor de R$ ${valorNum.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} aprovado em 1ª instância. Agora aguarda a 2ª Aprovação da Diretoria.`
              : 'O requerimento foi reprovado na 1ª aprovação e o processo foi encerrado.',
        })

        onApprovalSaved(updated)
        onOpenChange(false)
      } else {
        // 2ª Aprovação
        const res = await registrarSegundaAprovacao(request, {
          requestId: request.id,
          resultado: decisao,
          diretor: diretorInput,
          observacao: observacao.trim(),
        })

        toast({
          title: decisao === 'aprovada' ? '2ª Aprovação Concluída!' : 'Requerimento Reprovado',
          description:
            decisao === 'aprovada'
              ? `Requerimento 100% homologado pela Diretoria! ${res.archivedDocsCount} documentos foram arquivados na pasta do associado e a ordem de pagamento foi criada na Tesouraria.`
              : 'O requerimento foi reprovado na 2ª aprovação e encerrado.',
        })

        onApprovalSaved(res.request)
        onOpenChange(false)
      }
    } catch (err: unknown) {
      console.error('Erro ao registrar aprovação:', err)
      toast({
        title: 'Erro na Aprovação',
        description: err instanceof Error ? err.message : 'Falha ao processar operação.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-hidden flex flex-col p-0 gap-0">
        {/* Cabeçalho */}
        <DialogHeader className="p-5 border-b border-slate-200 bg-slate-50/90">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-xs ${
                  isEtapa1 ? 'bg-indigo-700' : 'bg-teal-700'
                }`}
              >
                <UserCheck className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <span>
                    {isEtapa1 ? '1ª Aprovação da Diretoria' : '2ª Aprovação da Diretoria'}
                  </span>
                  <Badge
                    variant="outline"
                    className="text-xs bg-white text-slate-800 border-slate-300"
                  >
                    {meta?.nomeCurto || request.tipo}
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  {isEtapa1
                    ? '1ª etapa: o Diretor confere o requerimento e DEFINE/EDITA o valor aprovado do benefício.'
                    : '2ª etapa: o Diretor confere a 1ª aprovação, o valor definido, e homologa o pedido definitivo (gera pagamento e arquivamento).'}
                </DialogDescription>
              </div>
            </div>

            <Badge
              className={
                isEtapa1
                  ? 'bg-indigo-100 text-indigo-900 border-indigo-300 font-semibold text-xs'
                  : 'bg-teal-100 text-teal-900 border-teal-300 font-semibold text-xs'
              }
            >
              {isEtapa1 ? 'Etapa 1 de 2' : 'Etapa 2 de 2 (Final)'}
            </Badge>
          </div>
        </DialogHeader>

        {/* Corpo rolável */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-5 space-y-4 text-xs [scrollbar-width:thin]"
        >
          {/* Card de Regra da Diretoria */}
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 flex items-start gap-2.5 text-blue-900">
            <Info className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
            <div className="text-[11px] leading-relaxed">
              <strong>Regra de Aprovação Oficial da SACCAMPEC:</strong> Qualquer membro ativo da
              Diretoria (cadastrado na coleção de Diretoria) pode aprovar cada etapa. O mesmo
              diretor <strong>pode</strong> aprovar ambas as etapas sem restrição de dupla
              assinatura. Desde a versão 0.0.460, o perfil <strong>Analista</strong> também analisa
              e aprova, com os mesmos poderes do Diretor.
            </div>
          </div>

          {/* Resumo do Solicitante e do Benefício */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs space-y-2">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  Associado Solicitante
                </span>
                <strong className="text-sm text-slate-900 block">{request.member_nome}</strong>
                <span className="text-slate-500 font-mono text-[11px]">
                  CPF: {formatCpf(request.member_cpf)} &bull; Protocolo: #{request.id}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">
                  Valor do Benefício
                </span>
                <strong className="text-slate-700 text-sm block">
                  {request.valor_aprovado
                    ? `R$ ${request.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                    : request.valor_solicitado
                      ? `R$ ${request.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                      : 'A ser definido'}
                </strong>
                <span className="text-[10px] text-slate-500">
                  {request.valor_aprovado ? 'Fixado na 1ª Aprovação' : 'A definir na 1ª Aprovação'}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div>
                <span className="text-slate-400 block">Data do Fato:</span>
                <span className="font-medium text-slate-800">
                  {request.data_fato
                    ? new Date(request.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
                    : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Carência 180d:</span>
                <span
                  className={
                    request.carencia_valida
                      ? 'text-emerald-700 font-semibold'
                      : 'text-red-600 font-semibold'
                  }
                >
                  {request.carencia_valida ? '✓ Cumprida' : '✗ Violada'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Prescrição:</span>
                <span
                  className={
                    request.prescricao_valida
                      ? 'text-emerald-700 font-semibold'
                      : 'text-red-600 font-semibold'
                  }
                >
                  {request.prescricao_valida ? '✓ Regular' : '✗ Prescrito'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Triagem Atendente:</span>
                <span className="font-medium text-slate-800">
                  {request.triagem_status === 'aprovada'
                    ? '✓ Aprovada'
                    : request.triagem_status === 'reprovada'
                      ? '✗ Reprovada'
                      : 'Pendente'}
                </span>
              </div>
            </div>

            {/* Dados Bancários */}
            <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-700">
              <strong>Crédito / Pagamento: </strong>
              {request.chave_pix ? (
                <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-900 font-semibold">
                  PIX ({request.tipo_chave_pix || 'PIX'}): {request.chave_pix}
                </span>
              ) : request.banco ? (
                <span>
                  {request.banco} &bull; Ag: {request.agencia || '—'} &bull; Conta:{' '}
                  {request.conta || '—'}
                  {request.dgconta ? `-${request.dgconta}` : ''}
                </span>
              ) : (
                <span className="italic text-slate-400">Não informado no pedido</span>
              )}
            </div>
          </div>

          {/* Histórico de Aprovações (v0.0.344) — documento complementar a cada aprovação */}
          <HistoricoAprovacoesSection
            dadosBrutos={request.historico_pdf_dados}
            historicoPdfUrl={getBenefitHistoricoPdfUrl(request, request.historico_pdf)}
            historicoPdfNome={request.historico_pdf || undefined}
          />

          {/* Histórico da 1ª Aprovação (exibido na 2ª Aprovação) */}
          {isEtapa2 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-1.5">
              <span className="text-[10px] text-indigo-900 font-bold uppercase tracking-wider block">
                1ª Aprovação da Diretoria (Concluída)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-indigo-800/80 block">Diretor Responsável:</span>
                  <strong className="text-indigo-950">
                    {request.aprovacao1_diretor_nome || 'Diretor'} (
                    {request.aprovacao1_diretor_cargo || 'Diretor'})
                  </strong>
                  {request.aprovacao1_diretor_cpf && (
                    <span className="block font-mono text-[10px] text-indigo-700">
                      CPF: {formatCpf(request.aprovacao1_diretor_cpf)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-indigo-800/80 block">Data da 1ª Aprovação:</span>
                  <span className="font-medium text-indigo-950">
                    {request.aprovacao1_data
                      ? new Date(request.aprovacao1_data).toLocaleString('pt-BR')
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-indigo-800/80 block">Valor Aprovado Definido:</span>
                  <strong className="text-indigo-950 text-sm">
                    {request.valor_aprovado
                      ? `R$ ${request.valor_aprovado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                      : 'Não definido'}
                  </strong>
                </div>
              </div>
              {request.aprovacao1_observacao && (
                <div className="pt-1.5 border-t border-indigo-200/70 text-[11px] text-indigo-900">
                  <strong>Observações da 1ª Aprovação:</strong> {request.aprovacao1_observacao}
                </div>
              )}
            </div>
          )}

          {/* Formulário de Decisão */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5 shadow-2xs">
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wider block">
              Dados da {isEtapa1 ? '1ª Aprovação' : '2ª Aprovação'}
            </span>

            {/* Identificação do Diretor via Diretoria */}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                {assinaturaEhDiretoria
                  ? 'Diretor Responsável (Membros da Diretoria)'
                  : 'Analista Responsável pela Análise e Aprovação'}{' '}
                <span className="text-red-500">*</span>
              </label>
              {loadingDiretores ? (
                <div className="flex items-center gap-2 text-slate-500 py-1.5 text-xs">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando diretores ativos...
                </div>
              ) : !assinaturaEhDiretoria ? (
                <div className="rounded border border-indigo-200 bg-indigo-50 p-2 text-xs text-indigo-900">
                  {currentDiretorNome || 'Analista'} — CPF:{' '}
                  {currentDiretorCpf ? formatCpf(currentDiretorCpf) : '—'} (assinando como Analista,
                  com poderes de aprovação da Diretoria)
                </div>
              ) : diretores.length === 0 ? (
                <div className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-900 text-xs">
                  Nenhum diretor ativo encontrado na coleção Diretoria. Cadastre diretores na tela
                  Diretoria.
                </div>
              ) : (
                <Select value={selectedDiretorCpf} onValueChange={setSelectedDiretorCpf}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue placeholder="Selecione o diretor assinante" />
                  </SelectTrigger>
                  <SelectContent>
                    {diretores.map((d) => (
                      <SelectItem key={d.id} value={d.cpf} className="text-xs">
                        {d.nome} &bull; {d.cargo.toUpperCase()} &bull; CPF: {formatCpf(d.cpf)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {selectedDiretor && (
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Identificado: {selectedDiretor.nome} &bull; Cargo: {selectedDiretor.cargo} &bull;
                  CPF: {formatCpf(selectedDiretor.cpf)}
                </span>
              )}
            </div>

            {/* Decisão: Aprovar ou Reprovar */}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Parecer da Diretoria nesta etapa <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDecisao('aprovada')}
                  className={`p-2.5 rounded-lg border text-left flex items-center gap-2 text-xs font-semibold transition-all ${
                    decisao === 'aprovada'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-900 shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${decisao === 'aprovada' ? 'text-emerald-600' : 'text-slate-400'}`}
                  />
                  <div>
                    <span className="block font-bold">Aprovar Pedido</span>
                    <span className="text-[10px] font-normal text-slate-500">
                      {isEtapa1
                        ? 'Segue para a 2ª Aprovação'
                        : 'Homologa, arquiva e gera pagamento'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDecisao('reprovada')}
                  className={`p-2.5 rounded-lg border text-left flex items-center gap-2 text-xs font-semibold transition-all ${
                    decisao === 'reprovada'
                      ? 'border-red-500 bg-red-50 text-red-900 shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <XCircle
                    className={`h-4 w-4 shrink-0 ${decisao === 'reprovada' ? 'text-red-600' : 'text-slate-400'}`}
                  />
                  <div>
                    <span className="block font-bold">Reprovar Pedido</span>
                    <span className="text-[10px] font-normal text-slate-500">
                      Encerra o requerimento com justificativa
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* Regra do Valor: Editável na 1ª Aprovação; Somente leitura/conferência na 2ª Aprovação */}
            {decisao === 'aprovada' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <DollarSign className="h-4 w-4 text-emerald-700" />
                    <span>Valor Aprovado (R$)</span>
                    {isEtapa1 && <span className="text-red-500">*</span>}
                  </label>
                  <Badge variant="outline" className="text-[10px]">
                    {isEtapa1 ? 'Definido / Editado pelo Diretor' : 'Fixado na 1ª Aprovação'}
                  </Badge>
                </div>

                {isEtapa1 ? (
                  <div>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={valorAprovadoStr}
                      onChange={(e) => setValorAprovadoStr(e.target.value)}
                      placeholder="0,00"
                      className="text-sm font-bold bg-white text-slate-900 h-9"
                    />
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      {request.valor_solicitado
                        ? `Valor de referência registrado: R$ ${request.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}. `
                        : ''}
                      Na 1ª Aprovação a Diretoria define formalmente o valor a ser deferido para
                      este benefício.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-baseline justify-between bg-white border border-slate-200 rounded p-2 text-xs">
                    <span className="text-slate-600">Valor Homologado:</span>
                    <strong className="text-base text-emerald-800 font-bold">
                      {valorAprovadoStr
                        ? `R$ ${Number(valorAprovadoStr).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                        : 'R$ 0,00'}
                    </strong>
                  </div>
                )}
              </div>
            )}

            {/* Observação / Justificativa */}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                {decisao === 'reprovada'
                  ? 'Motivo Formal da Reprovação (Obrigatório) *'
                  : 'Observações do Parecer da Diretoria (Opcional)'}
              </label>
              <Textarea
                rows={2}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder={
                  decisao === 'reprovada'
                    ? 'Informe a fundamentação formal estatutária para o indeferimento...'
                    : 'Anotações complementares para auditoria interna da diretoria...'
                }
                className="text-xs"
              />
            </div>
          </div>

          {/* Anexos e Assinatura do Requerente para Conferência Rápida */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
            <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Archive className="h-3.5 w-3.5 text-teal-700" />
              Documentos e Assinatura Coletada para Conferência
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {request.doc_solicitante && (
                <button
                  type="button"
                  onClick={() => handleOpenDoc(request.doc_solicitante, 'Documento_Titular')}
                  className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                >
                  <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                  {openingDocId === request.doc_solicitante ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}

              {request.doc_obito && (
                <button
                  type="button"
                  onClick={() => handleOpenDoc(request.doc_obito, 'Certidao_Obito')}
                  className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                >
                  <span className="truncate">Certidão de Óbito</span>
                  {openingDocId === request.doc_obito ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}

              {request.doc_casamento_uniao && (
                <button
                  type="button"
                  onClick={() => handleOpenDoc(request.doc_casamento_uniao, 'Certidao_Casamento')}
                  className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                >
                  <span className="truncate">Certidão Casamento/União</span>
                  {openingDocId === request.doc_casamento_uniao ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}

              {request.doc_nascimento && (
                <button
                  type="button"
                  onClick={() => handleOpenDoc(request.doc_nascimento, 'Certidao_Nascimento')}
                  className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                >
                  <span className="truncate">Certidão de Nascimento</span>
                  {openingDocId === request.doc_nascimento ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}

              {request.doc_boletim_ocorrencia && (
                <button
                  type="button"
                  onClick={() =>
                    handleOpenDoc(request.doc_boletim_ocorrencia, 'Boletim_Ocorrencia')
                  }
                  className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                >
                  <span className="truncate">Boletim de Ocorrência</span>
                  {openingDocId === request.doc_boletim_ocorrencia ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}

              {request.assinatura_solicitante && (
                <button
                  type="button"
                  onClick={() =>
                    handleOpenDoc(request.assinatura_solicitante, 'Assinatura_Solicitante')
                  }
                  className="flex items-center justify-between p-2 rounded bg-teal-50/60 border border-teal-200 hover:border-teal-500 text-teal-900 font-medium"
                >
                  <span className="truncate">Assinatura Desenhada do Associado</span>
                  {openingDocId === request.assinatura_solicitante ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-700 shrink-0" />
                  ) : (
                    <ExternalLink className="h-3 w-3 text-teal-700 shrink-0" />
                  )}
                </button>
              )}
            </div>
          </div>
        </form>

        {/* Rodapé de Ações */}
        <DialogFooter className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancelar
          </Button>

          <Button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || !validadorOk || (decisao === 'reprovada' && !observacao.trim())}
            className={`text-xs gap-1.5 font-semibold text-white ${
              decisao === 'aprovada'
                ? isEtapa1
                  ? 'bg-indigo-700 hover:bg-indigo-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
                : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Gravando Parecer...</span>
              </>
            ) : decisao === 'aprovada' ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>
                  {isEtapa1
                    ? 'Confirmar 1ª Aprovação e Enviar p/ 2ª'
                    : 'Homologar 2ª Aprovação, Arquivar e Liberar Pagamento'}
                </span>
              </>
            ) : (
              <>
                <X className="h-3.5 w-3.5" />
                <span>Confirmar Reprovação e Encerrar Pedido</span>
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
