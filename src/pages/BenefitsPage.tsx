import React, { useState, useEffect, useCallback } from 'react'
import {
  FileCheck,
  Search,
  Check,
  X,
  Clock,
  Printer,
  Archive,
  Loader2,
  ExternalLink,
  Baby,
  Cross,
  Eye,
  HeartHandshake,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { printDedicatedHtml } from '@/lib/printHelper'
import { useAuth } from '@/contexts/AuthContext'
import {
  getBenefitRequests,
  approveBenefitRequest,
  rejectBenefitRequest,
  getBenefitRequestFileUrl,
  BENEFIT_TYPE_LABELS,
  SACCAMPEC_INFO,
} from '@/services/benefitRequests'
import { BenefitRequest, BenefitRequestTipo, BenefitRequestStatus } from '@/types/association'

export default function BenefitsPage() {
  const { toast } = useToast()
  const { user } = useAuth()

  // Gestão de Requerimentos de Benefícios (Funeral Cônjuge, Natalidade, Solidariedade)
  const [requests, setRequests] = useState<BenefitRequest[]>([])
  const [requestsLoading, setRequestsLoading] = useState(false)
  const [requestFilterStatus, setRequestFilterStatus] = useState<BenefitRequestStatus | 'todos'>(
    'todos',
  )
  const [requestFilterTipo, setRequestFilterTipo] = useState<
    'todos' | 'funeral_conjuge' | 'natalidade' | 'solidariedade'
  >('todos')
  const [requestSearch, setRequestSearch] = useState('')

  // Modal de Detalhe e Decisão do Requerimento
  const [selectedRequest, setSelectedRequest] = useState<BenefitRequest | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [motivoRejeicao, setMotivoRejeicao] = useState('')
  const [actionLoading, setActionLoading] = useState(false)

  const fetchRequestsList = useCallback(async () => {
    try {
      setRequestsLoading(true)
      const res = await getBenefitRequests({
        status: requestFilterStatus,
        tipo: requestFilterTipo === 'todos' ? undefined : (requestFilterTipo as BenefitRequestTipo),
        search: requestSearch,
        perPage: 50,
      })
      // A fila de benefícios é usada exclusivamente pelos 3 auxílios estatutários ativos
      // funeral_titular apenas registra falecimento na Área do Associado
      const filtered = res.items.filter((item) => item.tipo !== 'funeral_titular')
      setRequests(filtered)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar requerimentos',
        description: 'Não foi possível buscar as solicitações.',
        variant: 'destructive',
      })
    } finally {
      setRequestsLoading(false)
    }
  }, [requestFilterStatus, requestFilterTipo, requestSearch, toast])

  useEffect(() => {
    fetchRequestsList()
  }, [fetchRequestsList])

  // Contadores para os cards do topo
  const totalCount = requests.length
  const pendentesCount = requests.filter((r) => r.status === 'pendente').length
  const aprovadasCount = requests.filter((r) => r.status === 'aprovada').length
  const rejeitadasCount = requests.filter((r) => r.status === 'rejeitada').length

  // Aprovação com arquivamento automático na pasta de documentos
  const handleApprove = async (req: BenefitRequest) => {
    if (
      !confirm(
        `Confirma a APROVAÇÃO do requerimento de ${BENEFIT_TYPE_LABELS[req.tipo]?.nomeCurto || 'Benefício'} para ${req.member_nome}?\n\nOs documentos anexados serão automaticamente arquivados na pasta de Documentos do Associado.`,
      )
    ) {
      return
    }

    setActionLoading(true)
    try {
      const res = await approveBenefitRequest(req, user?.name || user?.email || 'Operador')
      toast({
        title: 'Requerimento Aprovado!',
        description: `Benefício concedido com sucesso. ${res.archivedDocsCount} documento(s) arquivado(s) na pasta do associado.`,
      })
      setDetailModalOpen(false)
      fetchRequestsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao aprovar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  // Rejeição de solicitação
  const handleReject = async (req: BenefitRequest) => {
    if (!motivoRejeicao.trim()) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Informe o motivo da rejeição da solicitação.',
        variant: 'destructive',
      })
      return
    }

    setActionLoading(true)
    try {
      await rejectBenefitRequest(
        req.id,
        motivoRejeicao.trim(),
        user?.name || user?.email || 'Operador',
      )
      toast({
        title: 'Requerimento Rejeitado',
        description: 'A solicitação foi marcada como rejeitada.',
      })
      setRejecting(false)
      setMotivoRejeicao('')
      setDetailModalOpen(false)
      fetchRequestsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao rejeitar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    } finally {
      setActionLoading(false)
    }
  }

  // Impressão oficial do Requerimento Selecionado
  const handlePrintRequest = async (req: BenefitRequest) => {
    try {
      const meta = BENEFIT_TYPE_LABELS[req.tipo]
      if (!meta) return

      const dataEmissao = new Date(req.created).toLocaleString('pt-BR')
      const dataFatoFormatada = req.data_fato
        ? new Date(req.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
        : '—'
      const dataAdesaoFormatada = req.member_adesao
        ? new Date(req.member_adesao + 'T00:00:00').toLocaleDateString('pt-BR')
        : 'Não informada'

      let dadosEspecificosHtml = ''
      if (req.tipo === 'funeral_conjuge') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Cônjuge Falecido</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome do Cônjuge:</span>
                <span class="data-value">${req.nome_conjuge || '—'}</span>
              </div>
              <div>
                <span class="data-label">CPF do Cônjuge:</span>
                <span class="data-value mono">${req.cpf_conjuge ? formatCpf(req.cpf_conjuge) : '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Falecimento:</span>
                <span class="data-value">${req.data_falecimento ? new Date(req.data_falecimento + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (req.tipo === 'natalidade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Recém-Nascido</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome da Criança:</span>
                <span class="data-value">${req.nome_filho || '—'}</span>
              </div>
              <div>
                <span class="data-label">Nome da Mãe:</span>
                <span class="data-value">${req.nome_mae || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Nascimento:</span>
                <span class="data-value">${req.data_nascimento_filho ? new Date(req.data_nascimento_filho + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (req.tipo === 'solidariedade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Detalhes da Ocorrência</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Tipo de Ocorrência:</span>
                <span class="data-value">${req.tipo_ocorrencia || '—'}</span>
              </div>
              <div>
                <span class="data-label">Número do Boletim (B.O.):</span>
                <span class="data-value mono">${req.numero_boletim || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data do Fato:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Descrição:</span>
                <span class="data-value" style="font-weight: normal;">${req.descricao_fato || '—'}</span>
              </div>
            </div>
          </div>
        `
      }

      const html = `
        <div class="print-container">
          <div class="inst-header">
            <div class="inst-header-left">
              <img src="${SACCAMPEC_INFO.logoUrl}" alt="Logo SACCAMPEC" class="inst-logo" />
              <div class="inst-titles">
                <h1>${SACCAMPEC_INFO.nome}</h1>
                <p>CNPJ: ${SACCAMPEC_INFO.cnpj} &bull; ${SACCAMPEC_INFO.endereco} &bull; ${SACCAMPEC_INFO.cidadeUf}</p>
                <h2>${meta.tituloOficial}</h2>
              </div>
            </div>
            <div class="inst-meta">
              <div>Protocolo: <strong class="font-mono">${req.id}</strong></div>
              <div>Status: <strong>${req.status.toUpperCase()}</strong></div>
              <div>Emissão: <strong>${dataEmissao}</strong></div>
            </div>
          </div>

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">1. Dados Pessoais do Titular Solicitante</h3>
              <span class="badge-pill badge-pill-success">${getCategoriaLabel(req.member_categoria, true)}</span>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome Completo:</span>
                <span class="data-value">${req.member_nome}</span>
              </div>
              <div>
                <span class="data-label">CPF:</span>
                <span class="data-value mono">${formatCpf(req.member_cpf)}</span>
              </div>
              <div>
                <span class="data-label">Data de Adesão:</span>
                <span class="data-value">${dataAdesaoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Telefone:</span>
                <span class="data-value">${req.member_telefone || '—'}</span>
              </div>
              <div>
                <span class="data-label">E-mail:</span>
                <span class="data-value">${req.member_email || '—'}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Endereço:</span>
                <span class="data-value">${req.member_endereco || 'Não informado'}</span>
              </div>
            </div>
          </div>

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Banco:</span>
                <span class="data-value">${req.banco || 'Não informado'}</span>
              </div>
              <div>
                <span class="data-label">Agência:</span>
                <span class="data-value">${req.agencia || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Conta:</span>
                <span class="data-value">${req.conta ? `${req.conta}${req.dgconta ? `-${req.dgconta}` : ''}` : 'Não informada'}</span>
              </div>
              <div class="col-span-2">
                <span class="data-label">Chave PIX (${(req.tipo_chave_pix || 'PIX').toUpperCase()}):</span>
                <span class="data-value mono">${req.chave_pix || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Valor Solicitado:</span>
                <span class="data-value">${req.valor_solicitado ? `R$ ${req.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Tabela Oficial'}</span>
              </div>
            </div>
          </div>

          ${dadosEspecificosHtml}

          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">4. Auditoria de Prazos Estatutários</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Data do Fato Gerador:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Carência (180 dias):</span>
                <span class="data-value">${req.carencia_valida ? `✓ Cumprida (${req.carencia_dias_cumpridos} dias)` : `✗ Não cumprida (${req.carencia_dias_cumpridos} dias)`}</span>
              </div>
              <div>
                <span class="data-label">Prescrição (${meta.prazoPrescricaoDesc}):</span>
                <span class="data-value">${req.prescricao_valida ? `✓ Regular (${req.prescricao_dias_decorridos} dias decorridos)` : `✗ Prescrito (${req.prescricao_dias_decorridos} dias)`}</span>
              </div>
            </div>
          </div>

          <div class="signatures-block">
            <div class="signatures-grid">
              <div>
                <div class="signature-line">${req.member_nome}</div>
                <div class="signature-role">Assinatura do Associado Solicitante</div>
              </div>
              <div>
                <div class="signature-line">${req.decidido_por || 'Diretoria SACCAMPEC'}</div>
                <div class="signature-role">Parecer / Homologação Oficial</div>
              </div>
            </div>
            <div class="doc-footer-note">
              Requerimento Oficial SACCAMPEC &bull; Protocolo ${req.id} &bull; Impresso em ${new Date().toLocaleString('pt-BR')}
            </div>
          </div>
        </div>
      `

      await printDedicatedHtml(html, {
        title: `Requerimento_${req.tipo}_${req.member_nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: true,
        pageMargins: '6mm 10mm',
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao imprimir',
        description: 'Não foi possível disparar a impressão.',
        variant: 'destructive',
      })
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <FileCheck className="h-7 w-7 text-[#2E9E6B]" />
            Requerimentos de Benefícios
          </h2>
          <p className="text-sm text-slate-500">
            Fila de análise e homologação estatutária dos auxílios: Funeral do Cônjuge, Natalidade e
            Solidariedade.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchRequestsList}
          disabled={requestsLoading}
          className="text-xs h-9 gap-1.5 self-start sm:self-auto"
        >
          {requestsLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Clock className="h-3.5 w-3.5" />
          )}
          <span>Atualizar Fila</span>
        </Button>
      </div>

      {/* Cards de Contadores de Status */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">
            Total na Fila
          </span>
          <span className="text-2xl font-bold text-[#0F3A4D] mt-1 block">{totalCount}</span>
          <span className="text-[11px] text-slate-400">Auxílios solicitados</span>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-xs">
          <span className="text-xs font-semibold text-amber-800 uppercase tracking-wider block">
            Pendentes de Análise
          </span>
          <span className="text-2xl font-bold text-amber-700 mt-1 block">{pendentesCount}</span>
          <span className="text-[11px] text-amber-600">Aguardando parecer</span>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-xs">
          <span className="text-xs font-semibold text-emerald-800 uppercase tracking-wider block">
            Aprovados
          </span>
          <span className="text-2xl font-bold text-emerald-700 mt-1 block">{aprovadasCount}</span>
          <span className="text-[11px] text-emerald-600">Documentos arquivados</span>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/40 p-4 shadow-xs">
          <span className="text-xs font-semibold text-red-800 uppercase tracking-wider block">
            Rejeitados
          </span>
          <span className="text-2xl font-bold text-red-700 mt-1 block">{rejeitadasCount}</span>
          <span className="text-[11px] text-red-600">Com justificativa</span>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Buscar associado, CPF ou motivo..."
              value={requestSearch}
              onChange={(e) => setRequestSearch(e.target.value)}
              className="pl-9 h-9 text-xs"
            />
          </div>

          <Select
            value={requestFilterStatus}
            onValueChange={(val: BenefitRequestStatus | 'todos') => setRequestFilterStatus(val)}
          >
            <SelectTrigger className="w-36 h-9 text-xs">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Status</SelectItem>
              <SelectItem value="pendente">Pendente</SelectItem>
              <SelectItem value="aprovada">Aprovada</SelectItem>
              <SelectItem value="rejeitada">Rejeitada</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={requestFilterTipo}
            onValueChange={(val: 'todos' | 'funeral_conjuge' | 'natalidade' | 'solidariedade') =>
              setRequestFilterTipo(val)
            }
          >
            <SelectTrigger className="w-52 h-9 text-xs">
              <SelectValue placeholder="Tipo de Auxílio" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os Auxílios</SelectItem>
              <SelectItem value="funeral_conjuge">Funeral do Cônjuge</SelectItem>
              <SelectItem value="natalidade">Natalidade</SelectItem>
              <SelectItem value="solidariedade">Solidariedade</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <span className="text-xs text-slate-500 font-medium">
          Exibindo {requests.length} registro(s)
        </span>
      </div>

      {/* Listagem de Requerimentos */}
      {requestsLoading ? (
        <div className="p-12 text-center text-slate-500">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-teal-700 mb-2" />
          Carregando requerimentos de benefícios...
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-12 text-center text-slate-500">
          <FileCheck className="mx-auto h-10 w-10 text-slate-400 mb-2" />
          <p className="font-bold text-slate-700 text-sm">
            Nenhum requerimento de benefício encontrado.
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Solicitações enviadas pela Área do Associado aparecerão nesta fila de análise.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Benefício</th>
                  <th className="py-3 px-4">Associado Solicitante</th>
                  <th className="py-3 px-4">Data do Fato</th>
                  <th className="py-3 px-4">Prazos Estatutários</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Enviado em</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((req) => {
                  const meta = BENEFIT_TYPE_LABELS[req.tipo]
                  return (
                    <tr key={req.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {req.tipo === 'funeral_conjuge' && (
                            <Cross className="h-4 w-4 text-teal-800 shrink-0" />
                          )}
                          {req.tipo === 'natalidade' && (
                            <Baby className="h-4 w-4 text-pink-600 shrink-0" />
                          )}
                          {req.tipo === 'solidariedade' && (
                            <HeartHandshake className="h-4 w-4 text-emerald-700 shrink-0" />
                          )}
                          <div>
                            <span className="font-bold text-slate-900 block">
                              {meta?.nomeCurto || req.tipo}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              ID: {req.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div>
                          <span className="font-semibold text-slate-900 block">
                            {req.member_nome}
                          </span>
                          <span className="text-[11px] text-slate-500 font-mono">
                            CPF: {formatCpf(req.member_cpf)}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-800 font-medium">
                        {req.data_fato
                          ? new Date(req.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
                          : '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-0.5 text-[10px]">
                          <span
                            className={`inline-block font-semibold ${req.carencia_valida ? 'text-emerald-700' : 'text-red-600'}`}
                          >
                            Carência 180d: {req.carencia_valida ? 'OK' : 'Violada'}
                          </span>
                          <br />
                          <span
                            className={`inline-block font-semibold ${req.prescricao_valida ? 'text-emerald-700' : 'text-red-600'}`}
                          >
                            Prescrição: {req.prescricao_valida ? 'OK' : 'Violada'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          className={
                            req.status === 'pendente'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : req.status === 'aprovada'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : 'bg-red-100 text-red-800 border-red-300'
                          }
                        >
                          {req.status === 'pendente'
                            ? 'Pendente'
                            : req.status === 'aprovada'
                              ? 'Aprovada'
                              : 'Rejeitada'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {new Date(req.created).toLocaleString('pt-BR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSelectedRequest(req)
                              setRejecting(false)
                              setDetailModalOpen(true)
                            }}
                            className="h-7 text-xs gap-1 border-slate-300"
                          >
                            <Eye className="h-3.5 w-3.5 text-teal-800" />
                            <span>Ver Detalhes</span>
                          </Button>

                          <Button
                            size="icon"
                            variant="ghost"
                            title="Imprimir Requerimento Oficial"
                            onClick={() => handlePrintRequest(req)}
                            className="h-7 w-7 text-slate-600 hover:bg-slate-100"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Detalhes e Decisão do Requerimento */}
      {selectedRequest && (
        <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6">
            <DialogHeader className="border-b border-slate-200 pb-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-800 text-white shrink-0">
                    <FileCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold text-slate-900">
                        {BENEFIT_TYPE_LABELS[selectedRequest.tipo]?.tituloOficial ||
                          'Requerimento de Benefício'}
                      </DialogTitle>
                      <Badge
                        className={
                          selectedRequest.status === 'pendente'
                            ? 'bg-amber-100 text-amber-800'
                            : selectedRequest.status === 'aprovada'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                        }
                      >
                        {selectedRequest.status.toUpperCase()}
                      </Badge>
                    </div>
                    <DialogDescription className="text-xs text-slate-500">
                      Protocolo: <span className="font-mono">{selectedRequest.id}</span> &bull;{' '}
                      Enviado por {selectedRequest.solicitado_por || 'Área do Associado'} em{' '}
                      {new Date(selectedRequest.created).toLocaleString('pt-BR')}
                    </DialogDescription>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handlePrintRequest(selectedRequest)}
                  className="gap-1.5 text-xs shrink-0"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimir</span>
                </Button>
              </div>
            </DialogHeader>

            <div className="space-y-4 py-3 text-xs">
              {/* Bloco 1: Associado */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  1. Dados Pessoais do Associado Titular
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500 block">Nome:</span>
                    <strong className="text-slate-900">{selectedRequest.member_nome}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">CPF:</span>
                    <strong className="font-mono text-slate-900">
                      {formatCpf(selectedRequest.member_cpf)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Data de Adesão:</span>
                    <span>
                      {selectedRequest.member_adesao
                        ? new Date(selectedRequest.member_adesao + 'T00:00:00').toLocaleDateString(
                            'pt-BR',
                          )
                        : 'Não informada'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Telefone:</span>
                    <span>{selectedRequest.member_telefone || '—'}</span>
                  </div>
                </div>
              </div>

              {/* Bloco 2: Bancários e PIX */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-slate-500 block">Banco:</span>
                    <strong>{selectedRequest.banco || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Agência / Conta:</span>
                    <span>
                      {selectedRequest.agencia || '—'} / {selectedRequest.conta || '—'}
                      {selectedRequest.dgconta ? `-${selectedRequest.dgconta}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Chave PIX:</span>
                    <span className="font-mono font-semibold">
                      {selectedRequest.chave_pix || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Valor Solicitado:</span>
                    <span>
                      {selectedRequest.valor_solicitado
                        ? `R$ ${selectedRequest.valor_solicitado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                        : 'Conforme Tabela'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 3: Dados Específicos do Fato */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  3. Dados Específicos do Benefício
                </p>

                {selectedRequest.tipo === 'funeral_conjuge' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Cônjuge Falecido:</span>
                      <strong>{selectedRequest.nome_conjuge || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">CPF do Cônjuge:</span>
                      <strong className="font-mono">
                        {selectedRequest.cpf_conjuge ? formatCpf(selectedRequest.cpf_conjuge) : '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data de Falecimento:</span>
                      <span>
                        {selectedRequest.data_falecimento
                          ? new Date(
                              selectedRequest.data_falecimento + 'T00:00:00',
                            ).toLocaleDateString('pt-BR')
                          : '—'}
                      </span>
                    </div>
                  </div>
                )}

                {selectedRequest.tipo === 'natalidade' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Nome da Criança:</span>
                      <strong>{selectedRequest.nome_filho || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nome da Mãe:</span>
                      <strong>{selectedRequest.nome_mae || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data de Nascimento:</span>
                      <span>
                        {selectedRequest.data_nascimento_filho
                          ? new Date(
                              selectedRequest.data_nascimento_filho + 'T00:00:00',
                            ).toLocaleDateString('pt-BR')
                          : '—'}
                      </span>
                    </div>
                  </div>
                )}

                {selectedRequest.tipo === 'solidariedade' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <span className="text-slate-500 block">Tipo de Ocorrência:</span>
                      <strong>{selectedRequest.tipo_ocorrencia || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nº Boletim de Ocorrência:</span>
                      <strong className="font-mono">{selectedRequest.numero_boletim || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Data do Fato:</span>
                      <span>
                        {selectedRequest.data_fato
                          ? new Date(selectedRequest.data_fato + 'T00:00:00').toLocaleDateString(
                              'pt-BR',
                            )
                          : '—'}
                      </span>
                    </div>
                    {selectedRequest.descricao_fato && (
                      <div className="col-span-3 pt-1">
                        <span className="text-slate-500 block">Descrição:</span>
                        <p className="text-slate-700">{selectedRequest.descricao_fato}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bloco 4: Auditoria de Prazos */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  4. Auditoria de Prazos Estatutários
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    className={`rounded p-2 border ${
                      selectedRequest.carencia_valida
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <strong>Carência (180 dias): </strong>
                    <span>
                      {selectedRequest.carencia_valida ? 'Cumprida' : 'Violada'} (
                      {selectedRequest.carencia_dias_cumpridos} dias cumpridos)
                    </span>
                  </div>

                  <div
                    className={`rounded p-2 border ${
                      selectedRequest.prescricao_valida
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    }`}
                  >
                    <strong>Prescrição Estatutária: </strong>
                    <span>
                      {selectedRequest.prescricao_valida ? 'Regular' : 'Prescrito'} (
                      {selectedRequest.prescricao_dias_decorridos} dias decorridos do fato)
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 5: Documentos Anexados com Link de Abertura */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <Archive className="h-4 w-4 text-teal-700" />
                  5. Documentos Anexados (com Marca d&apos;Água e Prontos para Arquivo)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedRequest.doc_solicitante && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_solicitante,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Doc. Solicitante (RG/CPF)</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_obito && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_obito,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Óbito</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_casamento_uniao && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_casamento_uniao,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Casamento / União Estável</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_nascimento && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_nascimento,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Certidão de Nascimento</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}

                  {selectedRequest.doc_boletim_ocorrencia && (
                    <a
                      href={getBenefitRequestFileUrl(
                        selectedRequest,
                        selectedRequest.doc_boletim_ocorrencia,
                        true,
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 text-slate-800"
                    >
                      <span className="truncate">Boletim de Ocorrência</span>
                      <ExternalLink className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                    </a>
                  )}
                </div>
              </div>

              {/* Decisão / Motivo se rejeitada */}
              {selectedRequest.motivo_decisao && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
                  <p className="font-bold">Motivo da Decisão / Rejeição:</p>
                  <p className="mt-1">{selectedRequest.motivo_decisao}</p>
                  <p className="text-[10px] text-red-700 mt-1">
                    Decidido por: {selectedRequest.decidido_por} em{' '}
                    {selectedRequest.data_decisao
                      ? new Date(selectedRequest.data_decisao).toLocaleString('pt-BR')
                      : '—'}
                  </p>
                </div>
              )}

              {/* Caixa de Justificativa de Rejeição */}
              {rejecting && (
                <div className="rounded-lg border border-red-300 bg-red-50/50 p-3 space-y-2">
                  <label className="font-bold text-red-900 block">Justificativa da Rejeição:</label>
                  <Textarea
                    rows={2}
                    value={motivoRejeicao}
                    onChange={(e) => setMotivoRejeicao(e.target.value)}
                    placeholder="Informe o motivo formal do indeferimento estatutário..."
                    className="text-xs bg-white"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setRejecting(false)}
                      className="h-8 text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={actionLoading || !motivoRejeicao.trim()}
                      onClick={() => handleReject(selectedRequest)}
                      className="h-8 text-xs"
                    >
                      Confirmar Rejeição
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDetailModalOpen(false)}
                disabled={actionLoading}
              >
                Fechar
              </Button>

              {selectedRequest.status === 'pendente' && !rejecting && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRejecting(true)}
                    disabled={actionLoading}
                    className="text-red-600 border-red-200 hover:bg-red-50 gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    Rejeitar Pedido
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleApprove(selectedRequest)}
                    disabled={actionLoading}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white gap-1"
                  >
                    {actionLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Aprovar e Arquivar Documentos
                  </Button>
                </div>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
