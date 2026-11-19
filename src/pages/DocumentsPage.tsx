import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FileText,
  FileImage,
  FolderArchive,
  Search,
  Filter,
  Eye,
  Edit2,
  Trash2,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  User,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { getDocuments, deleteDocument, getDocumentFileUrl } from '@/services/documents'
import { openBackendFileUrl, fetchBackendFileBlob } from '@/lib/publicUrls'
import { Loader2 } from 'lucide-react'
import { formatCpf } from '@/services/dependents'
import { AssociationDocument, DocumentTipo } from '@/types/association'
import { DocumentUploadModal } from '@/components/DocumentUploadModal'
import { DocumentBatchImportModal } from '@/components/DocumentBatchImportModal'
import { DocumentPreviewModal } from '@/components/DocumentPreviewModal'

export default function DocumentsPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { perfil } = useAuth()

  const [documents, setDocuments] = useState<AssociationDocument[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(25)
  const [loading, setLoading] = useState(true)

  // Filtros
  const [search, setSearch] = useState('')
  const [tipo, setTipo] = useState('todos')
  const [pasta, setPasta] = useState('todas')
  const [sortField, setSortField] = useState('-created')
  // Download autenticado em andamento (blob) — fichas arquivadas (exclusão etc.)
  const [downloadBusyId, setDownloadBusyId] = useState<string | null>(null)

  // Modais
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [batchModalOpen, setBatchModalOpen] = useState(false)
  const [selectedDocument, setSelectedDocument] = useState<AssociationDocument | null>(null)
  const [previewDoc, setPreviewDoc] = useState<AssociationDocument | null>(null)
  const [previewModalOpen, setPreviewModalOpen] = useState(false)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)
  // Ocupado enquanto documento é baixado (blob) para abrir em nova aba / baixar
  const [openDocBusyId, setOpenDocBusyId] = useState<string | null>(null)

  // Caminho PRINCIPAL para abrir documento do backend em nova aba: baixa via fetch
  // autenticado dentro do app e abre via URL de blob local (URL.createObjectURL).
  // NUNCA navegar direto para a URL do backend: o domínio interno é bloqueado pelo
  // navegador na navegação de topo (a aba reservada mostra o progresso do download).
  const handleOpenDocTab = (doc: AssociationDocument) => {
    const viewUrl = getDocumentFileUrl(doc, false)
    if (!viewUrl || openDocBusyId) return
    setOpenDocBusyId(doc.id)
    void openBackendFileUrl(viewUrl, { filename: doc.arquivo })
      .catch(() => false)
      .then((ok) => {
        if (!ok) {
          toast({
            title: 'Não foi possível abrir o documento',
            description:
              'Falha ao baixar o arquivo no servidor. Tente novamente ou use a prévia (olho) na própria página.',
            variant: 'destructive',
          })
        }
      })
      .finally(() => setOpenDocBusyId(null))
  }

  // Download via blob autenticado (o link direto para o backend não é abrível no navegador).
  const handleDownloadDoc = async (doc: AssociationDocument) => {
    const viewUrl = getDocumentFileUrl(doc, false)
    if (!viewUrl) return
    try {
      toast({
        title: 'Baixando documento…',
        description: `${doc.arquivo} — aguarde, arquivos grandes podem levar alguns segundos.`,
      })
      const blob = await fetchBackendFileBlob(viewUrl)
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = doc.arquivo || 'documento'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
      toast({ title: 'Download concluído', description: doc.arquivo })
    } catch (err) {
      toast({
        title: 'Erro ao baixar documento',
        description: err instanceof Error ? err.message : 'Falha ao baixar o arquivo do servidor.',
        variant: 'destructive',
      })
    }
  }

  const fetchDocs = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getDocuments({
        page,
        perPage,
        search,
        tipo,
        pasta,
        sort: sortField,
      })
      setDocuments(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar documentos',
        description: 'Não foi possível buscar a lista de documentos digitalizados.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, tipo, pasta, sortField, toast])

  useEffect(() => {
    fetchDocs()
  }, [fetchDocs])

  useRealtime('documents', () => {
    fetchDocs()
  })

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setPage(1)
    fetchDocs()
  }

  const handleDelete = async () => {
    if (!deleteConfirmId) return
    try {
      await deleteDocument(deleteConfirmId)
      toast({ title: 'Sucesso', description: 'Documento excluído com sucesso.' })
      setDeleteConfirmId(null)
      fetchDocs()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao excluir',
        description: err instanceof Error ? err.message : 'Falha ao remover documento.',
        variant: 'destructive',
      })
    }
  }

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortField(`-${field}`)
    } else {
      setSortField(field)
    }
  }

  // Nome a exibir quando o documento não tem member vinculado (ex.: ficha de
  // excluído do backfill 0178): extrai "Ficha de Exclusão — NOME (CPF ...)".
  const docNomePrincipal = (doc: AssociationDocument): string => {
    const m = (doc.descricao || '').match(/^Ficha de Exclusão —\s*(.+?)\s*\(CPF/)
    return m ? m[1] : 'Não vinculado'
  }

  // Download autenticado de ficha arquivada via fetchBackendFileBlob (o link direto
  // para o backend responde 404 sem o token — nunca usar fetch sem autenticação).
  const handleDownloadFicha = async (doc: AssociationDocument) => {
    const viewUrl = getDocumentFileUrl(doc, false)
    if (!viewUrl || downloadBusyId) return
    setDownloadBusyId(doc.id)
    try {
      const blob = await fetchBackendFileBlob(viewUrl)
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = doc.arquivo || 'ficha.pdf'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
      toast({ title: 'Download concluído', description: doc.arquivo })
    } catch (err) {
      toast({
        title: 'Erro ao baixar ficha',
        description: err instanceof Error ? err.message : 'Falha ao baixar o arquivo do servidor.',
        variant: 'destructive',
      })
    } finally {
      setDownloadBusyId(null)
    }
  }

  const canDelete = perfil === 'admin' || perfil === 'analista'

  return (
    <div className="space-y-6">
      {/* Banner de cabeçalho */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <FileText className="h-7 w-7 text-[#2E9E6B]" />
            Documentos Digitalizados
          </h2>
          <p className="text-sm text-slate-500">
            Arquivo digital com fichas de adesão, recadastramentos e pedidos de benefícios da
            associação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => setBatchModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
          >
            <FolderArchive className="h-4 w-4 text-[#2E9E6B]" />
            Importar em Lote
          </Button>

          <Button
            onClick={() => {
              setSelectedDocument(null)
              setUploadModalOpen(true)
            }}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm text-xs"
          >
            <Plus className="h-4 w-4" />
            Novo Documento
          </Button>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Busca textual */}
          <div className="sm:col-span-6">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Buscar por associado, CPF, descrição ou nome de arquivo..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-10 text-xs sm:text-sm bg-slate-50/70"
              />
            </form>
          </div>

          {/* Filtro por Tipo */}
          <div className="sm:col-span-3">
            <Select
              value={tipo}
              onValueChange={(val) => {
                setTipo(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Tipo de Documento" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os Tipos</SelectItem>
                <SelectItem value="Ficha de Adesão">Ficha de Adesão</SelectItem>
                <SelectItem value="Ficha de Recadastramento">Ficha de Recadastramento</SelectItem>
                <SelectItem value="Pedido de Benefício">Pedido de Benefício</SelectItem>
                <SelectItem value="Ficha de Exclusão">Ficha de Exclusão</SelectItem>
                <SelectItem value="Outro">Outro</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Filtro por Pasta (padrão único de arquivo — v0.0.348) */}
          <div className="sm:col-span-3">
            <Select
              value={pasta}
              onValueChange={(val) => {
                setPasta(val)
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue placeholder="Pasta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as Pastas</SelectItem>
                <SelectItem value="Exclusões">Exclusões</SelectItem>
                <SelectItem value="Adesões">Adesões</SelectItem>
                <SelectItem value="Benefícios">Benefícios</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Itens por página */}
          <div className="sm:col-span-3">
            <Select
              value={String(perPage)}
              onValueChange={(val) => {
                setPerPage(Number(val))
                setPage(1)
              }}
            >
              <SelectTrigger className="h-10 text-xs bg-slate-50/70">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10 por página</SelectItem>
                <SelectItem value="25">25 por página</SelectItem>
                <SelectItem value="50">50 por página</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Tabela de Documentos */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Mobile View */}
        <div className="block md:hidden divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-slate-500">Carregando documentos...</div>
          ) : documents.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              Nenhum documento encontrado. Use &quot;Novo Documento&quot; ou &quot;Importar em
              Lote&quot;.
            </div>
          ) : (
            documents.map((doc) => {
              const isPdf = doc.arquivo.toLowerCase().endsWith('.pdf')
              const memberName = doc.expand?.member?.nome || 'Associado não vinculado'
              const memberId = doc.expand?.member?.id

              return (
                <div
                  key={doc.id}
                  onClick={() => {
                    setPreviewDoc(doc)
                    setPreviewModalOpen(true)
                  }}
                  className="p-4 space-y-2 hover:bg-teal-50/40 active:bg-teal-50/70 cursor-pointer transition-colors duration-150"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setPreviewDoc(doc)
                      setPreviewModalOpen(true)
                    }
                  }}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 font-bold text-[#1A2B3C] text-sm">
                        {isPdf ? (
                          <FileText className="h-4 w-4 text-red-600 shrink-0" />
                        ) : (
                          <FileImage className="h-4 w-4 text-blue-600 shrink-0" />
                        )}
                        <span>{doc.tipo}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {doc.cpf_titular && (
                          <span className="font-mono">CPF: {formatCpf(doc.cpf_titular)}</span>
                        )}
                      </p>
                    </div>

                    <Badge variant="outline" className="text-xs bg-slate-50">
                      {doc.data_documento
                        ? new Date(doc.data_documento).toLocaleDateString('pt-BR')
                        : 'Sem data'}
                    </Badge>
                  </div>

                  <div className="text-xs text-slate-700">
                    {memberId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate(`/associados/${memberId}`)
                        }}
                        className="text-[#0F3A4D] font-semibold hover:underline text-left"
                      >
                        {memberName}
                      </button>
                    ) : (
                      <span className="text-slate-400">{memberName}</span>
                    )}
                    {doc.descricao && <p className="text-slate-500 mt-1">{doc.descricao}</p>}
                  </div>

                  <div
                    className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPreviewDoc(doc)
                        setPreviewModalOpen(true)
                      }}
                      className="h-7 text-xs gap-1 text-teal-700 border-teal-200 hover:bg-teal-50"
                    >
                      <Eye className="h-3 w-3" /> Visualizar
                    </Button>
                    <button
                      type="button"
                      onClick={() => handleOpenDocTab(doc)}
                      className="inline-flex items-center gap-1 text-xs text-teal-700 hover:underline px-2 py-1"
                    >
                      {openDocBusyId === doc.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="h-3.5 w-3.5" />
                      )}{' '}
                      {openDocBusyId === doc.id ? 'Abrindo…' : 'Aba'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadFicha(doc)}
                      className="inline-flex items-center gap-1 text-xs text-slate-600 hover:underline px-2 py-1"
                    >
                      {downloadBusyId === doc.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}{' '}
                      {downloadBusyId === doc.id ? 'Baixando…' : 'Baixar'}
                    </button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelectedDocument(doc)
                        setUploadModalOpen(true)
                      }}
                      className="h-7 text-xs"
                    >
                      <Edit2 className="h-3 w-3" />
                    </Button>
                    {canDelete && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteConfirmId(doc.id)}
                        className="h-7 text-xs text-red-500 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Desktop View */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F1F5F9] text-slate-700 font-semibold border-b border-slate-200">
                <th
                  onClick={() => toggleSort('tipo')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Tipo <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-4 py-3 whitespace-nowrap">Associado Vinculado</th>
                <th className="px-3 py-3 whitespace-nowrap">CPF Titular</th>
                <th className="px-3 py-3 whitespace-nowrap">Arquivo</th>
                <th className="px-4 py-3 whitespace-nowrap">Descrição</th>
                <th
                  onClick={() => toggleSort('data_documento')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Data Documento <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">Registrado Por</th>
                <th
                  onClick={() => toggleSort('created')}
                  className="px-3 py-3 cursor-pointer hover:bg-slate-200/60 whitespace-nowrap"
                >
                  <div className="flex items-center gap-1">
                    Upload em <ArrowUpDown className="h-3 w-3" />
                  </div>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Carregando documentos digitalizados...
                  </td>
                </tr>
              ) : documents.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Nenhum documento encontrado. Use os botões acima para cadastrar ou importar.
                  </td>
                </tr>
              ) : (
                documents.map((doc) => {
                  const isPdf = doc.arquivo.toLowerCase().endsWith('.pdf')
                  const member = doc.expand?.member

                  const badgeClass =
                    doc.tipo === 'Ficha de Adesão'
                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                      : doc.tipo === 'Ficha de Recadastramento'
                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                        : doc.tipo === 'Pedido de Benefício'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : doc.tipo === 'Ficha de Exclusão'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-slate-50 text-slate-700 border-slate-200'

                  return (
                    <tr
                      key={doc.id}
                      onClick={() => handleOpenDocTab(doc)}
                      title="Clique para abrir o documento em nova aba (download seguro via blob)"
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      {' '}
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${badgeClass}`}
                        >
                          {isPdf ? (
                            <FileText className="h-3 w-3 text-red-500" />
                          ) : (
                            <FileImage className="h-3 w-3 text-blue-500" />
                          )}
                          {doc.tipo}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {member ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/associados/${member.id}`)
                            }}
                            className="font-semibold text-[#0F3A4D] hover:underline text-left block truncate max-w-[180px]"
                            title={member.nome}
                          >
                            {member.nome}
                          </button>
                        ) : doc.cpf_titular ? (
                          // Documento sem member (ex.: ficha de excluído) — mostra o nome da descrição (v0.0.351)
                          <span
                            className="font-semibold text-[#0F3A4D] block truncate max-w-[180px]"
                            title={doc.descricao || doc.cpf_titular}
                          >
                            {docNomePrincipal(doc)}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Não vinculado</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600">
                        {doc.cpf_titular ? formatCpf(doc.cpf_titular) : '-'}
                      </td>
                      <td
                        className="px-3 py-3 font-mono text-slate-800 max-w-[200px] truncate"
                        title={doc.arquivo}
                      >
                        <span className="hover:text-teal-700 hover:underline inline-flex items-center gap-1">
                          {doc.arquivo}
                          <ExternalLink className="h-3 w-3 text-slate-400" />
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-slate-600 max-w-[180px] truncate"
                        title={doc.descricao}
                      >
                        {doc.descricao || '-'}
                      </td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                        {doc.data_documento
                          ? new Date(doc.data_documento).toLocaleDateString('pt-BR')
                          : '-'}
                      </td>
                      <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                        {doc.registrado_por || 'Sistema'}
                      </td>
                      <td className="px-3 py-3 text-slate-500 whitespace-nowrap">
                        {new Date(doc.created).toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </td>
                      <td
                        className="px-3 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {/* Abrir em nova aba via blob (caminho principal) */}
                          <button
                            type="button"
                            onClick={() => handleOpenDocTab(doc)}
                            title="Abrir arquivo em nova aba (download seguro via blob)"
                            className="inline-flex h-7 px-2 items-center gap-1 rounded text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200"
                          >
                            {openDocBusyId === doc.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ExternalLink className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden sm:inline">
                              {openDocBusyId === doc.id ? 'Abrindo…' : 'Abrir'}
                            </span>
                          </button>

                          {/* Visualizar Modal */}
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Visualizar Documento em modal"
                            onClick={() => {
                              setPreviewDoc(doc)
                              setPreviewModalOpen(true)
                            }}
                            className="h-7 w-7 text-teal-700 hover:bg-teal-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>

                          {/* Baixar via blob autenticado */}
                          <button
                            type="button"
                            onClick={() => void handleDownloadFicha(doc)}
                            title="Baixar arquivo (download autenticado via blob)"
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
                          >
                            {downloadBusyId === doc.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {/* Editar */}
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Editar"
                            onClick={() => {
                              setSelectedDocument(doc)
                              setUploadModalOpen(true)
                            }}
                            className="h-7 w-7 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit2 className="h-3 w-3" />
                          </Button>

                          {/* Excluir (admin/analista) */}
                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Excluir"
                              onClick={() => setDeleteConfirmId(doc.id)}
                              className="h-7 w-7 text-red-500 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        <div className="flex flex-col sm:flex-row items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-500 gap-2">
          <div>
            Mostrando <strong>{documents.length}</strong> de <strong>{totalItems}</strong>{' '}
            documentos (Página {page} de {totalPages || 1})
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 text-xs gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="h-8 text-xs gap-1"
            >
              Próximo <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Modal Visualização Prévia */}
      <DocumentPreviewModal
        open={previewModalOpen}
        onOpenChange={setPreviewModalOpen}
        document={previewDoc}
        onEdit={(doc) => {
          setSelectedDocument(doc)
          setUploadModalOpen(true)
        }}
      />

      {/* Modal Upload / Edição */}
      <DocumentUploadModal
        open={uploadModalOpen}
        onOpenChange={setUploadModalOpen}
        documentToEdit={selectedDocument}
        onSuccess={fetchDocs}
      />

      {/* Modal Importador em Lote */}
      <DocumentBatchImportModal
        open={batchModalOpen}
        onOpenChange={setBatchModalOpen}
        onSuccess={fetchDocs}
      />

      {/* Confirmação de Exclusão */}
      <AlertDialog
        open={!!deleteConfirmId}
        onOpenChange={(open) => !open && setDeleteConfirmId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F3A4D]">Excluir Documento</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir permanentemente este documento digitalizado? O arquivo
              físico será excluído. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Sim, Excluir Documento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
