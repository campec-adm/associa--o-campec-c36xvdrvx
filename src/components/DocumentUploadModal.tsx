import React, { useState, useRef, useEffect } from 'react'
import {
  UploadCloud,
  FileText,
  FileImage,
  X,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Loader2,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import {
  createDocument,
  createExcluidoDocumentoExtra,
  updateDocument,
  inferDocumentType,
} from '@/services/documents'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import pb from '@/lib/pocketbase/client'
import { Badge } from '@/components/ui/badge'
import { AssociationDocument, DocumentTipo, Member } from '@/types/association'

interface DocumentUploadModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  member?: Member | null
  documentToEdit?: AssociationDocument | null
  onSuccess: () => void
}

interface QueuedFile {
  file: File
  id: string
  tipo: DocumentTipo
  descricao: string
  dataDocumento: string
}

/** Destino da vinculação: associado ativo (members) OU excluído (excluidos) */
interface DestinoOption {
  kind: 'member' | 'excluido'
  id: string
  nome: string
  cpf: string
}

const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB

export function DocumentUploadModal({
  open,
  onOpenChange,
  member,
  documentToEdit,
  onSuccess,
}: DocumentUploadModalProps) {
  const { user } = useAuth()
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isEditing = Boolean(documentToEdit)

  // Estados para edição simples
  const [editTipo, setEditTipo] = useState<DocumentTipo>('Ficha de Adesão')
  const [editDescricao, setEditDescricao] = useState('')
  const [editDataDoc, setEditDataDoc] = useState('')
  const [editReplacementFile, setEditReplacementFile] = useState<File | null>(null)

  // Estados para upload de múltiplos arquivos (modo novo documento)
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([])
  const [globalTipo, setGlobalTipo] = useState<DocumentTipo>('Ficha de Adesão')
  const [globalDataDoc, setGlobalDataDoc] = useState('')
  const [globalDescricao, setGlobalDescricao] = useState('')

  // Vinculação obrigatória (v0.0.396): o modal não salva mais sem pessoa
  // vinculada — buscamos em members E excluidos; excluído vai para a ficha dele.
  const [destinoQuery, setDestinoQuery] = useState('')
  const [destinoOptions, setDestinoOptions] = useState<DestinoOption[]>([])
  const [destinoSelecionado, setDestinoSelecionado] = useState<DestinoOption | null>(null)
  const [buscandoDestino, setBuscandoDestino] = useState(false)

  const [isDragging, setIsDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null,
  )

  useEffect(() => {
    if (documentToEdit) {
      setEditTipo(documentToEdit.tipo || 'Outro')
      setEditDescricao(documentToEdit.descricao || '')
      setEditDataDoc(
        documentToEdit.data_documento ? documentToEdit.data_documento.split('T')[0] : '',
      )
      setEditReplacementFile(null)
      setQueuedFiles([])
    } else {
      setEditTipo('Ficha de Adesão')
      setEditDescricao('')
      setEditDataDoc('')
      setEditReplacementFile(null)
      setQueuedFiles([])
      setGlobalTipo('Ficha de Adesão')
      setGlobalDataDoc('')
      setGlobalDescricao('')
      setDestinoQuery('')
      setDestinoOptions([])
      setDestinoSelecionado(null)
    }
  }, [documentToEdit, open])

  // Busca de destino (v0.0.396): consulta members E excluidos por nome/CPF.
  useEffect(() => {
    if (!open || isEditing || member) return
    const termo = destinoQuery.trim().replace(/'/g, '')
    if (termo.length < 2) {
      setDestinoOptions([])
      return
    }
    setBuscandoDestino(true)
    const timer = setTimeout(async () => {
      const norm = normalizeCpf(termo)
      const filtro =
        norm.length === 11 ? `(cpf = '${norm}' || nome ~ '${termo}')` : `nome ~ '${termo}'`
      try {
        const [resMembers, resExcluidos] = await Promise.all([
          pb
            .collection('members')
            .getList(1, 8, { filter: filtro, sort: 'nome', fields: 'id,nome,cpf' })
            .catch(() => null),
          pb
            .collection('excluidos')
            .getList(1, 8, { filter: filtro, sort: 'nome', fields: 'id,nome,cpf' })
            .catch(() => null),
        ])
        const opts: DestinoOption[] = []
        for (const m of resMembers?.items ?? []) {
          opts.push({ kind: 'member', id: m.id, nome: m.nome, cpf: m.cpf || '' })
        }
        for (const ex of resExcluidos?.items ?? []) {
          opts.push({ kind: 'excluido', id: ex.id, nome: ex.nome, cpf: ex.cpf || '' })
        }
        setDestinoOptions(opts)
      } finally {
        setBuscandoDestino(false)
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [open, isEditing, member, destinoQuery])

  const validateAndAddFiles = (files: FileList | File[]) => {
    const fileList = Array.from(files)
    const validFiles: QueuedFile[] = []

    for (const f of fileList) {
      if (!ALLOWED_MIME_TYPES.includes(f.type) && !f.name.match(/\.(pdf|jpe?g|png|webp)$/i)) {
        toast({
          title: 'Arquivo não suportado',
          description: `O arquivo "${f.name}" não é um PDF, JPG, PNG ou WEBP.`,
          variant: 'destructive',
        })
        continue
      }
      if (f.size > MAX_FILE_SIZE) {
        toast({
          title: 'Arquivo muito grande',
          description: `O arquivo "${f.name}" excede o limite de 20 MB.`,
          variant: 'destructive',
        })
        continue
      }

      if (isEditing) {
        setEditReplacementFile(f)
        return
      }

      const inferred = inferDocumentType(f.name)
      validFiles.push({
        file: f,
        id: `${f.name}-${f.size}-${Date.now()}-${Math.random()}`,
        tipo: inferred,
        descricao: globalDescricao || '',
        dataDocumento: globalDataDoc || '',
      })
    }

    if (validFiles.length > 0) {
      setQueuedFiles((prev) => [...prev, ...validFiles])
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer?.files?.length) {
      validateAndAddFiles(e.dataTransfer.files)
    }
  }

  const removeQueuedFile = (id: string) => {
    setQueuedFiles((prev) => prev.filter((item) => item.id !== id))
  }

  const updateQueuedFile = (id: string, updates: Partial<QueuedFile>) => {
    setQueuedFiles((prev) => prev.map((item) => (item.id === id ? { ...item, ...updates } : item)))
  }

  const applyGlobalTipoToAll = (tipo: DocumentTipo) => {
    setGlobalTipo(tipo)
    setQueuedFiles((prev) => prev.map((item) => ({ ...item, tipo })))
  }

  const applyGlobalDataToAll = (dataDocumento: string) => {
    setGlobalDataDoc(dataDocumento)
    setQueuedFiles((prev) => prev.map((item) => ({ ...item, dataDocumento })))
  }

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const userName = user?.nome_completo || user?.name || user?.email || 'Sistema'

    if (isEditing && documentToEdit) {
      try {
        setSubmitting(true)
        await updateDocument({
          id: documentToEdit.id,
          tipo: editTipo,
          descricao: editDescricao,
          data_documento: editDataDoc || undefined,
          arquivo: editReplacementFile || undefined,
          registrado_por: userName,
        })
        toast({
          title: 'Documento atualizado',
          description: 'As alterações foram salvas com sucesso.',
        })
        onOpenChange(false)
        onSuccess()
      } catch (err: unknown) {
        toast({
          title: 'Erro ao atualizar documento',
          description: err instanceof Error ? err.message : 'Falha ao salvar alterações.',
          variant: 'destructive',
        })
      } finally {
        setSubmitting(false)
      }
      return
    }

    // Modo novo(s) documento(s)
    if (queuedFiles.length === 0) {
      toast({
        title: 'Nenhum arquivo selecionado',
        description: 'Selecione ou arraste ao menos um arquivo para fazer o upload.',
        variant: 'destructive',
      })
      return
    }

    // v0.0.396: bloqueia salvamento sem pessoa vinculada (evita registros órfãos)
    const destino: DestinoOption | null = member
      ? { kind: 'member', id: member.id, nome: member.nome, cpf: member.cpf || '' }
      : destinoSelecionado
    if (!destino) {
      toast({
        title: 'Pessoa não vinculada',
        description:
          'Vincule o documento a uma pessoa antes de salvar: busque pelo nome ou CPF (associados ativos ou excluídos).',
        variant: 'destructive',
      })
      return
    }

    try {
      setSubmitting(true)
      let countSuccess = 0
      const total = queuedFiles.length

      for (let i = 0; i < total; i++) {
        const item = queuedFiles[i]
        setUploadProgress({ current: i + 1, total })

        if (destino.kind === 'excluido') {
          // Excluído: grava na própria ficha (campo documento_extra), sem criar
          // registro em documents (v0.0.396 — evita órfãos como os da Liduina).
          await createExcluidoDocumentoExtra({
            excluidoId: destino.id,
            arquivo: item.file,
            descricao: item.descricao || `Documento digitalizado (${item.file.name})`,
            registradoPor: userName,
            dataDocumento: item.dataDocumento || undefined,
          })
        } else {
          await createDocument({
            memberId: destino.id,
            cpf_titular: destino.cpf || undefined,
            tipo: item.tipo,
            arquivo: item.file,
            descricao: item.descricao || undefined,
            data_documento: item.dataDocumento || undefined,
            registrado_por: userName,
          })
        }
        countSuccess++
      }

      toast({
        title: 'Upload concluído com sucesso',
        description: `${countSuccess} documento(s) digitalizado(s) arquivado(s).`,
      })
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      toast({
        title: 'Erro durante o upload',
        description:
          err instanceof Error ? err.message : 'Ocorreu um erro ao enviar um ou mais documentos.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
      setUploadProgress(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(val) => !submitting && onOpenChange(val)}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-[#0F3A4D] flex items-center gap-2">
            <UploadCloud className="h-5 w-5 text-[#2E9E6B]" />
            {isEditing ? 'Editar Documento Digitalizado' : 'Novo Documento Digitalizado'}
          </DialogTitle>
          <DialogDescription>
            {member ? (
              <span>
                Vinculado ao associado: <strong className="text-slate-800">{member.nome}</strong>{' '}
                {member.cpf && <span className="font-mono">({member.cpf})</span>}
              </span>
            ) : (
              'Envie arquivos digitalizados (PDF, JPG, PNG, WEBP) de até 20 MB.'
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Se estiver editando: formulário único do registro */}
          {isEditing && documentToEdit ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-tipo" className="text-xs font-semibold text-slate-700">
                    Tipo do Documento *
                  </Label>
                  <Select
                    value={editTipo}
                    onValueChange={(val) => setEditTipo(val as DocumentTipo)}
                  >
                    <SelectTrigger id="edit-tipo" className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Ficha de Adesão">Ficha de Adesão</SelectItem>
                      <SelectItem value="Ficha de Recadastramento">
                        Ficha de Recadastramento
                      </SelectItem>
                      <SelectItem value="Pedido de Benefício">Pedido de Benefício</SelectItem>
                      <SelectItem value="Outro">Outro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-data" className="text-xs font-semibold text-slate-700">
                    Data do Documento (Físico)
                  </Label>
                  <Input
                    id="edit-data"
                    type="date"
                    value={editDataDoc}
                    onChange={(e) => setEditDataDoc(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-desc" className="text-xs font-semibold text-slate-700">
                  Descrição / Observações (opcional)
                </Label>
                <Input
                  id="edit-desc"
                  placeholder="Ex: Assinatura legível, homologado em 2021..."
                  value={editDescricao}
                  onChange={(e) => setEditDescricao(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              {/* Arquivo atual e substituição opcional */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Arquivo Atual:</span>
                  <span className="text-slate-600 font-mono truncate max-w-xs">
                    {documentToEdit.arquivo}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <Label className="text-xs font-semibold text-slate-700 block mb-1">
                    Substituir Arquivo (opcional)
                  </Label>
                  {editReplacementFile ? (
                    <div className="flex items-center justify-between bg-white border border-teal-200 rounded p-2 text-xs">
                      <span className="font-medium text-teal-800 truncate">
                        {editReplacementFile.name} ({formatFileSize(editReplacementFile.size)})
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-slate-400 hover:text-red-500"
                        onClick={() => setEditReplacementFile(null)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs h-8"
                    >
                      Selecionar Novo Arquivo...
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Modo Criação com Drag & Drop e Múltiplos Arquivos */
            <div className="space-y-4">
              {/* Vinculação obrigatória a uma pessoa (v0.0.396) */}
              <div className="space-y-1.5">
                <Label htmlFor="destino-doc" className="text-xs font-semibold text-slate-700">
                  Pessoa vinculada (obrigatório) *
                </Label>
                {member ? (
                  <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs">
                    <span className="font-medium text-teal-900">{member.nome}</span>{' '}
                    {member.cpf && (
                      <span className="font-mono text-teal-800">{formatCpf(member.cpf)}</span>
                    )}
                  </div>
                ) : destinoSelecionado ? (
                  <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <Badge
                        variant="secondary"
                        className={`shrink-0 ${
                          destinoSelecionado.kind === 'excluido'
                            ? 'border-amber-200 bg-amber-100 text-amber-800'
                            : 'border-teal-200 bg-teal-100 text-teal-800'
                        }`}
                      >
                        {destinoSelecionado.kind === 'excluido' ? 'Excluído' : 'Associado'}
                      </Badge>
                      <span className="truncate font-medium text-slate-800">
                        {destinoSelecionado.nome}
                      </span>
                      <span className="shrink-0 font-mono text-slate-500">
                        {formatCpf(destinoSelecionado.cpf)}
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[11px] text-slate-500"
                      onClick={() => {
                        setDestinoSelecionado(null)
                        setDestinoQuery('')
                        setDestinoOptions([])
                      }}
                    >
                      trocar
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Input
                      id="destino-doc"
                      value={destinoQuery}
                      onChange={(e) => setDestinoQuery(e.target.value)}
                      placeholder="Buscar associado ou excluído por nome ou CPF..."
                      autoComplete="off"
                      className="h-8 bg-white text-xs"
                    />
                    {buscandoDestino && (
                      <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Loader2 className="h-3 w-3 animate-spin" /> Buscando...
                      </p>
                    )}
                    {destinoOptions.length > 0 && (
                      <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                        {destinoOptions.map((opt) => (
                          <button
                            type="button"
                            key={`${opt.kind}-${opt.id}`}
                            onClick={() => setDestinoSelecionado(opt)}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-teal-50 focus-visible:bg-teal-50"
                          >
                            <Badge
                              variant="secondary"
                              className={`shrink-0 ${
                                opt.kind === 'excluido'
                                  ? 'border-amber-200 bg-amber-100 text-amber-800'
                                  : 'border-teal-200 bg-teal-100 text-teal-800'
                              }`}
                            >
                              {opt.kind === 'excluido' ? 'Excluído' : 'Associado'}
                            </Badge>
                            <span className="truncate font-medium text-slate-800">{opt.nome}</span>
                            <span className="shrink-0 font-mono text-[10px] text-slate-500">
                              {formatCpf(opt.cpf)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {!buscandoDestino &&
                      destinoQuery.trim().length >= 2 &&
                      destinoOptions.length === 0 && (
                        <p className="text-[11px] text-slate-500">
                          Nenhuma pessoa encontrada. O arquivo não pode ser salvo sem uma pessoa
                          vinculada.
                        </p>
                      )}
                  </div>
                )}
              </div>

              {/* Dropzone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-[#2E9E6B] bg-[#E6F7EF]'
                    : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-xs border border-slate-200 text-[#2E9E6B] mb-2">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="text-xs font-semibold text-slate-700">
                  Arraste e solte arquivos aqui ou{' '}
                  <span className="text-[#0F3A4D] underline">clique para selecionar</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Formatos aceitos: PDF, JPG, PNG, WEBP &bull; Até 20 MB por arquivo &bull; Aceita
                  múltiplos arquivos
                </p>
              </div>

              {/* Parâmetros Globais / Padrão aplicáveis a novos itens */}
              {queuedFiles.length > 1 && (
                <div className="rounded-lg border border-teal-100 bg-teal-50/50 p-3 space-y-2 text-xs">
                  <span className="font-semibold text-teal-900 block">
                    Definir dados para todos os {queuedFiles.length} arquivos selecionados:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[11px] text-teal-800">Tipo padrão</Label>
                      <Select
                        value={globalTipo}
                        onValueChange={(val) => applyGlobalTipoToAll(val as DocumentTipo)}
                      >
                        <SelectTrigger className="h-8 text-xs bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Ficha de Adesão">Ficha de Adesão</SelectItem>
                          <SelectItem value="Ficha de Recadastramento">
                            Ficha de Recadastramento
                          </SelectItem>
                          <SelectItem value="Pedido de Benefício">Pedido de Benefício</SelectItem>
                          <SelectItem value="Outro">Outro</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-[11px] text-teal-800">Data padrão do documento</Label>
                      <Input
                        type="date"
                        value={globalDataDoc}
                        onChange={(e) => applyGlobalDataToAll(e.target.value)}
                        className="h-8 text-xs bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Lista dos arquivos enfileirados */}
              {queuedFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                    <span>Arquivos selecionados ({queuedFiles.length}):</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setQueuedFiles([])}
                      className="h-6 text-[11px] text-red-600 hover:text-red-700"
                    >
                      Limpar todos
                    </Button>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                    {queuedFiles.map((item) => {
                      const isPdf =
                        item.file.type.includes('pdf') || item.file.name.endsWith('.pdf')
                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs shadow-xs space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 overflow-hidden">
                              {isPdf ? (
                                <FileText className="h-4 w-4 text-red-600 shrink-0" />
                              ) : (
                                <FileImage className="h-4 w-4 text-blue-600 shrink-0" />
                              )}
                              <div className="overflow-hidden">
                                <span className="font-medium text-slate-800 truncate block">
                                  {item.file.name}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {formatFileSize(item.file.size)}
                                </span>
                              </div>
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => removeQueuedFile(item.id)}
                              className="h-6 w-6 text-slate-400 hover:text-red-500 shrink-0"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-100">
                            <div>
                              <Label className="text-[10px] text-slate-500">Tipo</Label>
                              <Select
                                value={item.tipo}
                                onValueChange={(val) =>
                                  updateQueuedFile(item.id, { tipo: val as DocumentTipo })
                                }
                              >
                                <SelectTrigger className="h-7 text-[11px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Ficha de Adesão">Ficha de Adesão</SelectItem>
                                  <SelectItem value="Ficha de Recadastramento">
                                    Ficha de Recadastramento
                                  </SelectItem>
                                  <SelectItem value="Pedido de Benefício">
                                    Pedido de Benefício
                                  </SelectItem>
                                  <SelectItem value="Outro">Outro</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>

                            <div>
                              <Label className="text-[10px] text-slate-500">Data Documento</Label>
                              <Input
                                type="date"
                                value={item.dataDocumento}
                                onChange={(e) =>
                                  updateQueuedFile(item.id, { dataDocumento: e.target.value })
                                }
                                className="h-7 text-[11px]"
                              />
                            </div>

                            <div>
                              <Label className="text-[10px] text-slate-500">Descrição</Label>
                              <Input
                                placeholder="Observação..."
                                value={item.descricao}
                                onChange={(e) =>
                                  updateQueuedFile(item.id, { descricao: e.target.value })
                                }
                                className="h-7 text-[11px]"
                              />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Input oculto para seleção de arquivos */}
          <input
            ref={fileInputRef}
            type="file"
            multiple={!isEditing}
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                validateAndAddFiles(e.target.files)
                e.target.value = ''
              }
            }}
          />

          {/* Barra de progresso se enviando múltiplos */}
          {uploadProgress && (
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 text-xs flex items-center gap-3">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F3A4D]" />
              <div className="flex-1">
                <span className="font-semibold text-[#0F3A4D]">
                  Enviando arquivo {uploadProgress.current} de {uploadProgress.total}...
                </span>
                <div className="w-full bg-teal-200 h-1.5 rounded-full mt-1 overflow-hidden">
                  <div
                    className="bg-[#2E9E6B] h-full transition-all duration-200"
                    style={{
                      width: `${(uploadProgress.current / uploadProgress.total) * 100}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={submitting || (!isEditing && queuedFiles.length === 0)}
              className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs gap-1.5 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Salvando...
                </>
              ) : isEditing ? (
                'Salvar Alterações'
              ) : (
                `Enviar ${queuedFiles.length > 0 ? `(${queuedFiles.length})` : ''}`
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
