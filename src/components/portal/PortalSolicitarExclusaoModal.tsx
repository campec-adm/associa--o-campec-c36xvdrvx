import React, { useState, useEffect } from 'react'
import {
  UserMinus,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Scale,
  DollarSign,
  Send,
  AlertCircle,
  PenTool,
  Upload,
  ShieldCheck,
  FileCheck,
  FileText,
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
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useToast } from '@/hooks/use-toast'
import { Member } from '@/types/association'
import {
  verificarPendenciasExclusao,
  VerificacaoExclusaoResult,
} from '@/services/exclusionVerification'
import { createSolicitacaoExclusao, MOTIVO_EXCLUSAO_PORTAL } from '@/services/solicitacoesExclusao'
import { SignatureCanvas } from '@/components/SignatureCanvas'
import { formatCompetenciaExtenso } from '@/lib/competencia'
import { formatCpf } from '@/lib/cpf'

export interface PortalSolicitarExclusaoModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  member: Pick<Member, 'id' | 'nome' | 'cpf'> & Partial<Member>
  onSuccess?: () => void
}

export function PortalSolicitarExclusaoModal({
  open,
  onOpenChange,
  member,
  onSuccess,
}: PortalSolicitarExclusaoModalProps) {
  const { toast } = useToast()

  const [loadingVerificacoes, setLoadingVerificacoes] = useState(false)
  const [verificacoes, setVerificacoes] = useState<VerificacaoExclusaoResult | null>(null)
  const [observacoes, setObservacoes] = useState('')

  // Anexos obrigatórios para legalizar o pedido
  const [assinaturaBlob, setAssinaturaBlob] = useState<Blob | null>(null)
  const [documentoFile, setDocumentoFile] = useState<File | null>(null)
  const [formValidationErrors, setFormValidationErrors] = useState<string[]>([])

  const [submitting, setSubmitting] = useState(false)
  const [enviadoSucesso, setEnviadoSucesso] = useState(false)

  // Ao abrir, resetar campos e rodar verificações automáticas
  useEffect(() => {
    if (!open || !member) return

    setEnviadoSucesso(false)
    setObservacoes('')
    setAssinaturaBlob(null)
    setDocumentoFile(null)
    setFormValidationErrors([])

    // Executar verificação automática
    setLoadingVerificacoes(true)
    verificarPendenciasExclusao({ memberId: member.id, cpf: member.cpf || '' })
      .then((res) => setVerificacoes(res))
      .catch((err) => {
        console.error('Erro ao verificar pendências:', err)
        toast({
          title: 'Aviso na verificação',
          description: 'Não foi possível carregar todas as pendências em tempo real.',
          variant: 'destructive',
        })
      })
      .finally(() => setLoadingVerificacoes(false))
  }, [open, member, toast])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const errors: string[] = []
    if (!assinaturaBlob) {
      errors.push('Assinatura do solicitante (desenhe no quadro abaixo e salve).')
    }
    if (!documentoFile) {
      errors.push('Cópia do documento de identificação com foto (anexo obrigatório).')
    }

    if (errors.length > 0) {
      setFormValidationErrors(errors)
      toast({
        title: 'Requisitos obrigatórios incompletos',
        description: 'O pedido precisa ter assinatura e cópia de documento para ser legalizado.',
        variant: 'destructive',
      })
      return
    }

    setFormValidationErrors([])

    if (!verificacoes) {
      toast({
        title: 'Verificações pendentes',
        description: 'Aguarde o término das verificações automáticas.',
        variant: 'destructive',
      })
      return
    }

    setSubmitting(true)
    try {
      await createSolicitacaoExclusao({
        memberId: member.id,
        memberCpf: member.cpf || '',
        memberNome: member.nome,
        memberControle: member.controle,
        motivo: MOTIVO_EXCLUSAO_PORTAL,
        observacoes,
        verificacoes,
        assinaturaBlob,
        documentoFile,
      })

      setEnviadoSucesso(true)
      toast({
        title: 'Solicitação enviada à retaguarda',
        description:
          'Seu pedido de exclusão foi registrado e está na fila de conferência da administração.',
      })
      if (onSuccess) onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao enviar solicitação',
        description: err instanceof Error ? err.message : 'Falha ao registrar pedido de exclusão.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto border-slate-200">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <UserMinus className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Solicitar Exclusão do Quadro Associativo
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Pedido sujeito à conferência e homologação da Diretoria • O portal registra a
                solicitação para a retaguarda efetivar
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {enviadoSucesso ? (
          <div className="py-6 text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">
                Solicitação Enviada com Sucesso!
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                Seu pedido foi registrado na fila de solicitações da retaguarda com o registro de
                todas as verificações automáticas. A Diretoria analisará o caso para homologação e
                efetivação da transferência.
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-left text-xs text-slate-700 max-w-md mx-auto space-y-1.5">
              <p className="font-semibold text-slate-900">Resumo registrado:</p>
              <p>
                • Associado: <span className="font-medium">{member.nome}</span>
              </p>
              <p>
                • CPF: <span className="font-mono">{formatCpf(member.cpf || '')}</span>
              </p>
              <p>
                • Motivo: <span className="font-medium">{MOTIVO_EXCLUSAO_PORTAL}</span>
              </p>
              {verificacoes && (
                <p className="text-slate-600 pt-1 border-t border-slate-200">
                  {verificacoes.resumoTexto}
                </p>
              )}
            </div>
            <DialogFooter className="sm:justify-center pt-2">
              <Button
                type="button"
                onClick={() => onOpenChange(false)}
                className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs"
              >
                Concluir e Fechar
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-1">
            {/* Identificação Básica */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex items-center justify-between text-xs">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Associado Titular
                </p>
                <p className="text-sm font-bold text-slate-900">{member.nome}</p>
                <p className="text-slate-600 font-mono">
                  CPF: {formatCpf(member.cpf || '')} • Controle: {member.controle || 'S/N'}
                </p>
              </div>
              <Badge variant="outline" className="border-slate-300 text-slate-700 bg-white">
                Base Ativa
              </Badge>
            </div>

            {/* SEÇÃO DE VERIFICAÇÕES AUTOMÁTICAS */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <FileText className="h-4 w-4 text-teal-800" />
                  <span>Verificações Automáticas de Pendências</span>
                </div>
                {loadingVerificacoes && (
                  <span className="flex items-center gap-1 text-[11px] text-teal-800 font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Consultando base...
                  </span>
                )}
              </div>

              {/* Banner informativo sobre a regra de não bloqueio */}
              <Alert className="border-amber-200 bg-amber-50/80 text-amber-900 text-xs py-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-700" />
                <AlertTitle className="text-xs font-bold text-amber-950">
                  Regra Estatutária de Exclusão
                </AlertTitle>
                <AlertDescription className="text-[11px] text-amber-900 leading-relaxed mt-0.5">
                  Pendências de mensalidade ou do departamento jurídico{' '}
                  <strong>NÃO bloqueiam</strong> o pedido de exclusão. O sistema registra e exibe
                  todas as pendências para decisão e homologação da Diretoria no momento da
                  efetivação.
                </AlertDescription>
              </Alert>

              {/* CARD 1: Verificação de Mensalidades em Aberto */}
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
                        : 'Nenhuma pendente'}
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
                    Todas as mensalidades estão quitadas. Nenhuma pendência financeira.
                  </p>
                )}
              </div>

              {/* CARD 2: Verificação do Departamento Jurídico por CPF */}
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
                        : 'Nenhum caso ativo'}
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

            {/* SEÇÃO DO FORMULÁRIO: MOTIVO FIXO, REQUISITOS LEGAIS, ANEXOS E OBSERVAÇÕES */}
            <div className="space-y-4 pt-1 border-t border-slate-200">
              {/* Motivo institucional fixo */}
              <div className="space-y-1 rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-900">
                    Motivo do Pedido de Exclusão
                  </Label>
                  <Badge
                    variant="outline"
                    className="bg-white text-slate-700 text-[11px] font-mono"
                  >
                    Padrão institucional do portal
                  </Badge>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={MOTIVO_EXCLUSAO_PORTAL}
                    className="w-full text-xs font-semibold bg-white border border-slate-300 rounded px-2.5 py-1.5 text-slate-800 cursor-not-allowed select-all"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  O motivo registrado neste pedido é institucionalmente fixado em{' '}
                  <strong className="text-slate-700">SOLICITOU CANCELAMENTO</strong>. A
                  categorização específica de motivos do quadro social é de uso interno da Diretoria
                  e da retaguarda.
                </p>
              </div>

              {/* Box de requisitos legais obrigatórios */}
              <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 space-y-1.5">
                <div className="flex items-center gap-2 text-teal-900 font-bold text-xs">
                  <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                  <span>Requisitos Obrigatórios para Legalização do Pedido</span>
                </div>
                <p className="text-[11px] text-teal-950 leading-relaxed">
                  Conforme a regulamentação do quadro social, todo pedido de exclusão precisa conter{' '}
                  <strong>assinatura do associado</strong> e{' '}
                  <strong>cópia de documento de identidade com foto</strong> anexados para validação
                  jurídica perante a Diretoria. Pedidos sem esses dois itens não são aceitos pelo
                  sistema.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div
                    className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-[11px] border ${
                      assinaturaBlob
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-semibold'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {assinaturaBlob ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                    ) : (
                      <PenTool className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    )}
                    <span>
                      1. Assinatura desenhada: {assinaturaBlob ? 'Capturada' : 'Pendente *'}
                    </span>
                  </div>
                  <div
                    className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-[11px] border ${
                      documentoFile
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300 font-semibold'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {documentoFile ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    )}
                    <span>2. Cópia do documento: {documentoFile ? 'Anexado' : 'Pendente *'}</span>
                  </div>
                </div>
              </div>

              {/* 1. Assinatura desenhada do solicitante */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <PenTool className="h-3.5 w-3.5 text-teal-700" />
                    Assinatura do Solicitante <span className="text-red-500">*</span>
                  </Label>
                  {assinaturaBlob && (
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]">
                      Assinatura capturada
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Desenhe sua assinatura no quadro abaixo com o dedo (celular/tablet) ou o mouse do
                  computador. Clique em "Salvar Assinatura" no próprio quadro para fixá-la.
                </p>
                <div className="border border-slate-300 rounded-lg overflow-hidden bg-white p-2">
                  <SignatureCanvas
                    onSaveSignature={(blob) => {
                      setAssinaturaBlob(blob)
                      if (blob) {
                        setFormValidationErrors((prev) =>
                          prev.filter((err) => !err.toLowerCase().includes('assinatura')),
                        )
                      }
                    }}
                  />
                </div>
              </div>

              {/* 2. Cópia do documento de identidade com foto */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="doc-identidade"
                    className="text-xs font-bold text-slate-900 flex items-center gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5 text-teal-700" />
                    Cópia do Documento de Identidade com Foto{' '}
                    <span className="text-red-500">*</span>
                  </Label>
                  {documentoFile && (
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px] gap-1">
                      <FileCheck className="h-3 w-3" />
                      Arquivo selecionado
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Anexe foto legível ou PDF do seu RG, CNH, carteira profissional ou documento
                  oficial com foto (máx. 10MB).
                </p>
                <Input
                  id="doc-identidade"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null
                    setDocumentoFile(file)
                    if (file) {
                      setFormValidationErrors((prev) =>
                        prev.filter((err) => !err.toLowerCase().includes('documento')),
                      )
                    }
                  }}
                  className="text-xs bg-white"
                />
                {documentoFile && (
                  <div className="text-[11px] text-slate-600 flex items-center justify-between bg-white border border-slate-200 rounded px-2 py-1">
                    <span className="truncate font-medium">{documentoFile.name}</span>
                    <span className="text-slate-400 shrink-0 ml-2">
                      {(documentoFile.size / 1024 / 1024).toFixed(2)} MB
                    </span>
                  </div>
                )}
              </div>

              {/* Campo livre de Observações / Justificativa */}
              <div className="space-y-1">
                <Label htmlFor="obs-exclusao" className="text-xs font-semibold text-slate-700">
                  Observações / Justificativa Adicional do Solicitante (opcional)
                </Label>
                <Textarea
                  id="obs-exclusao"
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Se desejar, adicione observações ou esclarecimentos para a Diretoria..."
                  className="text-xs"
                />
              </div>

              {/* Exibição de erros de validação antes do envio */}
              {formValidationErrors.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-red-900">
                    <AlertCircle className="h-4 w-4 text-red-600" />
                    <span>Não é possível enviar o pedido incompleto:</span>
                  </div>
                  <ul className="list-disc list-inside text-[11px] text-red-800 space-y-0.5">
                    {formValidationErrors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting || loadingVerificacoes || !assinaturaBlob || !documentoFile}
                className="bg-red-700 hover:bg-red-800 text-white text-xs font-semibold gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Enviando Pedido Legalizado...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Enviar Solicitação de Exclusão</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
