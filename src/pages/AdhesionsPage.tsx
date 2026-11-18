import React, { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  FileText,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  Filter,
  RefreshCw,
  ExternalLink,
  Users2,
  Calendar,
  AlertCircle,
  Paperclip,
} from 'lucide-react'
import { AdhesionRequest } from '@/types/association'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { getAdhesionRequests, getAdhesionRequestById } from '@/services/adhesions'
import { AdhesionDetailModal } from '@/components/AdhesionDetailModal'
import {
  archiveAdhesionDocuments,
  runRetroactiveArchival,
  runRetroactivePdfRegeneration,
  RetroactiveBatchResult,
  RetroactivePdfResult,
} from '@/services/adhesionPdfService'
import { useToast } from '@/hooks/use-toast'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'

export default function AdhesionsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const fichaParam = searchParams.get('ficha')
  const handledFichaRef = useRef<string | null>(null)

  const [requests, setRequests] = useState<AdhesionRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Filtros
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('pendentes_todas') // Começa exibindo todas em andamento
  const [modoFilter, setModoFilter] = useState('todos')

  const { toast } = useToast()

  // Modal de Detalhe / Decisão
  const [selectedRequest, setSelectedRequest] = useState<AdhesionRequest | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)

  // Estado para Arquivamento Retroativo
  const [isSyncingRetroactive, setIsSyncingRetroactive] = useState(false)
  const [retroactiveResult, setRetroactiveResult] = useState<RetroactiveBatchResult | null>(null)
  const [isRetroactiveModalOpen, setIsRetroactiveModalOpen] = useState(false)

  // Estado para Regeneração Retroativa de fichas sem imagens
  const [isRegeneratingRetroactive, setIsRegeneratingRetroactive] = useState(false)
  const [regenResult, setRegenResult] = useState<RetroactivePdfResult | null>(null)
  const [isRegenModalOpen, setIsRegenModalOpen] = useState(false)

  const handleRunRetroactiveRegeneration = async () => {
    if (
      !window.confirm(
        'Deseja regerar a Ficha em PDF de todas as adesões/recadastramentos APROVADAS que têm anexos (assinatura/documento/selfie) mas cujo PDF arquivado saiu sem as imagens? Os documentos arquivados serão substituídos, sem duplicar. Operação segura e idempotente.',
      )
    ) {
      return
    }

    setIsRegeneratingRetroactive(true)
    try {
      const res = await runRetroactivePdfRegeneration()
      setRegenResult(res)
      setIsRegenModalOpen(true)
      toast({
        title: 'Regeneração Retroativa Concluída',
        description: `${res.regeneradas} ficha(s) regerada(s), ${res.jaAtualizadas} já estavam atualizadas, ${res.falhas} falha(s).`,
      })
      fetchRequests()
    } catch (err: any) {
      toast({
        title: 'Erro na regeneração retroativa',
        description: err?.message || 'Falha ao regerar fichas retroativamente.',
        variant: 'destructive',
      })
    } finally {
      setIsRegeneratingRetroactive(false)
    }
  }

  const handleRunRetroactive = async () => {
    if (
      !window.confirm(
        'Deseja verificar e arquivar retroativamente a Ficha em PDF de todos os pedidos já aprovados que ainda não possuem o documento na pasta do associado? Esta operação é segura e idempotente.',
      )
    ) {
      return
    }

    setIsSyncingRetroactive(true)
    try {
      const res = await runRetroactiveArchival()
      setRetroactiveResult(res)
      setIsRetroactiveModalOpen(true)
      toast({
        title: 'Arquivamento Retroativo Concluído',
        description: `${res.archivedRequests} pedido(s) arquivado(s), ${res.alreadyArchivedRequests} já estavam regulares.`,
      })
      fetchRequests()
    } catch (err: any) {
      toast({
        title: 'Erro na rotina retroativa',
        description: err?.message || 'Falha ao processar arquivamento retroativo.',
        variant: 'destructive',
      })
    } finally {
      setIsSyncingRetroactive(false)
    }
  }

  const handleArchiveSingleRequest = async (e: React.MouseEvent, req: AdhesionRequest) => {
    e.stopPropagation()
    try {
      toast({
        title: 'Arquivando ficha...',
        description: `Gerando e arquivando PDF da ficha de ${req.nome}.`,
      })
      const res = await archiveAdhesionDocuments(req)
      if (res.alreadyArchived) {
        toast({
          title: 'Ficha já arquivada',
          description: `O PDF da ficha deste pedido já consta na pasta de documentos do associado.`,
        })
      } else {
        toast({
          title: 'Ficha Arquivada com Sucesso!',
          description: `O PDF oficial da ficha foi gerado e gravado na pasta de documentos do associado.`,
        })
      }
      fetchRequests()
    } catch (err: any) {
      toast({
        title: 'Erro ao arquivar',
        description: err?.message || 'Falha ao arquivar a ficha do pedido.',
        variant: 'destructive',
      })
    }
  }

  const fetchRequests = async () => {
    setLoading(true)
    try {
      // Se for o filtro 'pendentes_todas', passamos 'todos' e tratamos no status ou passamos filtro customizado
      let queryStatus = statusFilter
      if (statusFilter === 'pendentes_todas') {
        // As pendentes englobam: 'pendente', 'revisada', 'aprovada_1'
        queryStatus = 'todos'
      }

      const res = await getAdhesionRequests({
        page,
        perPage: 15,
        search,
        status: queryStatus,
        modo: modoFilter,
        sort: '-created',
      })

      if (statusFilter === 'pendentes_todas') {
        // Filtrar no resultado ou aplicar filtro composto se o backend permitir
        const activePending = res.items.filter(
          (item) =>
            item.status === 'pendente' ||
            item.status === 'revisada' ||
            item.status === 'aprovada_1',
        )
        setRequests(activePending)
        setTotalCount(activePending.length)
        setTotalPages(1)
      } else {
        setRequests(res.items)
        setTotalCount(res.totalItems)
        setTotalPages(res.totalPages)
      }
    } catch (err) {
      console.error('Erro ao buscar fichas de adesão:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRequests()
  }, [page, statusFilter, modoFilter])

  // Abertura automática de ficha via parâmetro ?ficha=<id> da URL (ex: clique no sino)
  useEffect(() => {
    if (!fichaParam) return
    if (handledFichaRef.current === fichaParam) return

    let active = true
    handledFichaRef.current = fichaParam

    // 1. Tentar encontrar na lista atual
    const foundInList = requests.find((r) => r.id === fichaParam)
    if (foundInList) {
      setSelectedRequest(foundInList)
      setIsDetailOpen(true)
      return
    }

    // 2. Se ainda não carregou na lista (ou está em outra página/status), buscar direto pelo ID
    getAdhesionRequestById(fichaParam)
      .then((req) => {
        if (!active) return
        if (req) {
          setSelectedRequest(req)
          setIsDetailOpen(true)
        }
      })
      .catch((err) => {
        console.warn('Ficha indicada no parâmetro de URL não encontrada:', fichaParam, err)
      })

    return () => {
      active = false
    }
  }, [fichaParam, requests])

  const handleCloseDetail = () => {
    setIsDetailOpen(false)
    setSelectedRequest(null)
    // Limpar o parâmetro da URL de forma limpa sem recarregar a página
    if (searchParams.has('ficha')) {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.delete('ficha')
      setSearchParams(nextParams, { replace: true })
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchRequests()
  }

  const handleOpenDetail = (req: AdhesionRequest) => {
    setSelectedRequest(req)
    setIsDetailOpen(true)
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-4 rounded-lg border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <img
            src="/logo-campec.png"
            alt="CAMPEC Logo"
            className="h-12 w-auto object-contain rounded bg-white p-0.5 border border-slate-100 shadow-xs"
          />
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-800 flex items-center gap-2">
              <FileText className="h-5 w-5 text-teal-600" />
              CAMPEC &bull; Adesões e Atualização Cadastral
            </h2>
            <p className="text-xs text-slate-500">
              Acompanhe, confira os anexos e aprove antes da inclusão definitiva de associados no
              sistema.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRunRetroactiveRegeneration}
            disabled={isRegeneratingRetroactive || loading}
            title="Regera a ficha em PDF de adesões aprovadas que ficaram sem assinatura/selfie embutidas (substitui sem duplicar)"
            className="text-xs gap-1.5 border-emerald-300 text-emerald-800 hover:bg-emerald-50"
          >
            <FileText
              className={`h-3.5 w-3.5 ${isRegeneratingRetroactive ? 'animate-pulse' : ''}`}
            />
            {isRegeneratingRetroactive ? 'Regerando...' : 'Regerar Fichas sem Imagens'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleRunRetroactive}
            disabled={isSyncingRetroactive || loading}
            title="Arquiva retroativamente na pasta do associado a ficha em PDF de pedidos aprovados sem documentos"
            className="text-xs gap-1.5 border-teal-300 text-teal-800 hover:bg-teal-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncingRetroactive ? 'animate-spin' : ''}`} />
            {isSyncingRetroactive ? 'Arquivando...' : 'Arquivar Fichas Retroativas'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchRequests}
            disabled={loading}
            className="text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar fila
          </Button>

          <Button
            asChild
            variant="default"
            size="sm"
            className="text-xs bg-teal-700 hover:bg-teal-800 text-white gap-1.5"
          >
            <a href="/adesao" target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir link público da Ficha
            </a>
          </Button>
        </div>
      </div>

      {/* Filtros e Busca */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-4">
          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end"
          >
            {/* Busca textual */}
            <div className="space-y-1 md:col-span-2">
              <span className="text-xs font-semibold text-slate-600">Busca por Nome ou CPF</span>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Digite nome completo ou dígitos do CPF..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 pl-8 text-xs bg-slate-50 focus:bg-white"
                />
              </div>
            </div>

            {/* Filtro de Status */}
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-600">Status da Fila</span>
              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  setStatusFilter(val)
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos" className="text-xs">
                    Todos os Status
                  </SelectItem>
                  <SelectItem
                    value="pendentes_todas"
                    className="text-xs font-semibold text-blue-700"
                  >
                    Fila de Pendências (Estágios 1, 2 e 3)
                  </SelectItem>
                  <SelectItem value="pendente" className="text-xs">
                    Aguardando Revisão (Atendente)
                  </SelectItem>
                  <SelectItem value="revisada" className="text-xs">
                    Aguardando 1ª Aprovação (Analista/Admin)
                  </SelectItem>
                  <SelectItem value="aprovada_1" className="text-xs">
                    Aguardando 2ª Aprovação (Admin)
                  </SelectItem>
                  <SelectItem value="aprovada" className="text-xs">
                    Homologadas / Aprovadas
                  </SelectItem>
                  <SelectItem value="rejeitada" className="text-xs">
                    Rejeitadas
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Filtro de Modo */}
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-600">Modalidade</span>
              <Select
                value={modoFilter}
                onValueChange={(val) => {
                  setModoFilter(val)
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos" className="text-xs">
                    Todas (Adesão + Atualização Cadastral)
                  </SelectItem>
                  <SelectItem value="adesao" className="text-xs">
                    Nova Adesão
                  </SelectItem>
                  <SelectItem value="recadastramento" className="text-xs">
                    Atualização Cadastral
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Tabela de Candidaturas */}
      <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>
            Total de fichas encontradas: <strong>{totalCount}</strong>
          </span>
          {(statusFilter === 'pendentes_todas' ||
            statusFilter === 'pendente' ||
            statusFilter === 'revisada' ||
            statusFilter === 'aprovada_1') && (
            <Badge className="bg-amber-100 text-amber-800 border-amber-300 text-[11px]">
              Pendências Ativas
            </Badge>
          )}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50">
              <TableRow>
                <TableHead className="text-xs font-bold text-slate-700">Modo</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Candidato / CPF</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Contato</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Categoria</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Pagamento</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Dependentes</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Anexos</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Enviada em</TableHead>
                <TableHead className="text-xs font-bold text-slate-700">Status</TableHead>
                <TableHead className="text-xs font-bold text-slate-700 text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-10 text-xs text-slate-500">
                    <RefreshCw className="h-5 w-5 animate-spin mx-auto text-teal-600 mb-2" />
                    Carregando fichas de adesão...
                  </TableCell>
                </TableRow>
              ) : requests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-12 text-slate-500">
                    <FileText className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="text-sm font-semibold text-slate-700">Nenhuma ficha encontrada</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Altere os filtros acima ou aguarde novos envios pelo formulário público.
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                requests.map((req) => {
                  const hasAssinatura = Boolean(req.assinatura_arquivo)
                  const hasDoc = Boolean(req.documento_foto)
                  const hasSelfie = Boolean(req.selfie_documento)
                  const anexosCount = [hasAssinatura, hasDoc, hasSelfie].filter(Boolean).length

                  return (
                    <TableRow
                      key={req.id}
                      onClick={() => handleOpenDetail(req)}
                      className="cursor-pointer hover:bg-teal-50/50 transition-colors duration-150"
                    >
                      {/* Modo */}
                      <TableCell>
                        <Badge
                          className={`text-[10px] font-semibold ${
                            req.modo === 'adesao'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-teal-100 text-teal-800 border-teal-300'
                          }`}
                        >
                          {req.modo === 'adesao' ? 'Adesão' : 'Atualização'}
                        </Badge>
                      </TableCell>

                      {/* Candidato / CPF */}
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-bold text-xs text-slate-900 line-clamp-1">
                            {req.nome}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {formatCpf(req.cpf)}
                          </span>
                        </div>
                      </TableCell>

                      {/* Contato */}
                      <TableCell>
                        <div className="flex flex-col text-[11px] text-slate-600">
                          <span>{req.telefone || '-'}</span>
                          <span className="truncate max-w-[140px] text-slate-400">
                            {req.email || '-'}
                          </span>
                        </div>
                      </TableCell>

                      {/* Categoria */}
                      <TableCell className="text-xs text-slate-700 font-medium">
                        {getCategoriaLabel(req.categoria)}
                      </TableCell>

                      {/* Pagamento */}
                      <TableCell className="text-xs">
                        <span className="font-medium text-slate-700">
                          {getFormaDescontoLabel(req.formadesconto)}
                        </span>
                        {req.formadesconto === 2 && req.banco && (
                          <span className="block text-[10px] text-slate-400">
                            Banco: {req.banco}
                          </span>
                        )}
                      </TableCell>

                      {/* Dependentes */}
                      <TableCell>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                          <Users2 className="h-3.5 w-3.5 text-slate-400" />
                          {req.dependentes_json ? req.dependentes_json.length : 0}
                        </span>
                      </TableCell>

                      {/* Anexos */}
                      <TableCell>
                        <span
                          className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded font-medium ${
                            anexosCount === 3
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                          title="Assinatura + Doc + Selfie"
                        >
                          <Paperclip className="h-3 w-3" />
                          {anexosCount}/3
                        </span>
                      </TableCell>

                      {/* Data de Envio */}
                      <TableCell className="text-xs text-slate-600 whitespace-nowrap">
                        {new Date(req.created).toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </TableCell>

                      {/* Status */}
                      <TableCell>
                        {req.status === 'pendente' && (
                          <Badge className="bg-blue-100 text-blue-800 border-blue-300 text-[10px] gap-1 whitespace-nowrap">
                            <Clock className="h-3 w-3" /> Aguardando Revisão
                          </Badge>
                        )}
                        {req.status === 'revisada' && (
                          <Badge className="bg-purple-100 text-purple-800 border-purple-300 text-[10px] gap-1 whitespace-nowrap">
                            <Clock className="h-3 w-3" /> Aguarda 1ª Aprov.
                          </Badge>
                        )}
                        {req.status === 'aprovada_1' && (
                          <Badge className="bg-amber-100 text-amber-800 border-amber-300 text-[10px] gap-1 whitespace-nowrap">
                            <Clock className="h-3 w-3" /> Aguarda 2ª Aprov.
                          </Badge>
                        )}
                        {req.status === 'aprovada' && (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px] gap-1 whitespace-nowrap">
                            <CheckCircle2 className="h-3 w-3" /> Homologada
                          </Badge>
                        )}
                        {req.status === 'rejeitada' && (
                          <Badge className="bg-red-100 text-red-800 border-red-300 text-[10px] gap-1 whitespace-nowrap">
                            <XCircle className="h-3 w-3" /> Rejeitada
                          </Badge>
                        )}
                      </TableCell>

                      {/* Ações */}
                      <TableCell
                        className="text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {req.status === 'aprovada' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => handleArchiveSingleRequest(e, req)}
                              title="Arquivar PDF da ficha na pasta de documentos do associado"
                              className="h-8 text-[11px] gap-1 text-slate-700 hover:bg-slate-100 border-slate-300"
                            >
                              <FileText className="h-3 w-3 text-teal-700" />
                              Arquivar Ficha
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenDetail(req)}
                            className="h-8 text-xs gap-1 font-semibold text-teal-800 hover:text-teal-900 hover:bg-teal-50 border-teal-200"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {req.status === 'pendente' ||
                            req.status === 'revisada' ||
                            req.status === 'aprovada_1'
                              ? 'Analisar'
                              : 'Ver Ficha'}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between p-4 border-t border-slate-200 text-xs text-slate-600">
            <span>
              Página {page} de {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="h-7 text-xs"
              >
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="h-7 text-xs"
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Modal de Relatório do Arquivamento Retroativo */}
      <Dialog
        open={isRetroactiveModalOpen}
        onOpenChange={(open) => !open && setIsRetroactiveModalOpen(false)}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Resultado do Arquivamento Retroativo
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Verificação idempotente de pedidos aprovados na pasta de documentos dos associados.
            </DialogDescription>
          </DialogHeader>

          {retroactiveResult && (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-center">
                  <span className="text-[11px] text-slate-500 block">Total Processado</span>
                  <span className="text-lg font-bold text-slate-800">
                    {retroactiveResult.totalProcessed}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-center">
                  <span className="text-[11px] text-emerald-700 block">Arquivados Agora</span>
                  <span className="text-lg font-bold text-emerald-800">
                    {retroactiveResult.archivedRequests}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-center">
                  <span className="text-[11px] text-blue-700 block">Já Arquivados</span>
                  <span className="text-lg font-bold text-blue-800">
                    {retroactiveResult.alreadyArchivedRequests}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-semibold text-slate-700 block">Detalhamento por Pedido:</span>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {retroactiveResult.details.map((item) => (
                    <div
                      key={item.requestId}
                      className="p-2 rounded border border-slate-200 bg-white flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-slate-800">{item.nome}</span>
                        <span className="text-slate-500 ml-2 font-mono">
                          CPF: {formatCpf(item.cpf)}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.detalhe}</p>
                      </div>
                      <Badge
                        className={`text-[10px] shrink-0 ${
                          item.status === 'arquivado'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : item.status === 'ja_arquivado'
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : 'bg-red-100 text-red-800 border-red-300'
                        }`}
                      >
                        {item.status === 'arquivado'
                          ? `Arquivado (+${item.archivedCount})`
                          : item.status === 'ja_arquivado'
                            ? 'Regular'
                            : 'Falha'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsRetroactiveModalOpen(false)}
              className="text-xs"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Relatório da Regeneração Retroativa de PDFs sem imagens */}
      <Dialog open={isRegenModalOpen} onOpenChange={(open) => !open && setIsRegenModalOpen(false)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Resultado da Regeneração Retroativa
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Fichas aprovadas regeradas com assinatura, documento e selfie embutidos (idempotente
              pelo marcador na descrição do documento arquivado).
            </DialogDescription>
          </DialogHeader>

          {regenResult && (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-center">
                  <span className="text-[11px] text-slate-500 block">Processados</span>
                  <span className="text-lg font-bold text-slate-800">
                    {regenResult.totalProcessed}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-center">
                  <span className="text-[11px] text-emerald-700 block">Regeradas</span>
                  <span className="text-lg font-bold text-emerald-800">
                    {regenResult.regeneradas}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-center">
                  <span className="text-[11px] text-blue-700 block">Já Atualizadas</span>
                  <span className="text-lg font-bold text-blue-800">
                    {regenResult.jaAtualizadas}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-center">
                  <span className="text-[11px] text-red-700 block">Falhas</span>
                  <span className="text-lg font-bold text-red-800">{regenResult.falhas}</span>
                </div>
              </div>

              <div className="space-y-2">
                <span className="font-semibold text-slate-700 block">Detalhamento por Pedido:</span>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {regenResult.details.map((item) => (
                    <div
                      key={item.requestId}
                      className="p-2 rounded border border-slate-200 bg-white flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-bold text-slate-800">{item.nome}</span>
                        <span className="text-slate-500 ml-2 font-mono">
                          CPF: {formatCpf(item.cpf)}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.detalhe}</p>
                      </div>
                      <Badge
                        className={`text-[10px] shrink-0 ${
                          item.status === 'regerada'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : item.status === 'ja_atualizada'
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : item.status === 'sem_ficha'
                                ? 'bg-amber-100 text-amber-800 border-amber-300'
                                : 'bg-red-100 text-red-800 border-red-300'
                        }`}
                      >
                        {item.status === 'regerada'
                          ? 'Regerada'
                          : item.status === 'ja_atualizada'
                            ? 'Já Atualizada'
                            : item.status === 'sem_ficha'
                              ? 'Sem Ficha'
                              : 'Falha'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsRegenModalOpen(false)}
              className="text-xs"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Detalhe e Aprovação / Rejeição */}
      <AdhesionDetailModal
        request={selectedRequest}
        isOpen={isDetailOpen}
        onClose={handleCloseDetail}
        onSuccess={() => {
          fetchRequests()
        }}
      />
    </div>
  )
}
