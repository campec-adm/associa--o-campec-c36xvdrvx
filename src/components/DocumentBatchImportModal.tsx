import React, { useState, useRef } from 'react'
import {
  FolderArchive,
  UploadCloud,
  FileText,
  FileImage,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  X,
  Search,
  Loader2,
  UserCheck,
  UserX,
  HelpCircle,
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
import { Badge } from '@/components/ui/badge'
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
  extractCpfFromFilename,
  inferDocumentType,
  lookupMembersByCpfs,
  createDocument,
} from '@/services/documents'
import { formatCpf, normalizeCpf } from '@/services/dependents'
import { DocumentTipo, Member } from '@/types/association'

interface DocumentBatchImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

interface BatchItem {
  id: string
  file: File
  cpfDetected: string | null
  member: Member | null
  status: 'valid' | 'not_found' | 'invalid_cpf'
  tipo: DocumentTipo
  descricao?: string
  dataDocumento?: string
}

interface ImportSummary {
  sent: number
  ignored: { fileName: string; reason: string }[]
}

const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB

export function DocumentBatchImportModal({
  open,
  onOpenChange,
  onSuccess,
}: DocumentBatchImportModalProps) {
  const { user } = useAuth()
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [items, setItems] = useState<BatchItem[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)

  const resetState = () => {
    setItems([])
    setAnalyzing(false)
    setIsDragging(false)
    setImporting(false)
    setProgress(null)
    setSummary(null)
  }

  const handleOpenChange = (newOpen: boolean) => {
    if (!importing) {
      if (!newOpen) resetState()
      onOpenChange(newOpen)
    }
  }

  const processFiles = async (fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList)
    if (rawFiles.length === 0) return

    setAnalyzing(true)
    try {
      const candidates: {
        file: File
        cpf: string | null
        tipo: DocumentTipo
        id: string
      }[] = []

      for (const file of rawFiles) {
        // Valida extensão e tamanho
        const isSupported =
          ALLOWED_MIME_TYPES.includes(file.type) || file.name.match(/\.(pdf|jpe?g|png|webp)$/i)
        if (!isSupported || file.size > MAX_FILE_SIZE) {
          continue
        }

        const cpf = extractCpfFromFilename(file.name)
        const tipo = inferDocumentType(file.name)
        candidates.push({
          file,
          cpf,
          tipo,
          id: `${file.name}-${file.size}-${Math.random()}`,
        })
      }

      // CPFs únicos a consultar
      const cpfsToLookup = candidates
        .map((c) => c.cpf)
        .filter((c): c is string => typeof c === 'string' && c.length === 11)

      const membersMap = await lookupMembersByCpfs(cpfsToLookup)

      const processedItems: BatchItem[] = candidates.map((cand) => {
        if (!cand.cpf) {
          return {
            id: cand.id,
            file: cand.file,
            cpfDetected: null,
            member: null,
            status: 'invalid_cpf',
            tipo: cand.tipo,
          }
        }

        const foundMember = membersMap[cand.cpf] || null
        return {
          id: cand.id,
          file: cand.file,
          cpfDetected: cand.cpf,
          member: foundMember,
          status: foundMember ? 'valid' : 'not_found',
          tipo: cand.tipo,
        }
      })

      setItems(processedItems)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao analisar arquivos',
        description: 'Falha ao consultar associados correspondentes aos arquivos.',
        variant: 'destructive',
      })
    } finally {
      setAnalyzing(false)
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
      processFiles(e.dataTransfer.files)
    }
  }

  const updateItemTipo = (id: string, tipo: DocumentTipo) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, tipo } : item)))
  }

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }

  const handleExecuteImport = async () => {
    if (items.length === 0) return

    setImporting(true)
    const validItems = items.filter((it) => it.status === 'valid' && it.member)
    const ignoredItems = items.filter((it) => it.status !== 'valid' || !it.member)

    const ignoredList: { fileName: string; reason: string }[] = ignoredItems.map((it) => ({
      fileName: it.file.name,
      reason:
        it.status === 'invalid_cpf'
          ? 'CPF não detectado no nome do arquivo'
          : `CPF ${formatCpf(it.cpfDetected)} não encontrado no cadastro de associados`,
    }))

    const userName = user?.nome_completo || user?.name || user?.email || 'Importador em Lote'
    let successCount = 0

    try {
      for (let i = 0; i < validItems.length; i++) {
        const item = validItems[i]
        setProgress({ current: i + 1, total: validItems.length })

        try {
          await createDocument({
            memberId: item.member!.id,
            cpf_titular: item.member!.cpf || item.cpfDetected || undefined,
            tipo: item.tipo,
            arquivo: item.file,
            descricao: `Importado em lote (${item.file.name})`,
            registrado_por: userName,
          })
          successCount++
        } catch (fileErr) {
          console.error(`Erro ao subir ${item.file.name}:`, fileErr)
          ignoredList.push({
            fileName: item.file.name,
            reason: fileErr instanceof Error ? fileErr.message : 'Falha no upload do arquivo',
          })
        }
      }

      setSummary({
        sent: successCount,
        ignored: ignoredList,
      })

      toast({
        title: 'Importação em lote concluída',
        description: `${successCount} arquivo(s) importado(s) com sucesso. ${ignoredList.length} ignorado(s).`,
      })

      onSuccess()
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro na importação',
        description: 'Ocorreu um erro durante o processo de envio dos arquivos.',
        variant: 'destructive',
      })
    } finally {
      setImporting(false)
      setProgress(null)
    }
  }

  const validCount = items.filter((i) => i.status === 'valid').length
  const notFoundCount = items.filter((i) => i.status === 'not_found').length
  const invalidCpfCount = items.filter((i) => i.status === 'invalid_cpf').length

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-[#0F3A4D] flex items-center gap-2">
            <FolderArchive className="h-5 w-5 text-[#2E9E6B]" />
            Importador em Lote de Documentos Digitalizados
          </DialogTitle>
          <DialogDescription>
            Faça upload de múltiplos documentos de uma vez. O sistema identifica o associado pelo
            <strong> CPF contido no nome do arquivo</strong> (ex:{' '}
            <span className="font-mono text-slate-800">12345678900_ficha.pdf</span> ou{' '}
            <span className="font-mono text-slate-800">123.456.789-00 recadastramento.pdf</span>) e
            deduz o tipo do documento.
          </DialogDescription>
        </DialogHeader>

        {/* Resumo pós-importação */}
        {summary ? (
          <div className="space-y-4 py-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Processamento Finalizado
              </div>
              <p className="text-xs text-emerald-800 mt-1">
                <strong>{summary.sent}</strong> documento(s) associado(s) e arquivado(s) com sucesso
                no sistema.
              </p>
            </div>

            {summary.ignored.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 space-y-2">
                <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Arquivos Não Importados ({summary.ignored.length})
                </div>
                <p className="text-[11px] text-amber-800">
                  Os seguintes arquivos foram ignorados porque o associado não existe ou o CPF não
                  foi identificado:
                </p>
                <div className="max-h-48 overflow-y-auto rounded border border-amber-200 bg-white divide-y divide-amber-100 text-xs">
                  {summary.ignored.map((item, idx) => (
                    <div key={idx} className="p-2 flex items-start justify-between gap-2">
                      <span className="font-medium text-slate-800 truncate">{item.fileName}</span>
                      <span className="text-[11px] text-amber-700 whitespace-nowrap">
                        {item.reason}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter className="pt-2 border-t">
              <Button
                onClick={() => handleOpenChange(false)}
                className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs"
              >
                Concluir e Fechar
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            {/* Dropzone */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-[#2E9E6B] bg-[#E6F7EF]'
                  : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-xs border border-slate-200 text-[#2E9E6B] mb-2">
                <UploadCloud className="h-6 w-6" />
              </div>
              <p className="text-xs font-semibold text-slate-700">
                Arraste múltiplos arquivos aqui ou{' '}
                <span className="text-[#0F3A4D] underline">clique para selecionar</span>
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Formatos: PDF, JPG, PNG, WEBP (até 20 MB por arquivo) &bull; Nome deve conter o CPF
                do associado
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  processFiles(e.target.files)
                  e.target.value = ''
                }
              }}
            />

            {analyzing && (
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-4 text-xs flex items-center justify-center gap-3">
                <Loader2 className="h-4 w-4 animate-spin text-[#0F3A4D]" />
                <span className="font-semibold text-[#0F3A4D]">
                  Analisando nomes de arquivos e consultando CPFs no cadastro de associados...
                </span>
              </div>
            )}

            {/* Tabela de prévia */}
            {items.length > 0 && (
              <div className="space-y-3">
                {/* Métricas do lote */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-100 rounded-lg text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">
                      Total analisado: {items.length}
                    </span>
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 gap-1">
                      <UserCheck className="h-3 w-3" /> {validCount} prontos para envio
                    </Badge>
                    {notFoundCount > 0 && (
                      <Badge className="bg-red-100 text-red-800 border-red-200 hover:bg-red-100 gap-1">
                        <UserX className="h-3 w-3" /> {notFoundCount} CPF não cadastrado
                      </Badge>
                    )}
                    {invalidCpfCount > 0 && (
                      <Badge className="bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-100 gap-1">
                        <HelpCircle className="h-3 w-3" /> {invalidCpfCount} sem CPF no nome
                      </Badge>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setItems([])}
                    className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                  >
                    Limpar lista
                  </Button>
                </div>

                {/* Tabela */}
                <div className="border border-slate-200 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#F1F5F9] text-slate-700 font-semibold sticky top-0 border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">Arquivo</th>
                        <th className="p-2.5">CPF Detectado</th>
                        <th className="p-2.5">Associado Encontrado</th>
                        <th className="p-2.5">Tipo Inferido</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Remover</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {items.map((item) => {
                        const isPdf =
                          item.file.type.includes('pdf') || item.file.name.endsWith('.pdf')
                        return (
                          <tr
                            key={item.id}
                            className={`hover:bg-slate-50 ${
                              item.status === 'not_found'
                                ? 'bg-red-50/30'
                                : item.status === 'invalid_cpf'
                                  ? 'bg-amber-50/30'
                                  : ''
                            }`}
                          >
                            <td className="p-2.5 max-w-[200px]">
                              <div className="flex items-center gap-1.5">
                                {isPdf ? (
                                  <FileText className="h-4 w-4 text-red-600 shrink-0" />
                                ) : (
                                  <FileImage className="h-4 w-4 text-blue-600 shrink-0" />
                                )}
                                <span
                                  className="font-medium text-slate-800 truncate"
                                  title={item.file.name}
                                >
                                  {item.file.name}
                                </span>
                              </div>
                            </td>
                            <td className="p-2.5 font-mono text-slate-600">
                              {item.cpfDetected ? (
                                formatCpf(item.cpfDetected)
                              ) : (
                                <span className="text-amber-600">Não detectado</span>
                              )}
                            </td>
                            <td className="p-2.5">
                              {item.member ? (
                                <div>
                                  <span className="font-semibold text-slate-900 block truncate max-w-[180px]">
                                    {item.member.nome}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    Cód: {item.member.controle || '-'}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-red-600 font-medium">
                                  {item.status === 'invalid_cpf'
                                    ? 'Sem CPF para vincular'
                                    : 'Associado não cadastrado'}
                                </span>
                              )}
                            </td>
                            <td className="p-2.5">
                              <Select
                                value={item.tipo}
                                onValueChange={(val) =>
                                  updateItemTipo(item.id, val as DocumentTipo)
                                }
                              >
                                <SelectTrigger className="h-7 text-[11px] w-[170px]">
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
                            </td>
                            <td className="p-2.5">
                              {item.status === 'valid' ? (
                                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Pronto
                                </span>
                              ) : item.status === 'not_found' ? (
                                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-red-100 text-red-800">
                                  <XCircle className="h-3 w-3" /> Não encontrado
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-800">
                                  <AlertTriangle className="h-3 w-3" /> Sem CPF
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => removeItem(item.id)}
                                className="h-6 w-6 text-slate-400 hover:text-red-600"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded border border-slate-200">
                  <p>
                    <strong>Atenção:</strong> Ao confirmar o envio, apenas os arquivos com associado
                    encontrado serão importados ({validCount}). Os arquivos sem correspondência (
                    {notFoundCount + invalidCpfCount}) serão ignorados e listados ao final.
                  </p>
                </div>
              </div>
            )}

            {/* Progresso de upload */}
            {progress && (
              <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 text-xs flex items-center gap-3">
                <Loader2 className="h-4 w-4 animate-spin text-[#0F3A4D]" />
                <div className="flex-1">
                  <span className="font-semibold text-[#0F3A4D]">
                    Importando documento {progress.current} de {progress.total}...
                  </span>
                  <div className="w-full bg-teal-200 h-1.5 rounded-full mt-1 overflow-hidden">
                    <div
                      className="bg-[#2E9E6B] h-full transition-all duration-200"
                      style={{
                        width: `${(progress.current / progress.total) * 100}%`,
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
                disabled={importing || analyzing}
                onClick={() => handleOpenChange(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={importing || analyzing || validCount === 0}
                onClick={handleExecuteImport}
                className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs gap-1.5 shadow-sm"
              >
                {importing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Importando...
                  </>
                ) : (
                  `Confirmar Importação (${validCount})`
                )}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
