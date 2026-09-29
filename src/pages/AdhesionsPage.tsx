import React, { useState, useEffect } from 'react'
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
import { getAdhesionRequests } from '@/services/adhesions'
import { AdhesionDetailModal } from '@/components/AdhesionDetailModal'

export default function AdhesionsPage() {
  const [requests, setRequests] = useState<AdhesionRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  // Filtros
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('pendente') // Começa exibindo as pendentes por conveniência
  const [modoFilter, setModoFilter] = useState('todos')

  // Modal de Detalhe / Decisão
  const [selectedRequest, setSelectedRequest] = useState<AdhesionRequest | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)

  const fetchRequests = async () => {
    setLoading(true)
    try {
      const res = await getAdhesionRequests({
        page,
        perPage: 15,
        search,
        status: statusFilter,
        modo: modoFilter,
        sort: '-created',
      })
      setRequests(res.items)
      setTotalCount(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error('Erro ao buscar fichas de adesão:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRequests()
  }, [page, statusFilter, modoFilter])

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
                  <SelectItem value="pendente" className="text-xs">
                    Somente Pendentes de Aprovação
                  </SelectItem>
                  <SelectItem value="aprovada" className="text-xs">
                    Aprovadas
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
          {statusFilter === 'pendente' && (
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
                          <Badge className="bg-blue-100 text-blue-800 border-blue-300 text-[10px] gap-1">
                            <Clock className="h-3 w-3" /> Pendente
                          </Badge>
                        )}
                        {req.status === 'aprovada' && (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px] gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Aprovada
                          </Badge>
                        )}
                        {req.status === 'rejeitada' && (
                          <Badge className="bg-red-100 text-red-800 border-red-300 text-[10px] gap-1">
                            <XCircle className="h-3 w-3" /> Rejeitada
                          </Badge>
                        )}
                      </TableCell>

                      {/* Ações */}
                      <TableCell
                        className="text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenDetail(req)}
                          className="h-8 text-xs gap-1 font-semibold text-teal-800 hover:text-teal-900 hover:bg-teal-50 border-teal-200"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {req.status === 'pendente' ? 'Analisar' : 'Ver Ficha'}
                        </Button>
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

      {/* Modal de Detalhe e Aprovação / Rejeição */}
      <AdhesionDetailModal
        request={selectedRequest}
        isOpen={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false)
          setSelectedRequest(null)
        }}
        onSuccess={() => {
          fetchRequests()
        }}
      />
    </div>
  )
}
