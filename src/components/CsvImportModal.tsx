import React, { useState } from 'react'
import {
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  ArrowRight,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import { createMember } from '@/services/members'
import { Member } from '@/types/association'
import { CATEGORIAS_OFICIAIS, getCategoriaLabel } from '@/lib/constants/categories'

interface CsvImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

// Campos disponíveis no schema da coleção `members`
const SYSTEM_FIELDS: { key: keyof Member; label: string; required?: boolean }[] = [
  { key: 'controle', label: 'Código de Controle (controle)' },
  { key: 'categoria', label: 'Categoria (categoria)' },
  { key: 'cpf', label: 'CPF (cpf)' },
  { key: 'nome', label: 'Nome Completo (nome)', required: true },
  { key: 'dtanasc', label: 'Data de Nascimento (dtanasc)' },
  { key: 'endereco', label: 'Endereço (endereco)' },
  { key: 'numero', label: 'Número (numero)' },
  { key: 'bairro', label: 'Bairro (bairro)' },
  { key: 'compl', label: 'Complemento (compl)' },
  { key: 'cidade', label: 'Cidade (cidade)' },
  { key: 'estado', label: 'Estado (estado)' },
  { key: 'cep', label: 'CEP (cep)' },
  { key: 'telefone', label: 'Telefone (telefone)' },
  { key: 'email', label: 'E-mail (email)' },
  { key: 'formadesconto', label: 'Forma de Desconto (formadesconto)' },
  { key: 'banco', label: 'Banco (banco)' },
  { key: 'agencia', label: 'Agência (agencia)' },
  { key: 'dgagen', label: 'Dígito Agência (dgagen)' },
  { key: 'conta', label: 'Conta (conta)' },
  { key: 'dgconta', label: 'Dígito Conta (dgconta)' },
  { key: 'valormensal', label: 'Valor Mensal (valormensal)' },
  { key: 'adesao', label: 'Data de Adesão (adesao)' },
  { key: 'motivo_exclusao', label: 'Motivo de Exclusão (motivo_exclusao)' },
  { key: 'data_exclusao', label: 'Data de Exclusão (data_exclusao)' },
  { key: 'data_inclusao', label: 'Data de Inclusão (data_inclusao)' },
  { key: 'usuario_inclusao', label: 'Usuário de Inclusão (usuario_inclusao)' },
  { key: 'usuario_alteracao', label: 'Usuário de Alteração (usuario_alteracao)' },
  { key: 'data_alteracao', label: 'Data de Alteração (data_alteracao)' },
  { key: 'direito_seguro', label: 'Direito a Seguro (direito_seguro)' },
  { key: 'NUAvebcSCC', label: 'Nº Averb. S.C.C (NUAvebcSCC)' },
  { key: 'NumCtrlConsigrio', label: 'Nº Ctrl Consignatário (NumCtrlConsigrio)' },
  { key: 'captacao', label: 'Captação (captacao)' },
  { key: 'vinculo', label: 'Vínculo (associado/funcionario/diretoria)' },
  { key: 'perfil', label: 'Perfil (atendente/analista/admin)' },
]

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onOpenChange,
  onSuccess,
}) => {
  const { toast } = useToast()
  const [step, setStep] = useState<1 | 2 | 3>(1) // 1: Upload, 2: Mapeamento + Preview, 3: Importando
  const [fileName, setFileName] = useState('')
  const [fileHeaders, setFileHeaders] = useState<string[]>([])
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([])
  const [mappings, setMappings] = useState<Record<string, string>>({})
  const [isImporting, setIsImporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [importSummary, setImportSummary] = useState<{
    total: number
    success: number
    errors: number
  } | null>(null)

  const resetState = () => {
    setStep(1)
    setFileName('')
    setFileHeaders([])
    setParsedRows([])
    setMappings({})
    setIsImporting(false)
    setProgress(0)
    setImportSummary(null)
  }

  const parseCsvContent = (text: string) => {
    // Detecta delimitador (; ou , ou \t)
    const firstLine = text.split('\n')[0] || ''
    const delimiter = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : ','

    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
    if (lines.length < 2) {
      throw new Error(
        'O arquivo CSV deve conter pelo menos uma linha de cabeçalho e uma linha de dados.',
      )
    }

    const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^["']|["']$/g, ''))
    setFileHeaders(headers)

    const rows: Record<string, string>[] = []
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i]
      // Tratamento simples para células
      const cols = line.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''))
      const rowObj: Record<string, string> = {}
      headers.forEach((h, idx) => {
        rowObj[h] = cols[idx] !== undefined ? cols[idx] : ''
      })
      rows.push(rowObj)
    }

    setParsedRows(rows)

    // Auto mapeamento por proximidade ou nome exato
    const autoMap: Record<string, string> = {}
    SYSTEM_FIELDS.forEach((sf) => {
      const directMatch = headers.find(
        (h) =>
          h.toLowerCase() === sf.key.toLowerCase() || h.toLowerCase() === sf.label.toLowerCase(),
      )
      if (directMatch) {
        autoMap[sf.key] = directMatch
      }
    })

    setMappings(autoMap)
    setStep(2)
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setFileName(file.name)
    const reader = new FileReader()
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string
        parseCsvContent(content)
      } catch (err: unknown) {
        toast({
          title: 'Erro ao ler arquivo',
          description: err instanceof Error ? err.message : 'Falha ao processar CSV',
          variant: 'destructive',
        })
      }
    }
    reader.readAsText(file, 'utf-8')
  }

  const handleImport = async () => {
    if (!mappings['nome']) {
      toast({
        title: 'Mapeamento obrigatório',
        description: 'Você precisa mapear ao menos a coluna do "Nome".',
        variant: 'destructive',
      })
      return
    }

    setIsImporting(true)
    setStep(3)
    setProgress(0)

    let successCount = 0
    let errorCount = 0
    const total = parsedRows.length

    for (let i = 0; i < total; i++) {
      const row = parsedRows[i]
      const memberPayload: Partial<Member> = {}

      Object.entries(mappings).forEach(([sysField, csvCol]) => {
        if (!csvCol) return
        const rawVal = row[csvCol]
        if (rawVal === undefined || rawVal === '') return

        if (sysField === 'categoria') {
          // Tenta número direto ou casa pelo nome da categoria se veio como texto
          const cleaned = rawVal.replace(/\D/g, '')
          if (cleaned) {
            memberPayload.categoria = Number(cleaned)
          } else {
            const normalized = rawVal.trim().toUpperCase()
            const matched = CATEGORIAS_OFICIAIS.find(
              (c) =>
                c.label.toUpperCase() === normalized || normalized.includes(c.label.toUpperCase()),
            )
            memberPayload.categoria = matched ? matched.numero : undefined
          }
        } else if (sysField === 'controle' || sysField === 'formadesconto') {
          memberPayload[sysField] = Number(rawVal.replace(/\D/g, '')) || undefined
        } else if (sysField === 'valormensal') {
          // Trata 10500 como 105.00 se veio da planilha em centavos, ou float padrão
          const num = parseFloat(rawVal.replace(',', '.'))
          memberPayload.valormensal = isNaN(num) ? 0 : num > 1000 ? num / 100 : num
        } else if (
          sysField === 'dtanasc' ||
          sysField === 'adesao' ||
          sysField === 'data_inclusao' ||
          sysField === 'data_alteracao' ||
          sysField === 'data_exclusao'
        ) {
          // Converte formato YYYYMMDD ou DD/MM/YYYY para ISO se necessário
          let formattedDate = rawVal
          if (/^\d{8}$/.test(rawVal)) {
            // YYYYMMDD
            const y = rawVal.substring(0, 4)
            const m = rawVal.substring(4, 6)
            const d = rawVal.substring(6, 8)
            formattedDate = `${y}-${m}-${d} 00:00:00.000Z`
          }
          memberPayload[sysField] = formattedDate
        } else if (sysField === 'usuario_sistema') {
          memberPayload.usuario_sistema =
            rawVal.toLowerCase() === 'sim' || rawVal.toLowerCase() === 'true' || rawVal === '1'
        } else {
          // text fields
          ;(memberPayload as Record<string, unknown>)[sysField] = rawVal
        }
      })

      // Default vinculo se ausente
      if (!memberPayload.vinculo) {
        memberPayload.vinculo = 'associado'
      }

      // Regra de isenção de mensalidade
      if (memberPayload.vinculo === 'funcionario' || memberPayload.vinculo === 'diretoria') {
        memberPayload.valormensal = 0
      }

      try {
        await createMember(memberPayload)
        successCount++
      } catch (err: unknown) {
        console.error('Falha ao importar linha', i + 1, err)
        errorCount++
      }

      // Atualiza progresso a cada lote/item
      setProgress(Math.round(((i + 1) / total) * 100))
    }

    setIsImporting(false)
    setImportSummary({ total, success: successCount, errors: errorCount })

    toast({
      title: 'Importação finalizada',
      description: `${successCount} associados importados com sucesso! ${errorCount > 0 ? `(${errorCount} com erro ou já existentes)` : ''}`,
    })

    onSuccess()
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!isImporting) {
          onOpenChange(val)
          if (!val) resetState()
        }
      }}
    >
      <DialogContent className="max-w-[760px] overflow-hidden rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <FileSpreadsheet className="h-6 w-6 text-[#2E9E6B]" />
            Importar Associados via CSV
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-600">
            Faça o upload do arquivo CSV para mapear as colunas e carregar os associados na base de
            dados.
          </DialogDescription>
        </DialogHeader>

        {/* Etapa 1: Upload */}
        {step === 1 && (
          <div className="py-6">
            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-10 text-center transition-all hover:border-[#2E9E6B] hover:bg-teal-50/60 cursor-pointer">
              <UploadCloud className="h-12 w-12 text-[#0F3A4D]" />
              <span className="mt-3 text-base font-semibold text-[#0F3A4D]">
                Clique aqui para selecionar ou arraste o arquivo CSV
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Suporta formato CSV delimitado por ponto e vírgula (;) ou vírgula (,)
              </span>
              <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
        )}

        {/* Etapa 2: Mapeamento de Colunas + Prévia */}
        {step === 2 && (
          <div className="space-y-4 py-2">
            <div className="flex items-center justify-between rounded-lg bg-teal-50 p-3 text-xs text-teal-900 border border-teal-200">
              <span className="font-medium">
                Arquivo: <strong>{fileName}</strong> &bull; {parsedRows.length} linhas detectadas
                &bull; {fileHeaders.length} colunas
              </span>
              <button
                type="button"
                onClick={resetState}
                className="text-xs text-teal-700 underline hover:text-teal-900"
              >
                Trocar arquivo
              </button>
            </div>

            <p className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Mapeamento de Campos do Sistema
            </p>

            <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-2 bg-slate-50/50">
              <div className="grid grid-cols-2 gap-3 px-2 py-1 text-xs font-bold text-slate-500 border-b border-slate-200">
                <span>Campo no Sistema</span>
                <span>Coluna Correspondente no CSV</span>
              </div>
              {SYSTEM_FIELDS.map((sf) => (
                <div key={sf.key} className="grid grid-cols-2 items-center gap-3 px-2 py-1 text-xs">
                  <span className="font-medium text-slate-800">
                    {sf.label} {sf.required && <span className="text-red-500">*</span>}
                  </span>
                  <Select
                    value={mappings[sf.key] || 'none'}
                    onValueChange={(val) =>
                      setMappings((prev) => ({
                        ...prev,
                        [sf.key]: val === 'none' ? '' : val,
                      }))
                    }
                  >
                    <SelectTrigger className="h-8 text-xs bg-white">
                      <SelectValue placeholder="Ignorar campo" />
                    </SelectTrigger>
                    <SelectContent className="max-h-56">
                      <SelectItem value="none">-- Ignorar campo --</SelectItem>
                      {fileHeaders.map((h) => (
                        <SelectItem key={h} value={h}>
                          {h}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            {/* Prévia da Primeira Linha */}
            {parsedRows.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="text-xs font-semibold text-slate-600 mb-2">
                  Prévia dos dados da 1ª linha após o mapeamento:
                </p>
                <div className="flex flex-wrap gap-2 text-xs">
                  {Object.entries(mappings)
                    .filter(([, csvCol]) => !!csvCol)
                    .slice(0, 6)
                    .map(([sysKey, csvCol]) => {
                      const val = parsedRows[0]?.[csvCol] || '(vazio)'
                      const isCat = sysKey === 'categoria' && val !== '(vazio)'
                      return (
                        <span
                          key={sysKey}
                          className="rounded bg-slate-100 px-2 py-1 text-slate-700 border border-slate-200"
                        >
                          <strong>{sysKey}:</strong> {val}
                          {isCat && !isNaN(Number(val)) && (
                            <span className="text-teal-700 font-semibold ml-1">
                              ({getCategoriaLabel(Number(val))})
                            </span>
                          )}
                        </span>
                      )
                    })}
                  {Object.values(mappings).filter(Boolean).length > 6 && (
                    <span className="text-slate-400 self-center">
                      +{Object.values(mappings).filter(Boolean).length - 6} outros campos
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Etapa 3: Progresso e Resultado */}
        {step === 3 && (
          <div className="py-8 text-center space-y-4">
            {isImporting ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
                <h3 className="text-base font-bold text-[#1A2B3C]">Importando associados...</h3>
                <p className="text-xs text-slate-500">
                  Criando registros na base do PocketBase. Por favor, aguarde.
                </p>
                <div className="w-full max-w-md mt-4">
                  <Progress value={progress} className="h-2 bg-slate-200" />
                  <span className="text-xs font-semibold text-[#0F3A4D] mt-1.5 inline-block">
                    {progress}% concluído
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 animate-fade-in">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-[#2E9E6B]">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h3 className="text-lg font-bold text-[#1A2B3C]">Processamento Concluído!</h3>
                {importSummary && (
                  <div className="grid grid-cols-3 gap-3 w-full max-w-sm rounded-lg bg-slate-50 p-3 text-xs">
                    <div>
                      <div className="text-slate-500">Total no arquivo</div>
                      <div className="text-base font-bold text-slate-800">
                        {importSummary.total}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Importados</div>
                      <div className="text-base font-bold text-emerald-600">
                        {importSummary.success}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Erros / Duplicados</div>
                      <div className="text-base font-bold text-amber-600">
                        {importSummary.errors}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-slate-100 pt-3">
          {step === 1 && (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          )}

          {step === 2 && (
            <div className="flex w-full justify-between items-center">
              <Button variant="outline" onClick={() => setStep(1)}>
                Voltar
              </Button>
              <Button
                onClick={handleImport}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-2"
              >
                Iniciar Importação em Lote
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          {step === 3 && !isImporting && (
            <Button
              onClick={() => {
                onOpenChange(false)
                resetState()
              }}
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
            >
              Concluir e Fechar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
