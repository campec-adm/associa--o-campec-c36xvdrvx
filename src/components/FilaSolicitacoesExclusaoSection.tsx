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
} from '@/services/solicitacoesExclusao'
import { getMemberById } from '@/services/members'
import { formatCpf } from '@/lib/cpf'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { MemberExclusaoEtapasModal } from '@/components/MemberExclusaoEtapasModal'
import { useAuth } from '@/contexts/AuthContext'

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
  const [statusFilter, setStatusFilter] = useState<'pendente' | 'atendida' | 'recusada' | 'todos'>(
    'pendente',
  )
  const [search, setSearch] = useState('')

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

  const pendentesCount = solicitacoes.filter((s) => s.status === 'pendente').length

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
              {pendentesCount > 0 && (
                <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-xs">
                  {pendentesCount} pendente(s)
                </Badge>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              Pedidos de desfiliação enviados online pelos associados aguardando conferência e
              efetivação da Diretoria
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
                <SelectItem value="pendente" className="text-xs">
                  Pendentes
                </SelectItem>
                <SelectItem value="atendida" className="text-xs">
                  Atendidas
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
                      {sol.status === 'pendente' && (
                        <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[11px]">
                          Pendente
                        </Badge>
                      )}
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

                  {sol.status === 'pendente' && (
                    <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                      <Button
                        size="sm"
                        onClick={() => handleAbrirAtendimento(sol)}
                        disabled={loadingMember}
                        className="bg-red-700 hover:bg-red-800 text-white font-semibold text-xs h-8 gap-1.5 shadow-sm"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Abrir Formulário de Exclusão</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleAbrirRecusa(sol)}
                        className="border-slate-300 text-slate-700 hover:bg-slate-100 text-xs h-8"
                      >
                        Recusar Pedido
                      </Button>
                    </div>
                  )}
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
