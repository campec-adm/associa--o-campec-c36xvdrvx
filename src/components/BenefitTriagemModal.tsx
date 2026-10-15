import React, { useState, useMemo } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  CheckCircle2,
  XCircle,
  FileCheck,
  ClipboardList,
  AlertTriangle,
  FileText,
  User,
  Calendar,
  ExternalLink,
  Loader2,
  Check,
  X,
} from 'lucide-react'
import { BenefitRequest } from '@/types/association'
import { BENEFIT_TYPE_LABELS, getBenefitRequestFileUrl } from '@/services/benefitRequests'
import { formatCpf } from '@/lib/cpf'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { useToast } from '@/hooks/use-toast'

export interface BenefitTriagemModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  request: BenefitRequest | null
  atendenteNome: string
  onTriagemSaved: (updatedRequest: BenefitRequest) => void
}

interface ChecklistItem {
  id: string
  categoria: 'preenchimento' | 'documentos'
  label: string
  descricao: string
  arquivoFilename?: string
  obrigatorio: boolean
}

export function BenefitTriagemModal({
  open,
  onOpenChange,
  request,
  atendenteNome,
  onTriagemSaved,
}: BenefitTriagemModalProps) {
  const { toast } = useToast()
  const [saving, setSaving] = useState(false)
  const [openingDocId, setOpeningDocId] = useState<string | null>(null)
  const [observacaoPendencia, setObservacaoPendencia] = useState('')

  // Itens do checklist dinâmicos baseados no requerimento e regras da v0.0.76
  const checklistItems = useMemo<ChecklistItem[]>(() => {
    if (!request) return []

    const items: ChecklistItem[] = []

    // 1. Verificações de Preenchimento do Requerimento
    items.push({
      id: 'check_dados_associado',
      categoria: 'preenchimento',
      label: 'Identificação do Associado Titular',
      descricao: `Nome: ${request.member_nome} | CPF: ${formatCpf(request.member_cpf)} | Categoria: ${request.member_categoria ?? '—'}`,
      obrigatorio: true,
    })

    items.push({
      id: 'check_dados_fato',
      categoria: 'preenchimento',
      label: 'Data do Fato e Carência/Prescrição',
      descricao: `Fato em: ${request.data_fato ? new Date(request.data_fato + 'T00:00:00').toLocaleDateString('pt-BR') : 'Não informada'} | Carência: ${request.carencia_valida ? 'Cumprida' : 'Pendente'} | Prescrição: ${request.prescricao_valida ? 'Regular' : 'Prescrito'}`,
      obrigatorio: true,
    })

    if (request.tipo === 'funeral_conjuge') {
      items.push({
        id: 'check_dados_conjuge',
        categoria: 'preenchimento',
        label: 'Dados do Cônjuge Falecido',
        descricao: `Nome: ${request.nome_conjuge || 'Não informado'} | CPF: ${request.cpf_conjuge ? formatCpf(request.cpf_conjuge) : 'Não informado'} | Óbito: ${request.data_falecimento ? new Date(request.data_falecimento + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}`,
        obrigatorio: true,
      })
    } else if (request.tipo === 'natalidade') {
      items.push({
        id: 'check_dados_nascimento',
        categoria: 'preenchimento',
        label: 'Dados da Criança e Filiação',
        descricao: `Criança: ${request.nome_filho || 'Não informado'} | Mãe: ${request.nome_mae || 'Não informado'} | Nasc.: ${request.data_nascimento_filho ? new Date(request.data_nascimento_filho + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}`,
        obrigatorio: true,
      })
    } else if (request.tipo === 'solidariedade') {
      items.push({
        id: 'check_dados_solidariedade',
        categoria: 'preenchimento',
        label: 'Dados da Ocorrência / Boletim de Ocorrência',
        descricao: `Tipo: ${request.tipo_ocorrencia || '—'} | B.O. Nº: ${request.numero_boletim || '—'} | Descrição: ${request.descricao_fato ? request.descricao_fato.slice(0, 80) + '...' : 'Não detalhada'}`,
        obrigatorio: true,
      })
    }

    items.push({
      id: 'check_dados_bancarios',
      categoria: 'preenchimento',
      label: 'Dados Bancários ou Chave Pix para Pagamento',
      descricao: request.chave_pix
        ? `Chave Pix (${request.tipo_chave_pix || 'Pix'}): ${request.chave_pix}`
        : request.banco
          ? `Banco: ${request.banco} | Ag: ${request.agencia || '—'} | Conta: ${request.conta || '—'}${request.dgconta ? `-${request.dgconta}` : ''}`
          : 'Nenhum dado bancário ou chave Pix informado',
      obrigatorio: true,
    })

    // 2. Verificações de Documentos Obrigatórios (Regra v0.0.76)
    // Documento do titular (obrigatório em todos)
    items.push({
      id: 'check_doc_solicitante',
      categoria: 'documentos',
      label: 'Documento de Identificação do Titular (com foto)',
      descricao: request.doc_solicitante
        ? 'Arquivo anexado pelo solicitante'
        : 'Arquivo ausente ou não anexado',
      arquivoFilename: request.doc_solicitante,
      obrigatorio: true,
    })

    if (request.tipo === 'funeral_conjuge') {
      items.push({
        id: 'check_doc_obito',
        categoria: 'documentos',
        label: 'Certidão de Óbito do Cônjuge',
        descricao: request.doc_obito
          ? 'Arquivo anexado pelo solicitante'
          : 'Arquivo ausente ou não anexado',
        arquivoFilename: request.doc_obito,
        obrigatorio: true,
      })
      items.push({
        id: 'check_doc_casamento_uniao',
        categoria: 'documentos',
        label: 'Certidão de Casamento ou Declaração de União Estável',
        descricao: request.doc_casamento_uniao
          ? 'Arquivo anexado pelo solicitante'
          : 'Arquivo ausente ou não anexado',
        arquivoFilename: request.doc_casamento_uniao,
        obrigatorio: true,
      })
    } else if (request.tipo === 'natalidade') {
      items.push({
        id: 'check_doc_nascimento',
        categoria: 'documentos',
        label: 'Certidão de Nascimento da Criança',
        descricao: request.doc_nascimento
          ? 'Arquivo anexado pelo solicitante'
          : 'Arquivo ausente ou não anexado',
        arquivoFilename: request.doc_nascimento,
        obrigatorio: true,
      })
    } else if (request.tipo === 'solidariedade') {
      items.push({
        id: 'check_doc_boletim_ocorrencia',
        categoria: 'documentos',
        label: 'Boletim de Ocorrência Policial (B.O.) ou Laudo Oficial',
        descricao: request.doc_boletim_ocorrencia
          ? 'Arquivo anexado pelo solicitante'
          : 'Arquivo ausente ou não anexado',
        arquivoFilename: request.doc_boletim_ocorrencia,
        obrigatorio: true,
      })
    }

    if (Array.isArray(request.doc_outros) && request.doc_outros.length > 0) {
      request.doc_outros.forEach((filename, idx) => {
        items.push({
          id: `check_doc_outros_${idx}`,
          categoria: 'documentos',
          label: `Documento Complementar #${idx + 1}`,
          descricao: 'Anexo complementar fornecido pelo solicitante',
          arquivoFilename: filename,
          obrigatorio: false,
        })
      })
    }

    return items
  }, [request])

  // Estado das respostas: true (ok), false (não ok)
  const [checks, setChecks] = useState<Record<string, boolean>>({})

  // Inicializa checklist sempre que o modal abre ou a requisição muda
  React.useEffect(() => {
    if (!open || !request) return

    const initial: Record<string, boolean> = {}

    // Pré-preenchimento inteligente
    checklistItems.forEach((item) => {
      if (item.categoria === 'documentos') {
        // Se tem o arquivo anexado, sugere ok=true por padrão para agilizar conferência
        initial[item.id] = !!item.arquivoFilename
      } else {
        // Campos de preenchimento: valida se os campos principais têm valor
        if (item.id === 'check_dados_associado') {
          initial[item.id] = !!(request.member_nome && request.member_cpf)
        } else if (item.id === 'check_dados_fato') {
          initial[item.id] = !!(
            request.data_fato &&
            request.carencia_valida &&
            request.prescricao_valida
          )
        } else if (item.id === 'check_dados_conjuge') {
          initial[item.id] = !!request.nome_conjuge
        } else if (item.id === 'check_dados_nascimento') {
          initial[item.id] = !!request.nome_filho
        } else if (item.id === 'check_dados_solidariedade') {
          initial[item.id] = !!(request.descricao_fato || request.numero_boletim)
        } else if (item.id === 'check_dados_bancarios') {
          initial[item.id] = !!(request.chave_pix || (request.banco && request.conta))
        } else {
          initial[item.id] = true
        }
      }
    })

    // Se a triagem já foi feita antes, restaura estado anterior
    if (request.triagem_checklist_json) {
      Object.entries(request.triagem_checklist_json).forEach(([k, v]) => {
        if (typeof v === 'boolean') {
          initial[k] = v
        }
      })
    }

    setChecks(initial)
    setObservacaoPendencia(request.triagem_pendencias || '')
  }, [open, request, checklistItems])

  // Identifica pendências automáticas
  const pendingItems = useMemo(() => {
    return checklistItems.filter((item) => checks[item.id] === false)
  }, [checklistItems, checks])

  const allReviewed = useMemo(() => {
    return checklistItems.every((item) => checks[item.id] !== undefined)
  }, [checklistItems, checks])

  // Triagem aprovada se todos os itens estiverem como ok (true)
  const isTriagemAprovada = pendingItems.length === 0

  const handleToggleCheck = (itemId: string, status: boolean) => {
    setChecks((prev) => ({
      ...prev,
      [itemId]: status,
    }))
  }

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
        description: 'Não foi possível carregar a prévia do documento anexado.',
        variant: 'destructive',
      })
    } finally {
      setOpeningDocId(null)
    }
  }

  const handleSaveTriagem = async (resultado: 'aprovada' | 'reprovada') => {
    if (!request) return

    if (resultado === 'reprovada' && !observacaoPendencia.trim() && pendingItems.length === 0) {
      toast({
        title: 'Motivo obrigatório',
        description:
          'Informe as pendências encontradas ou marque os itens não conformes no checklist.',
        variant: 'destructive',
      })
      return
    }

    setSaving(true)
    try {
      // Monta texto detalhado das pendências
      let textoPendencias = observacaoPendencia.trim()
      if (resultado === 'reprovada' && pendingItems.length > 0) {
        const itensNaoOk = pendingItems.map((p) => `• ${p.label}: ${p.descricao}`).join('\n')
        if (textoPendencias) {
          textoPendencias = `${textoPendencias}\n\nItens reprovados no checklist:\n${itensNaoOk}`
        } else {
          textoPendencias = `Pendências detectadas no checklist de triagem:\n${itensNaoOk}`
        }
      }

      const { registerBenefitTriagem } = await import('@/services/benefitRequests')
      const updated = await registerBenefitTriagem({
        requestId: request.id,
        resultado,
        realizadaPor: atendenteNome || 'Atendente',
        pendencias: textoPendencias,
        checklist: checks,
      })

      toast({
        title: resultado === 'aprovada' ? 'Triagem Aprovada!' : 'Triagem Reprovada com Pendências',
        description:
          resultado === 'aprovada'
            ? 'Requerimento verificado e pronto para aprovação da Diretoria. Notificações enviadas ao sino.'
            : 'Pendências registradas com sucesso. A Atendente e a Diretoria foram notificadas no sino.',
      })

      onTriagemSaved(updated)
      onOpenChange(false)
    } catch (err: unknown) {
      console.error('Erro ao salvar triagem:', err)
      toast({
        title: 'Erro ao gravar triagem',
        description: err instanceof Error ? err.message : 'Falha na comunicação com o servidor.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  if (!request) return null

  const meta = BENEFIT_TYPE_LABELS[request.tipo]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-hidden flex flex-col p-0 gap-0">
        <DialogHeader className="p-5 border-b border-slate-200 bg-slate-50/80">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-xs">
                <ClipboardList className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <span>Triagem de Benefício — Atendente</span>
                  <Badge
                    variant="outline"
                    className="text-xs bg-white text-teal-800 border-teal-300"
                  >
                    {meta?.nomeCurto || request.tipo}
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 mt-0.5">
                  Conferência de dados preenchidos e documentos obrigatórios antes da homologação
                  pela Diretoria.
                </DialogDescription>
              </div>
            </div>

            {request.triagem_status && (
              <Badge
                className={
                  request.triagem_status === 'aprovada'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : request.triagem_status === 'reprovada'
                      ? 'bg-red-100 text-red-800 border-red-300'
                      : 'bg-amber-100 text-amber-800 border-amber-300'
                }
              >
                {request.triagem_status === 'aprovada'
                  ? 'Triagem Aprovada'
                  : request.triagem_status === 'reprovada'
                    ? 'Triagem com Pendências'
                    : 'Pendente de Triagem'}
              </Badge>
            )}
          </div>
        </DialogHeader>

        {/* Corpo com Rolagem */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs [scrollbar-width:thin]">
          {/* Card Resumo do Solicitante */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="text-[11px] text-slate-500 font-medium block">
                Associado Titular:
              </span>
              <span className="font-bold text-slate-900 text-sm block truncate">
                {request.member_nome}
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                CPF: {formatCpf(request.member_cpf)}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-slate-500 font-medium block">
                Protocolo / Data:
              </span>
              <span className="font-mono text-slate-700 block truncate">#{request.id}</span>
              <span className="text-[11px] text-slate-500">
                Criado em {new Date(request.created).toLocaleDateString('pt-BR')}
              </span>
            </div>

            <div>
              <span className="text-[11px] text-slate-500 font-medium block">
                Responsável pela Triagem:
              </span>
              <span className="font-semibold text-teal-800 block truncate">
                {atendenteNome || 'Perfil Atendente'}
              </span>
              <span className="text-[10px] text-slate-400">Etapa anterior à aprovação final</span>
            </div>
          </div>

          {/* Seção 1: Checklist de Preenchimento */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <FileCheck className="h-4 w-4 text-teal-600" />
                <span>1. Conferência do Preenchimento do Requerimento</span>
              </h4>
              <span className="text-[11px] text-slate-400 font-medium">
                Todos os campos obrigatórios e consistentes
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
              {checklistItems
                .filter((i) => i.categoria === 'preenchimento')
                .map((item) => {
                  const isOk = checks[item.id] === true
                  const isNotOk = checks[item.id] === false

                  return (
                    <div
                      key={item.id}
                      className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                        isNotOk ? 'bg-red-50/40' : isOk ? 'bg-slate-50/20' : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-800 text-xs">{item.label}</span>
                          {item.obrigatorio && (
                            <span className="text-[10px] text-red-600 font-semibold">
                              *obrigatório
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {item.descricao}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant={isOk ? 'default' : 'outline'}
                          onClick={() => handleToggleCheck(item.id, true)}
                          className={`h-7 px-2.5 text-xs gap-1 font-medium ${
                            isOk
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'text-slate-600 border-slate-300 hover:bg-emerald-50 hover:text-emerald-700'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>OK</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant={isNotOk ? 'destructive' : 'outline'}
                          onClick={() => handleToggleCheck(item.id, false)}
                          className={`h-7 px-2.5 text-xs gap-1 font-medium ${
                            isNotOk
                              ? 'bg-red-600 hover:bg-red-700 text-white'
                              : 'text-slate-600 border-slate-300 hover:bg-red-50 hover:text-red-700'
                          }`}
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Não OK</span>
                        </Button>
                      </div>
                    </div>
                  )
                })}
            </div>
          </div>

          {/* Seção 2: Checklist de Documentos Obrigatórios */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-teal-600" />
                <span>2. Conferência de Documentos Obrigatórios Anexados</span>
              </h4>
              <span className="text-[11px] text-slate-400 font-medium">
                Regra por tipo de auxílio (v0.0.76)
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
              {checklistItems
                .filter((i) => i.categoria === 'documentos')
                .map((item) => {
                  const isOk = checks[item.id] === true
                  const isNotOk = checks[item.id] === false
                  const hasFile = !!item.arquivoFilename
                  const isOpening = openingDocId === item.arquivoFilename

                  return (
                    <div
                      key={item.id}
                      className={`p-3 flex items-center justify-between gap-3 transition-colors ${
                        isNotOk ? 'bg-red-50/40' : isOk ? 'bg-slate-50/20' : ''
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-800 text-xs">{item.label}</span>
                          {item.obrigatorio && (
                            <span className="text-[10px] text-red-600 font-semibold">
                              *obrigatório
                            </span>
                          )}
                          {!hasFile && (
                            <Badge
                              variant="outline"
                              className="text-[10px] px-1 py-0 bg-red-50 text-red-700 border-red-200"
                            >
                              Não anexado
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2 mt-1">
                          {hasFile ? (
                            <button
                              type="button"
                              onClick={() => handleOpenDoc(item.arquivoFilename, item.label)}
                              disabled={isOpening}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 hover:underline cursor-pointer"
                            >
                              {isOpening ? (
                                <Loader2 className="h-3 w-3 animate-spin text-teal-600" />
                              ) : (
                                <ExternalLink className="h-3 w-3 text-teal-600" />
                              )}
                              <span>Visualizar documento anexado</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-amber-700 italic flex items-center gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Nenhum arquivo enviado pelo solicitante
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant={isOk ? 'default' : 'outline'}
                          onClick={() => handleToggleCheck(item.id, true)}
                          className={`h-7 px-2.5 text-xs gap-1 font-medium ${
                            isOk
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'text-slate-600 border-slate-300 hover:bg-emerald-50 hover:text-emerald-700'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>OK</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant={isNotOk ? 'destructive' : 'outline'}
                          onClick={() => handleToggleCheck(item.id, false)}
                          className={`h-7 px-2.5 text-xs gap-1 font-medium ${
                            isNotOk
                              ? 'bg-red-600 hover:bg-red-700 text-white'
                              : 'text-slate-600 border-slate-300 hover:bg-red-50 hover:text-red-700'
                          }`}
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Não OK</span>
                        </Button>
                      </div>
                    </div>
                  )
                })}
            </div>
          </div>

          {/* Resultado Preliminar / Caixa de Pendências */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              isTriagemAprovada
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                : 'border-amber-300 bg-amber-50/70 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-3">
              {isTriagemAprovada ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between">
                  <h5 className="font-bold text-xs uppercase tracking-wider">
                    {isTriagemAprovada
                      ? 'Triagem aprovada — pronto para aprovação'
                      : `Triagem com ${pendingItems.length} pendência(s) detectada(s)`}
                  </h5>
                  <span className="text-[11px] font-semibold">
                    {isTriagemAprovada ? 'Conformidade 100%' : 'Requer correções'}
                  </span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {isTriagemAprovada
                    ? 'Todos os itens foram verificados e validados pela Atendente. O requerimento está liberado para análise e aprovação formal pelos Diretores.'
                    : 'Há itens marcados como não conformes. O resultado será registrado como "Triagem reprovada" e tanto a Atendente quanto os Diretores receberão notificação no sino com as pendências.'}
                </p>

                {pendingItems.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-amber-200 space-y-1">
                    <span className="text-[11px] font-bold text-amber-900 block">
                      Pendências marcadas no checklist:
                    </span>
                    <ul className="list-disc list-inside text-[11px] text-amber-900 space-y-0.5">
                      {pendingItems.map((p) => (
                        <li key={p.id}>
                          <strong>{p.label}</strong> (
                          {p.categoria === 'documentos' ? 'Documento' : 'Preenchimento'})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {/* Campo de Observação e Detalhes da Pendência */}
            <div className="mt-3 pt-3 border-t border-slate-200/60 space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700 block">
                Observações da Atendente / Detalhamento das Pendências:
              </label>
              <Textarea
                rows={2}
                value={observacaoPendencia}
                onChange={(e) => setObservacaoPendencia(e.target.value)}
                placeholder="Ex: Documento de identidade ilegível; faltou certidão de casamento atualizada; endereço divergente..."
                className="text-xs bg-white resize-none"
              />
            </div>
          </div>
        </div>

        {/* Rodapé com Ações Claras */}
        <DialogFooter className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Fechar
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleSaveTriagem('reprovada')}
              disabled={saving}
              className="text-red-700 border-red-300 hover:bg-red-50 hover:text-red-800 gap-1.5"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-red-600" />
              )}
              <span>Registrar Triagem Reprovada</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => handleSaveTriagem('aprovada')}
              disabled={saving || !isTriagemAprovada}
              className="bg-teal-700 hover:bg-teal-800 text-white gap-1.5 font-semibold"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>Triagem Aprovada — Pronto p/ Aprovação</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
export default BenefitTriagemModal
