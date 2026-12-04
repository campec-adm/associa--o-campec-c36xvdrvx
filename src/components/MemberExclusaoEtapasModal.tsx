import React, { useState, useEffect } from 'react'
import {
  UserMinus,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  FileText,
  Scale,
  DollarSign,
  ArrowRight,
  ArrowLeft,
  Calendar,
  AlertCircle,
  ShieldAlert,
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useToast } from '@/hooks/use-toast'
import { Member, ExclusionReason, SolicitacaoExclusao } from '@/types/association'
import { getAllExclusionReasons } from '@/services/exclusionReasons'
import {
  verificarPendenciasExclusao,
  VerificacaoExclusaoResult,
} from '@/services/exclusionVerification'
import { transferMemberToExcluidos } from '@/services/excluidos'
import { getSolicitacaoFileUrl } from '@/services/solicitacoesExclusao'
import pb from '@/lib/pocketbase/client'
import { createSystemNotification } from '@/services/notifications'
import { useAuth } from '@/contexts/AuthContext'
import { openBackendFileUrl } from '@/lib/publicUrls'
import { formatCompetenciaExtenso } from '@/lib/competencia'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'

export interface MemberExclusaoEtapasModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  member: Member | null
  solicitacaoOrigem?: SolicitacaoExclusao | null
  operadorNome: string
  onSuccess?: () => void
}

type EtapaExclusao = 1 | 2 | 3

export function MemberExclusaoEtapasModal({
  open,
  onOpenChange,
  member,
  solicitacaoOrigem,
  operadorNome,
  onSuccess,
}: MemberExclusaoEtapasModalProps) {
  const { toast } = useToast()
  const { user } = useAuth()

  const [etapa, setEtapa] = useState<EtapaExclusao>(1)
  const [loadingVerificacoes, setLoadingVerificacoes] = useState(false)
  const [verificacoes, setVerificacoes] = useState<VerificacaoExclusaoResult | null>(null)
  const [motivosOficiais, setMotivosOficiais] = useState<ExclusionReason[]>([])

  // Formulário etapa 2
  const [motivoSelecionado, setMotivoSelecionado] = useState('')
  const [motivoOutro, setMotivoOutro] = useState('')
  const [dataExclusao, setDataExclusao] = useState(() => new Date().toISOString().slice(0, 10))
  const [observacoes, setObservacoes] = useState('')
  const [loadingFileField, setLoadingFileField] = useState<'assinatura' | 'documento' | null>(null)

  const handleVisualizarAnexoOrigem = async (field: 'assinatura' | 'documento') => {
    if (!solicitacaoOrigem) return
    const filename = solicitacaoOrigem[field]
    if (!filename) return
    const url = getSolicitacaoFileUrl(solicitacaoOrigem, field)
    if (!url) return

    setLoadingFileField(field)
    try {
      await openBackendFileUrl(url, { filename })
    } catch (err) {
      console.error('Erro ao abrir anexo do pedido de exclusão:', err)
      toast({
        title: 'Erro ao abrir arquivo',
        description: 'Não foi possível carregar o anexo do servidor.',
        variant: 'destructive',
      })
    } finally {
      setLoadingFileField(null)
    }
  }

  const [efetivando, setEfetivando] = useState(false)

  // Ao abrir, resetar estado e carregar motivos + verificações
  useEffect(() => {
    if (!open || !member) return

    setEtapa(1)
    setDataExclusao(new Date().toISOString().slice(0, 10))

    // Se vier de uma solicitação da fila, inicializa com o motivo e observação dela
    if (solicitacaoOrigem) {
      setMotivoSelecionado(solicitacaoOrigem.motivo || '')
      setObservacoes(solicitacaoOrigem.observacoes || '')
    } else {
      setMotivoSelecionado('')
      setObservacoes('')
    }
    setMotivoOutro('')

    // Carregar motivos oficiais
    getAllExclusionReasons()
      .then((reasons) => setMotivosOficiais(reasons))
      .catch((err) => console.warn('Erro ao carregar motivos:', err))

    // Realizar verificação em tempo real
    setLoadingVerificacoes(true)
    verificarPendenciasExclusao({ memberId: member.id, cpf: member.cpf || '' })
      .then((res) => setVerificacoes(res))
      .catch((err) => {
        console.error('Erro na verificação de pendências:', err)
        toast({
          title: 'Aviso na verificação',
          description: 'Não foi possível carregar todas as pendências automaticamente.',
          variant: 'destructive',
        })
      })
      .finally(() => setLoadingVerificacoes(false))
  }, [open, member, solicitacaoOrigem, toast])

  if (!member) return null

  const motivoFinal = motivoSelecionado === 'OUTRO' ? motivoOutro.trim() : motivoSelecionado.trim()

  const handleAvancarEtapa1 = () => {
    setEtapa(2)
  }

  const handleAvancarEtapa2 = () => {
    if (!motivoFinal) {
      toast({
        title: 'Motivo obrigatório',
        description: 'Selecione ou informe o motivo da exclusão.',
        variant: 'destructive',
      })
      return
    }
    if (!dataExclusao) {
      toast({
        title: 'Data obrigatória',
        description: 'Informe a data efetiva da exclusão.',
        variant: 'destructive',
      })
      return
    }
    setEtapa(3)
  }

  const handleVoltar = () => {
    if (etapa === 3) setEtapa(2)
    else if (etapa === 2) setEtapa(1)
  }

  const handleEfetivarExclusao = async () => {
    if (!member) return
    if (!motivoFinal) {
      toast({
        title: 'Motivo obrigatório',
        description: 'O motivo da exclusão é obrigatório.',
        variant: 'destructive',
      })
      return
    }

    setEfetivando(true)
    try {
      // Monta texto consolidado de verificações para salvar no registro do excluído
      let verificacoesTextoGravacao = verificacoes?.resumoTexto || ''
      if (observacoes.trim()) {
        verificacoesTextoGravacao += ` Observações adicionais do operador: ${observacoes.trim()}`
      }
      if (solicitacaoOrigem) {
        verificacoesTextoGravacao += ` (Origem: Solicitação do Portal do Associado #${solicitacaoOrigem.id})`
      }

      const res = await transferMemberToExcluidos({
        member,
        motivo: motivoFinal,
        dataExclusao,
        operador: operadorNome || 'Operador',
        verificacoesExclusao: verificacoesTextoGravacao,
        solicitacaoId: solicitacaoOrigem?.id,
      })

      // Notificar no sino o perfil atendente (admin vê todas as notificações, sem filtro)
      // Idempotente: pular se já existir notificação com chave 'exclusao_ficha_<excluidoId>'
      try {
        const controleFmt = member.controle ? String(member.controle) : ''
        const excluidoId = res?.excluidoId || ''
        const chaveIdempotencia = `exclusao_ficha_${excluidoId}`
        let jaExiste = false
        if (excluidoId) {
          try {
            const existentes = await pb.collection('system_notifications').getList(1, 1, {
              filter: `titulo = 'Remover a Ficha Física' && dados_json ~ 'exclusao_ficha_${excluidoId}'`,
            })
            jaExiste = (existentes?.totalItems || 0) > 0
          } catch (checkErr) {
            console.warn(
              '[MemberExclusaoEtapasModal] Falha ao verificar notificação existente de ficha física:',
              checkErr,
            )
          }
        }
        if (!jaExiste) {
          await createSystemNotification({
            tipo: 'system',
            titulo: 'Remover a Ficha Física',
            mensagem: `${member.nome.trim().toUpperCase()}${
              controleFmt ? ` (controle ${controleFmt})` : ''
            } foi excluído(a) do quadro. Remover a ficha física do arquivo.`,
            detalhe: `Motivo: ${motivoFinal}. Efetivado por ${operadorNome || 'Operador'}.`,
            link: '/excluidos',
            destinatario_perfil: 'atendente',
            registro_id: excluidoId,
            estagio: 'efetivada',
            dados_json: {
              excluidoId,
              memberId: member.id,
              memberNome: member.nome,
              memberControle: controleFmt,
              motivo: motivoFinal,
              chave_idempotencia: chaveIdempotencia,
            },
          })
        }
      } catch (notifErr) {
        console.warn(
          '[MemberExclusaoEtapasModal] Falha ao criar notificação de ficha física:',
          notifErr,
        )
      }

      toast({
        title: 'Exclusão efetivada com sucesso',
        description: `${member.nome} foi transferido(a) para a base de excluídos com as verificações registradas.`,
      })

      onOpenChange(false)
      if (onSuccess) onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao efetivar exclusão',
        description:
          err instanceof Error
            ? err.message
            : 'Falha durante a transferência do associado para excluídos.',
        variant: 'destructive',
      })
    } finally {
      setEfetivando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto border-slate-200">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <UserMinus className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Fluxo de Exclusão de Associado
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Etapas estruturadas com verificações de mensalidade e jurídico • Decisão da
                Diretoria
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* INDICADOR DE ETAPAS */}
        <div className="grid grid-cols-3 gap-2 pt-1 pb-2 border-b border-slate-100 text-xs">
          <div
            className={`flex items-center gap-2 p-2 rounded-lg border transition-colors ${
              etapa === 1
                ? 'bg-red-50 border-red-300 text-red-900 font-bold'
                : etapa > 1
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            <div
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                etapa === 1
                  ? 'bg-red-700 text-white'
                  : etapa > 1
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              1
            </div>
            <span className="truncate">Identificação & Verificações</span>
          </div>

          <div
            className={`flex items-center gap-2 p-2 rounded-lg border transition-colors ${
              etapa === 2
                ? 'bg-red-50 border-red-300 text-red-900 font-bold'
                : etapa > 2
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            <div
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                etapa === 2
                  ? 'bg-red-700 text-white'
                  : etapa > 2
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-200 text-slate-600'
              }`}
            >
              2
            </div>
            <span className="truncate">Motivo & Data</span>
          </div>

          <div
            className={`flex items-center gap-2 p-2 rounded-lg border transition-colors ${
              etapa === 3
                ? 'bg-red-50 border-red-300 text-red-900 font-bold'
                : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            <div
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                etapa === 3 ? 'bg-red-700 text-white' : 'bg-slate-200 text-slate-600'
              }`}
            >
              3
            </div>
            <span className="truncate">Resumo & Efetivação</span>
          </div>
        </div>

        {/* ================= ETAPA 1 ================= */}
        {etapa === 1 && (
          <div className="space-y-4 pt-1">
            {/* Cartão de Identificação do Associado */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Associado Titular
                </span>
                <Badge variant="outline" className="border-slate-300 text-slate-700 bg-white">
                  Controle: {member.controle || 'S/N'}
                </Badge>
              </div>
              <p className="text-base font-bold text-slate-900">{member.nome}</p>
              {solicitacaoOrigem && (
                <div className="mt-2 rounded bg-white border border-slate-200 p-2 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-teal-900">
                      Origem: Solicitação do Portal #{solicitacaoOrigem.id.slice(0, 6)}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[10px] bg-teal-50 text-teal-800 border-teal-300"
                    >
                      Motivo: {solicitacaoOrigem.motivo}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap pt-0.5">
                    <span className="text-[11px] text-slate-500 font-medium">
                      Anexos legalizados:
                    </span>
                    {solicitacaoOrigem.assinatura && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleVisualizarAnexoOrigem('assinatura')}
                        disabled={loadingFileField === 'assinatura'}
                        className="h-6 text-[10px] border-teal-300 text-teal-800 hover:bg-teal-50 px-2 gap-1"
                      >
                        {loadingFileField === 'assinatura' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <FileText className="h-3 w-3 text-teal-700" />
                        )}
                        <span>Ver Assinatura</span>
                      </Button>
                    )}
                    {solicitacaoOrigem.documento && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleVisualizarAnexoOrigem('documento')}
                        disabled={loadingFileField === 'documento'}
                        className="h-6 text-[10px] border-blue-300 text-blue-800 hover:bg-blue-50 px-2 gap-1"
                      >
                        {loadingFileField === 'documento' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <FileText className="h-3 w-3 text-blue-700" />
                        )}
                        <span>Ver Cópia Documento</span>
                      </Button>
                    )}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 pt-0.5">
                <span>
                  CPF: <strong className="font-mono">{formatCpf(member.cpf || '')}</strong>
                </span>
                <span>•</span>
                <span>
                  Categoria: <strong>{getCategoriaLabel(member.categoria)}</strong>
                </span>
                {member.valormensal !== undefined && (
                  <>
                    <span>•</span>
                    <span>
                      Mensalidade:{' '}
                      <strong>
                        {member.valormensal.toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Aviso Regra de Não Bloqueio */}
            <Alert className="border-amber-200 bg-amber-50/80 text-amber-900 text-xs py-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              <AlertTitle className="text-xs font-bold text-amber-950">
                Regra Estatutária — Pendências NÃO Bloqueiam
              </AlertTitle>
              <AlertDescription className="text-[11px] text-amber-900 leading-relaxed mt-0.5">
                O sistema exibe e registra as pendências financeiras e jurídicas para que a
                Diretoria decida de forma consciente. Nenhuma pendência impede o prosseguimento da
                exclusão; todo o resultado fica gravado no registro do excluído.
              </AlertDescription>
            </Alert>

            {/* Seção de Verificações Automáticas */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-teal-800" />
                  Verificações Automáticas da Base
                </span>
                {loadingVerificacoes && (
                  <span className="flex items-center gap-1 text-[11px] text-teal-800 font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Consultando mensalidades e jurídico...
                  </span>
                )}
              </div>

              {/* CARD MENSALIDADES */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <DollarSign className="h-3.5 w-3.5 text-slate-700" />
                    <span>Mensalidades em Aberto</span>
                  </span>
                  {verificacoes && (
                    <Badge
                      className={
                        verificacoes.temPendenciaMensalidade
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      }
                    >
                      {verificacoes.temPendenciaMensalidade
                        ? `${verificacoes.mensalidadesPendentes.total} em aberto`
                        : 'Nenhuma em aberto'}
                    </Badge>
                  )}
                </div>

                {loadingVerificacoes ? (
                  <div className="py-2 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Verificando pagamentos...</span>
                  </div>
                ) : verificacoes?.temPendenciaMensalidade ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="rounded bg-amber-50 border border-amber-200 p-2 text-amber-900 flex items-center justify-between">
                      <span>
                        Quantidade: <strong>{verificacoes.mensalidadesPendentes.total}</strong> (
                        {verificacoes.mensalidadesPendentes.atrasadasCount} vencida(s))
                      </span>
                      <span className="font-bold text-amber-950">
                        Total:{' '}
                        {verificacoes.mensalidadesPendentes.valorTotal.toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })}
                      </span>
                    </div>
                    <div className="max-h-24 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded text-[11px]">
                      {verificacoes.mensalidadesPendentes.itens.map((m) => (
                        <div
                          key={m.id}
                          className="py-1 px-2 flex items-center justify-between text-slate-700"
                        >
                          <span>{formatCompetenciaExtenso(m.mes_referencia)}</span>
                          <span className="font-mono font-medium">
                            {m.valor.toLocaleString('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-emerald-800 flex items-center gap-1 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Sem mensalidades em aberto.
                  </p>
                )}
              </div>

              {/* CARD JURÍDICO */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Scale className="h-3.5 w-3.5 text-slate-700" />
                    <span>Casos no Jurídico (por CPF)</span>
                  </span>
                  {verificacoes && (
                    <Badge
                      className={
                        verificacoes.temPendenciaJuridico
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      }
                    >
                      {verificacoes.temPendenciaJuridico
                        ? `${verificacoes.casosJuridicos.length} em andamento`
                        : 'Nenhum ativo'}
                    </Badge>
                  )}
                </div>

                {loadingVerificacoes ? (
                  <div className="py-2 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Consultando processos jurídicos...</span>
                  </div>
                ) : verificacoes?.temPendenciaJuridico ? (
                  <div className="space-y-1.5 text-xs">
                    <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded p-2 text-[11px]">
                      Identificado(s) <strong>{verificacoes.casosJuridicos.length}</strong> caso(s)
                      em aberto ou em acompanhamento vinculados ao CPF deste associado:
                    </p>
                    <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded text-[11px]">
                      {verificacoes.casosJuridicos.map((c) => (
                        <div key={c.id} className="p-2 space-y-0.5 text-slate-700">
                          <div className="flex items-center justify-between font-medium">
                            <span className="text-slate-900 font-semibold">{c.assunto}</span>
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {c.status}
                            </Badge>
                          </div>
                          <div className="text-[10px] text-slate-500 flex items-center gap-2">
                            <span>Tipo: {c.tipo}</span>
                            {c.numero_processo && (
                              <span>
                                • Proc: <span className="font-mono">{c.numero_processo}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-emerald-800 flex items-center gap-1 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Nenhum processo ou consulta jurídica em andamento para este CPF.
                  </p>
                )}
              </div>
            </div>

            <DialogFooter className="pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                onClick={handleAvancarEtapa1}
                disabled={loadingVerificacoes}
                className="bg-teal-800 hover:bg-teal-900 text-white text-xs font-semibold gap-1.5"
              >
                <span>Avançar para Motivo</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </DialogFooter>
          </div>
        )}

        {/* ================= ETAPA 2 ================= */}
        {etapa === 2 && (
          <div className="space-y-4 pt-1">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <p className="text-slate-500 text-[11px] font-semibold uppercase">
                Associado em Exclusão
              </p>
              <p className="text-sm font-bold text-slate-900">{member.nome}</p>
              <p className="text-slate-600 font-mono">CPF: {formatCpf(member.cpf || '')}</p>
            </div>

            <div className="space-y-3">
              {/* Motivo */}
              <div className="space-y-1">
                <Label htmlFor="motivo-oficial" className="text-xs font-bold text-slate-900">
                  Motivo da Exclusão <span className="text-red-500">*</span>
                </Label>
                <Select value={motivoSelecionado} onValueChange={setMotivoSelecionado}>
                  <SelectTrigger id="motivo-oficial" className="text-xs h-9">
                    <SelectValue placeholder="Selecione o motivo da exclusão..." />
                  </SelectTrigger>
                  <SelectContent>
                    {motivosOficiais.map((m) => (
                      <SelectItem key={m.id} value={m.descricao} className="text-xs">
                        {m.descricao}
                      </SelectItem>
                    ))}
                    <SelectItem value="OUTRO" className="text-xs font-semibold text-teal-800">
                      Outro motivo (especificar)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {motivoSelecionado === 'OUTRO' && (
                <div className="space-y-1">
                  <Label
                    htmlFor="motivo-especifico"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Especifique o Motivo <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="motivo-especifico"
                    value={motivoOutro}
                    onChange={(e) => setMotivoOutro(e.target.value)}
                    placeholder="Descreva o motivo da exclusão..."
                    className="text-xs h-9"
                    required
                  />
                </div>
              )}

              {/* Data da Exclusão */}
              <div className="space-y-1">
                <Label htmlFor="data-exclusao" className="text-xs font-bold text-slate-900">
                  Data da Exclusão <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="data-exclusao"
                  type="date"
                  value={dataExclusao}
                  onChange={(e) => setDataExclusao(e.target.value)}
                  className="text-xs h-9 max-w-xs"
                  required
                />
              </div>

              {/* Observações */}
              <div className="space-y-1">
                <Label htmlFor="obs-retaguarda" className="text-xs font-semibold text-slate-700">
                  Observações / Justificativa da Diretoria (opcional)
                </Label>
                <Textarea
                  id="obs-retaguarda"
                  rows={3}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Informações relevantes sobre a homologação, acordos financeiros ou deliberações..."
                  className="text-xs"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={handleVoltar}
                className="text-xs gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Voltar</span>
              </Button>
              <Button
                type="button"
                onClick={handleAvancarEtapa2}
                disabled={!motivoFinal || !dataExclusao}
                className="bg-teal-800 hover:bg-teal-900 text-white text-xs font-semibold gap-1.5"
              >
                <span>Avançar para Resumo</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </DialogFooter>
          </div>
        )}

        {/* ================= ETAPA 3 ================= */}
        {etapa === 3 && (
          <div className="space-y-4 pt-1">
            <Alert className="border-red-200 bg-red-50 text-red-900 text-xs py-3">
              <ShieldAlert className="h-4 w-4 text-red-700" />
              <AlertTitle className="text-xs font-bold text-red-950">
                Atenção: Conferência Final e Efetivação
              </AlertTitle>
              <AlertDescription className="text-[11px] text-red-900 leading-relaxed mt-0.5">
                A exclusão é uma <strong>transferência atômica</strong>. O registro será movido da
                base ativa (members) para a base de excluídos (excluidos) com todo o histórico e as
                verificações registradas.
              </AlertDescription>
            </Alert>

            {/* DESTAQUE DE PENDÊNCIAS */}
            <div className="rounded-lg border-2 border-amber-300 bg-amber-50/70 p-3.5 space-y-2">
              <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <span>Pendências em Destaque no Momento da Exclusão:</span>
              </p>
              <p className="text-xs text-amber-900 leading-relaxed font-medium">
                {verificacoes?.resumoTexto || 'Nenhuma pendência identificada.'}
              </p>
              {verificacoes?.temPendenciaMensalidade && (
                <div className="text-[11px] text-amber-800 pt-1 border-t border-amber-200">
                  • <strong>Mensalidades:</strong> {verificacoes.mensalidadesPendentes.total} em
                  aberto (
                  {verificacoes.mensalidadesPendentes.valorTotal.toLocaleString('pt-BR', {
                    style: 'currency',
                    currency: 'BRL',
                  })}
                  )
                </div>
              )}
              {verificacoes?.temPendenciaJuridico && (
                <div className="text-[11px] text-amber-800">
                  • <strong>Jurídico:</strong> {verificacoes.casosJuridicos.length} caso(s) em
                  andamento
                </div>
              )}
            </div>

            {/* Resumo da Operação */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
              <p className="font-bold text-slate-900">Resumo dos Dados da Exclusão:</p>
              <div className="grid grid-cols-2 gap-2 text-slate-700">
                <div>
                  <span className="text-slate-500">Associado:</span>{' '}
                  <span className="font-medium text-slate-900">{member.nome}</span>
                </div>
                <div>
                  <span className="text-slate-500">CPF:</span>{' '}
                  <span className="font-mono text-slate-900">{formatCpf(member.cpf || '')}</span>
                </div>
                <div>
                  <span className="text-slate-500">Motivo:</span>{' '}
                  <span className="font-medium text-red-700">{motivoFinal}</span>
                </div>
                <div>
                  <span className="text-slate-500">Data Efetiva:</span>{' '}
                  <span className="font-medium text-slate-900">{dataExclusao}</span>
                </div>
                <div>
                  <span className="text-slate-500">Operador:</span>{' '}
                  <span className="font-medium text-slate-900">{operadorNome}</span>
                </div>
                {solicitacaoOrigem && (
                  <div>
                    <span className="text-slate-500">Origem:</span>{' '}
                    <Badge variant="outline" className="text-[10px] bg-white">
                      Fila do Portal #{solicitacaoOrigem.id.slice(0, 6)}
                    </Badge>
                  </div>
                )}
              </div>
              {observacoes && (
                <div className="pt-2 border-t border-slate-200 text-slate-600">
                  <span className="font-semibold text-slate-700">Observações:</span> {observacoes}
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={handleVoltar}
                disabled={efetivando}
                className="text-xs gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Voltar</span>
              </Button>
              <Button
                type="button"
                onClick={handleEfetivarExclusao}
                disabled={efetivando}
                className="bg-red-700 hover:bg-red-800 text-white text-xs font-semibold gap-1.5 shadow-sm"
              >
                {efetivando ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Efetivando Transferência...</span>
                  </>
                ) : (
                  <>
                    <UserMinus className="h-3.5 w-3.5" />
                    <span>Efetivar Exclusão do Quadro</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
