import React, { useState, useEffect, useCallback } from 'react'
import {
  Inbox,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  UserCheck,
  Search,
  Loader2,
  Scale,
  DollarSign,
  Calendar,
  ExternalLink,
  PenTool,
  FileText,
  FileCheck,
  Eye,
  ThumbsUp,
  Gavel,
  History,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { SolicitacaoExclusao, Member } from '@/types/association'
import {
  getSolicitacoesExclusao,
  atualizarStatusSolicitacao,
  getSolicitacaoFileUrl,
  avancarEstagioSolicitacao,
  getEstagioAtual,
  FLUXO_ESTAGIOS,
} from '@/services/solicitacoesExclusao'
import { getMemberById } from '@/services/members'
import { formatCpf } from '@/lib/cpf'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { MemberExclusaoEtapasModal } from '@/components/MemberExclusaoEtapasModal'
import { useAuth } from '@/contexts/AuthContext'
import { HistoricoAprovacoesSection } from '@/components/HistoricoAprovacoesSection'
import { getExclusaoHistoricoPdfUrl } from '@/services/historicoAprovacoes'

export interface FilaSolicitacoesExclusaoSectionProps {
  onSolicitacaoAtendida?: () => void
}

export function FilaSolicitacoesExclusaoSection({
  onSolicitacaoAtendida,
}: FilaSolicitacoesExclusaoSectionProps) {
  const { toast } = useToast()
  const { user } = useAuth()

  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoExclusao[]>([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<
    'ativos' | 'em_revisao' | 'aprovada_1' | 'aprovada_2' | 'atendida' | 'recusada' | 'todos'
  >('ativos')
  const [search, setSearch] = useState('')

  // Diálogo de avanço de estágio (Revisão / 1ª Aprovação / 2ª Aprovação)
  const [dialogAvancarOpen, setDialogAvancarOpen] = useState(false)
  const [solicitacaoParaAvancar, setSolicitacaoParaAvancar] = useState<SolicitacaoExclusao | null>(
    null,
  )
  const [observacaoEstagio, setObservacaoEstagio] = useState('')
  const [salvandoEstagio, setSalvandoEstagio] = useState(false)

  // Modal de Exclusão em Etapas para atender solicitação
  const [modalAtenderOpen, setModalAtenderOpen] = useState(false)
  const [selectedSolicitacao, setSelectedSolicitacao] = useState<SolicitacaoExclusao | null>(null)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [loadingMember, setLoadingMember] = useState(false)

  // Diálogo de Recusa
  const [dialogRecusarOpen, setDialogRecusarOpen] = useState(false)
  const [solicitacaoParaRecusar, setSolicitacaoParaRecusar] = useState<SolicitacaoExclusao | null>(
    null,
  )
  const [motivoRecusa, setMotivoRecusa] = useState('')
  const [salvandoRecusa, setSalvandoRecusa] = useState(false)

  // Estado para visualização de anexo via blob autenticado
  const [loadingFileId, setLoadingFileId] = useState<string | null>(null)

  const handleVisualizarArquivo = async (
    sol: SolicitacaoExclusao,
    field: 'assinatura' | 'documento',
  ) => {
    const filename = sol[field]
    if (!filename) return

    const url = getSolicitacaoFileUrl(sol, field)
    if (!url) return

    const loadKey = `${sol.id}-${field}`
    setLoadingFileId(loadKey)
    try {
      await openBackendFileUrl(url, { filename })
    } catch (err) {
      console.error('Erro ao abrir anexo da solicitação:', err)
      toast({
        title: 'Erro ao abrir anexo',
        description: 'Não foi possível carregar o anexo do servidor.',
        variant: 'destructive',
      })
    } finally {
      setLoadingFileId(null)
    }
  }

  const fetchSolicitacoes = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getSolicitacoesExclusao({
        status: statusFilter,
        search: search.trim() || undefined,
      })
      setSolicitacoes(res.items)
    } catch (err) {
      console.warn('Erro ao carregar solicitações de exclusão:', err)
      toast({
        title: 'Aviso',
        description: 'Não foi possível carregar a fila de solicitações de exclusão.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [statusFilter, search, toast])

  useEffect(() => {
    fetchSolicitacoes()
  }, [fetchSolicitacoes])

  const handleAbrirAtendimento = async (sol: SolicitacaoExclusao) => {
    setSelectedSolicitacao(sol)
    setLoadingMember(true)
    try {
      const m = await getMemberById(sol.member)
      setSelectedMember(m)
      setModalAtenderOpen(true)
    } catch (err) {
      toast({
        title: 'Associado não localizado',
        description: 'O associado vinculado a este pedido pode já ter sido excluído ou alterado.',
        variant: 'destructive',
      })
    } finally {
      setLoadingMember(false)
    }
  }

  const handleAbrirRecusa = (sol: SolicitacaoExclusao) => {
    setSolicitacaoParaRecusar(sol)
    setMotivoRecusa('')
    setDialogRecusarOpen(true)
  }

  const handleAbrirAvancar = (sol: SolicitacaoExclusao) => {
    setSolicitacaoParaAvancar(sol)
    setObservacaoEstagio('')
    setDialogAvancarOpen(true)
  }

  const handleConfirmarAvancar = async () => {
    if (!solicitacaoParaAvancar) return
    const estagio = getEstagioAtual(solicitacaoParaAvancar.status)
    if (!estagio || !estagio.proximo) return

    setSalvandoEstagio(true)
    try {
      const opNome = user?.nome_completo || user?.name || user?.email || 'Operador'
      const destino = estagio.proximo as 'em_revisao' | 'aprovada_1' | 'aprovada_2'
      await avancarEstagioSolicitacao({
        id: solicitacaoParaAvancar.id,
        destino,
        operadorNome: opNome,
        observacao: observacaoEstagio.trim(),
      })

      const proximoLabel =
        FLUXO_ESTAGIOS.find((e) => e.status === estagio.proximo)?.label || estagio.proximo
      toast({
        title: `Estágio avançado: ${proximoLabel}`,
        description: `Pedido de ${solicitacaoParaAvancar.member_nome} registrado em ${proximoLabel}.`,
      })

      setDialogAvancarOpen(false)
      fetchSolicitacoes()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao avançar estágio',
        description: err instanceof Error ? err.message : 'Falha ao registrar o estágio.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoEstagio(false)
    }
  }

  const handleConfirmarRecusa = async () => {
    if (!solicitacaoParaRecusar) return
    if (!motivoRecusa.trim()) {
      toast({
        title: 'Justificativa obrigatória',
        description: 'Informe o motivo da recusa da solicitação.',
        variant: 'destructive',
      })
      return
    }

    setSalvandoRecusa(true)
    try {
      const opNome = user?.nome_completo || user?.name || user?.email || 'Operador'
      await atualizarStatusSolicitacao({
        id: solicitacaoParaRecusar.id,
        status: 'recusada',
        operadorAtendimento: opNome,
        justificativaRecusa: motivoRecusa.trim(),
      })

      toast({
        title: 'Solicitação recusada',
        description: 'O pedido de exclusão foi marcado como recusado.',
      })

      setDialogRecusarOpen(false)
      fetchSolicitacoes()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao recusar solicitação',
        description: err instanceof Error ? err.message : 'Falha ao registrar recusa.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoRecusa(false)
    }
  }

  const emAndamentoCount = solicitacoes.filter((s) =>
    ['pendente', 'em_revisao', 'aprovada_1', 'aprovada_2'].includes(s.status),
  ).length

  return (
    <div className="space-y-4">
      {/* Barra de Filtros e Busca */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Inbox className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              Fila de Solicitações do Portal
              {emAndamentoCount > 0 && (
                <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-xs">
                  {emAndamentoCount} em andamento
                </Badge>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              Pedidos de desfiliação enviados online pelos associados — fluxo Revisão → 1ª Aprovação
              → 2ª Aprovação → Efetivação
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-40">
            <Select value={statusFilter} onValueChange={(val: any) => setStatusFilter(val)}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ativos" className="text-xs">
                  Em andamento (todos os estágios)
                </SelectItem>
                <SelectItem value="pendente" className="text-xs">
                  Pedidos Recebidos
                </SelectItem>
                <SelectItem value="em_revisao" className="text-xs">
                  Em Revisão
                </SelectItem>
                <SelectItem value="aprovada_1" className="text-xs">
                  1ª Aprovação
                </SelectItem>
                <SelectItem value="aprovada_2" className="text-xs">
                  2ª Aprovação
                </SelectItem>
                <SelectItem value="atendida" className="text-xs">
                  Atendidas / Efetivadas
                </SelectItem>
                <SelectItem value="recusada" className="text-xs">
                  Recusadas
                </SelectItem>
                <SelectItem value="todos" className="text-xs">
                  Todos os status
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="relative w-56">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Buscar por nome ou CPF..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 text-xs pl-8"
            />
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={fetchSolicitacoes}
            disabled={loading}
            className="h-9 text-xs"
          >
            Atualizar
          </Button>
        </div>
      </div>

      {/* Lista de Solicitações */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
            <Loader2 className="h-5 w-5 animate-spin text-teal-800" />
            <span>Carregando fila de solicitações...</span>
          </div>
        ) : solicitacoes.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-xs space-y-1">
            <Inbox className="h-8 w-8 mx-auto text-slate-300" />
            <p className="font-semibold text-slate-700">Nenhuma solicitação encontrada</p>
            <p className="text-slate-400">
              Não há pedidos de exclusão com os filtros selecionados no momento.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {solicitacoes.map((sol) => {
              const dataCriacaoFmt = sol.created
                ? new Date(sol.created).toLocaleString('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })
                : '-'

              return (
                <div
                  key={sol.id}
                  className="p-4 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 text-sm">{sol.member_nome}</span>
                      <span className="font-mono text-xs text-slate-500">
                        CPF: {formatCpf(sol.member_cpf)}
                      </span>
                      {(() => {
                        const estagio = getEstagioAtual(sol.status)
                        if (estagio) {
                          const badgeCls =
                            estagio.status === 'aprovada_2'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 text-[11px]'
                              : 'bg-amber-100 text-amber-900 border-amber-300 text-[11px]'
                          return <Badge className={badgeCls}>{estagio.label}</Badge>
                        }
                        return null
                      })()}
                      {sol.status === 'atendida' && (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[11px]">
                          Atendida / Efetivada
                        </Badge>
                      )}
                      {sol.status === 'recusada' && (
                        <Badge className="bg-red-100 text-red-800 border-red-300 text-[11px]">
                          Recusada
                        </Badge>
                      )}
                      <span className="text-[11px] text-slate-400">
                        • Solicitado em {dataCriacaoFmt}
                      </span>
                    </div>

                    {/* Trilha do fluxo: Revisão → 1ª Aprovação → 2ª Aprovação */}
                    {['pendente', 'em_revisao', 'aprovada_1', 'aprovada_2'].includes(
                      sol.status,
                    ) && (
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        {FLUXO_ESTAGIOS.map((e, i) => {
                          const idxAtual = FLUXO_ESTAGIOS.findIndex((x) => x.status === sol.status)
                          const feito = i < idxAtual
                          const atual = i === idxAtual
                          return (
                            <React.Fragment key={e.status}>
                              {i > 0 && <span className="text-slate-300">→</span>}
                              <span
                                className={
                                  atual
                                    ? 'px-1.5 py-0.5 rounded font-bold bg-teal-100 text-teal-900 border border-teal-300'
                                    : feito
                                      ? 'px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'px-1.5 py-0.5 rounded bg-slate-50 text-slate-400 border border-slate-200'
                                }
                              >
                                {e.label}
                              </span>
                            </React.Fragment>
                          )
                        })}
                      </div>
                    )}

                    {/* Histórico de estágios: quem, quando e observação */}
                    {(sol.revisado_por || sol.aprovacao1_por || sol.aprovacao2_por) && (
                      <div className="space-y-0.5">
                        {sol.revisado_por && (
                          <div className="text-[11px] text-slate-500">
                            <Eye className="h-3 w-3 inline mr-1 text-teal-700" />
                            Revisão: <strong>{sol.revisado_por}</strong>
                            {sol.data_revisao
                              ? ` em ${new Date(sol.data_revisao).toLocaleDateString('pt-BR')}`
                              : ''}
                            {sol.revisao_observacao ? ` — "${sol.revisao_observacao}"` : ''}
                          </div>
                        )}
                        {sol.aprovacao1_por && (
                          <div className="text-[11px] text-slate-500">
                            <ThumbsUp className="h-3 w-3 inline mr-1 text-teal-700" />
                            1ª Aprovação: <strong>{sol.aprovacao1_por}</strong>
                            {sol.aprovacao1_data
                              ? ` em ${new Date(sol.aprovacao1_data).toLocaleDateString('pt-BR')}`
                              : ''}
                            {sol.aprovacao1_observacao ? ` — "${sol.aprovacao1_observacao}"` : ''}
                          </div>
                        )}
                        {sol.aprovacao2_por && (
                          <div className="text-[11px] text-slate-500">
                            <Gavel className="h-3 w-3 inline mr-1 text-teal-700" />
                            2ª Aprovação: <strong>{sol.aprovacao2_por}</strong>
                            {sol.aprovacao2_data
                              ? ` em ${new Date(sol.aprovacao2_data).toLocaleDateString('pt-BR')}`
                              : ''}
                            {sol.aprovacao2_observacao ? ` — "${sol.aprovacao2_observacao}"` : ''}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="text-xs text-slate-700 space-y-1">
                      <div>
                        <strong className="text-slate-900">Motivo informado:</strong>{' '}
                        <span className="text-red-700 font-medium">{sol.motivo}</span>
                      </div>
                      {sol.observacoes && (
                        <div className="text-slate-600 bg-slate-50 p-2 rounded border border-slate-100 text-[11px]">
                          <strong>Obs. do associado:</strong> {sol.observacoes}
                        </div>
                      )}
                      {sol.verificacoes_resumo && (
                        <div className="text-[11px] text-amber-900 bg-amber-50/70 p-2 rounded border border-amber-200">
                          <strong>Verificações capturadas no pedido:</strong>{' '}
                          {sol.verificacoes_resumo}
                        </div>
                      )}

                      {/* Anexos de legalização do pedido (Assinatura e Documento com foto) */}
                      <div className="flex items-center gap-2 flex-wrap pt-1">
                        <span className="text-[11px] font-semibold text-slate-700 mr-1">
                          Anexos para legalização:
                        </span>

                        {sol.assinatura ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleVisualizarArquivo(sol, 'assinatura')}
                            disabled={loadingFileId === `${sol.id}-assinatura`}
                            className="h-7 text-[11px] border-teal-300 text-teal-800 hover:bg-teal-50 gap-1.5"
                          >
                            {loadingFileId === `${sol.id}-assinatura` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <PenTool className="h-3 w-3 text-teal-700" />
                            )}
                            <span>Ver Assinatura</span>
                            <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </Button>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-slate-100 text-slate-500 border-dashed"
                          >
                            Sem assinatura anexada
                          </Badge>
                        )}

                        {sol.documento ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleVisualizarArquivo(sol, 'documento')}
                            disabled={loadingFileId === `${sol.id}-documento`}
                            className="h-7 text-[11px] border-blue-300 text-blue-800 hover:bg-blue-50 gap-1.5"
                          >
                            {loadingFileId === `${sol.id}-documento` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <FileCheck className="h-3 w-3 text-blue-700" />
                            )}
                            <span>Ver Cópia do Documento</span>
                            <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                          </Button>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-slate-100 text-slate-500 border-dashed"
                          >
                            Sem documento anexado
                          </Badge>
                        )}
                      </div>

                      {/* Histórico de Aprovações (v0.0.344) — documento complementar a cada aprovação */}
                      <HistoricoAprovacoesSection
                        dadosBrutos={sol.historico_pdf_dados}
                        historicoPdfUrl={getExclusaoHistoricoPdfUrl(sol, sol.historico_pdf)}
                        historicoPdfNome={sol.historico_pdf || undefined}
                      />

                      {sol.atendido_por && (
                        <div className="text-[11px] text-slate-500">
                          Atendido/revisado por: <strong>{sol.atendido_por}</strong>
                          {sol.atendido_em
                            ? ` em ${new Date(sol.atendido_em).toLocaleDateString('pt-BR')}`
                            : ''}
                        </div>
                      )}
                      {sol.motivo_recusa && (
                        <div className="text-[11px] text-red-800 bg-red-50 p-1.5 rounded">
                          <strong>Justificativa da recusa:</strong> {sol.motivo_recusa}
                        </div>
                      )}
                    </div>
                  </div>

                  {(() => {
                    const estagio = getEstagioAtual(sol.status)
                    if (!estagio) return null
                    const ehAdminOuDiretoria =
                      user?.perfil === 'admin' || user?.perfil === 'diretoria'
                    const podeEfetivar = sol.status === 'aprovada_2' || ehAdminOuDiretoria
                    return (
                      <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                        {/* Avançar UM estágio: Revisão → 1ª → 2ª */}
                        {estagio.proximo && (
                          <Button
                            size="sm"
                            onClick={() => handleAbrirAvancar(sol)}
                            disabled={salvandoEstagio}
                            className="bg-teal-800 hover:bg-teal-900 text-white font-semibold text-xs h-8 gap-1.5 shadow-sm"
                          >
                            {estagio.status === 'pendente' ? (
                              <Search className="h-3.5 w-3.5" />
                            ) : (
                              <ThumbsUp className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {estagio.status === 'pendente' && 'Iniciar Revisão'}
                              {estagio.status === 'em_revisao' && 'Aprovar (1ª Aprovação)'}
                              {estagio.status === 'aprovada_1' && 'Aprovar (2ª Aprovação)'}
                            </span>
                          </Button>
                        )}

                        {/* Efetivar: só após a 2ª Aprovação (ou admin/diretoria) */}
                        {podeEfetivar && (
                          <Button
                            size="sm"
                            onClick={() => handleAbrirAtendimento(sol)}
                            disabled={loadingMember}
                            className="bg-red-700 hover:bg-red-800 text-white font-semibold text-xs h-8 gap-1.5 shadow-sm"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Efetivar Exclusão</span>
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleAbrirRecusa(sol)}
                          className="border-slate-300 text-slate-700 hover:bg-slate-100 text-xs h-8"
                        >
                          Recusar Pedido
                        </Button>
                      </div>
                    )
                  })()}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Modal de Efetivação em Etapas Pré-preenchido */}
      {selectedMember && (
        <MemberExclusaoEtapasModal
          open={modalAtenderOpen}
          onOpenChange={setModalAtenderOpen}
          member={selectedMember}
          solicitacaoOrigem={selectedSolicitacao}
          operadorNome={user?.nome_completo || user?.name || user?.email || 'Operador'}
          onSuccess={() => {
            fetchSolicitacoes()
            if (onSolicitacaoAtendida) onSolicitacaoAtendida()
          }}
        />
      )}

      {/* Diálogo de Avanço de Estágio (Revisão / 1ª Aprovação / 2ª Aprovação) */}
      <Dialog open={dialogAvancarOpen} onOpenChange={setDialogAvancarOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <History className="h-4 w-4 text-teal-700" />
              {solicitacaoParaAvancar && getEstagioAtual(solicitacaoParaAvancar.status)?.tituloAcao}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Registrar estágio do pedido de exclusão de{' '}
              <strong>{solicitacaoParaAvancar?.member_nome}</strong> (Controle{' '}
              {solicitacaoParaAvancar?.member_controle}). A observação é opcional e fica registrada
              com o nome e a data do operador.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-1">
            <Label htmlFor="estagio-observacao" className="text-xs font-semibold text-slate-700">
              Observação do estágio (opcional)
            </Label>
            <Textarea
              id="estagio-observacao"
              rows={3}
              value={observacaoEstagio}
              onChange={(e) => setObservacaoEstagio(e.target.value)}
              placeholder="Ex.: Conferência dos anexos ok; pendências verificadas — Diretoria decide caso a caso..."
              className="text-xs"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDialogAvancarOpen(false)}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmarAvancar}
              disabled={salvandoEstagio}
              className="bg-teal-800 hover:bg-teal-900 text-white text-xs font-semibold"
            >
              {salvandoEstagio
                ? 'Registrando...'
                : getEstagioAtual(solicitacaoParaAvancar?.status || 'pendente')?.tituloAcao ||
                  'Confirmar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de Recusa da Solicitação */}
      <Dialog open={dialogRecusarOpen} onOpenChange={setDialogRecusarOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <XCircle className="h-4 w-4 text-red-600" />
              Recusar Solicitação de Exclusão
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Informe a justificativa da Diretoria para a não efetivação do pedido do associado{' '}
              <strong>{solicitacaoParaRecusar?.member_nome}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-1">
            <Label htmlFor="recusa-motivo" className="text-xs font-semibold text-slate-700">
              Justificativa da Recusa <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="recusa-motivo"
              rows={3}
              value={motivoRecusa}
              onChange={(e) => setMotivoRecusa(e.target.value)}
              placeholder="Ex.: Solicitação cancelada a pedido do associado após negociação de pendências..."
              className="text-xs"
              required
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDialogRecusarOpen(false)}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmarRecusa}
              disabled={salvandoRecusa || !motivoRecusa.trim()}
              className="bg-red-700 hover:bg-red-800 text-white text-xs font-semibold"
            >
              {salvandoRecusa ? 'Registrando...' : 'Confirmar Recusa'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
