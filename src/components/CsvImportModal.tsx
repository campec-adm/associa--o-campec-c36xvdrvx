import React, { useState } from 'react'
import {
  UploadCloud,
  CheckCircle2,
  FileSpreadsheet,
  ArrowRight,
  Loader2,
  Users,
  Users2,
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
import { createDependent, normalizeCpf } from '@/services/dependents'
import { Member, Dependent } from '@/types/association'
import { CATEGORIAS_OFICIAIS, getCategoriaLabel } from '@/lib/constants/categories'
import { getSituacaoLabel, getGrauParentescoLabel } from '@/lib/constants/dependents'

export type ImportTargetType = 'members' | 'dependents'

interface CsvImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultTarget?: ImportTargetType
  onSuccess: () => void
}

// Campos disponíveis no schema da coleção `members`
const MEMBER_FIELDS: { key: keyof Member; label: string; required?: boolean }[] = [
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

// Campos disponíveis no schema da coleção `dependents`
const DEPENDENT_FIELDS: { key: keyof Dependent; label: string; required?: boolean }[] = [
  { key: 'controle', label: 'Código de Controle (controle)' },
  { key: 'cpf_titular', label: 'CPF do Associado Titular (cpf_titular)', required: true },
  { key: 'nome', label: 'Nome do Dependente (nome)', required: true },
  { key: 'cpf_dep', label: 'CPF do Dependente (cpf_dep)' },
  { key: 'grau_parentesco', label: 'Grau de Parentesco (grau_parentesco - F/P/M/O/T/E)' },
  { key: 'situacao', label: 'Situação (situacao - D/B/C)' },
  { key: 'telefone', label: 'Telefone (telefone)' },
  { key: 'email', label: 'E-mail (email)' },
]

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onOpenChange,
  defaultTarget = 'members',
  onSuccess,
}) => {
  const { toast } = useToast()
  const [targetType, setTargetType] = useState<ImportTargetType>(defaultTarget)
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

  const activeFields = targetType === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS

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
      const cols = line.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''))
      const rowObj: Record<string, string> = {}
      headers.forEach((h, idx) => {
        rowObj[h] = cols[idx] !== undefined ? cols[idx] : ''
      })
      rows.push(rowObj)
    }

    setParsedRows(rows)

    // Detecção automática inteligente do tipo de tabela baseado nos cabeçalhos se o usuário não mudou explicitamente
    let detectedTarget = targetType
    const lowerHeaders = headers.map((h) => h.toLowerCase())
    if (
      lowerHeaders.includes('cpf_titular') ||
      lowerHeaders.includes('cpf_dep') ||
      lowerHeaders.includes('grau_parentesco') ||
      lowerHeaders.includes('situacao')
    ) {
      detectedTarget = 'dependents'
      setTargetType('dependents')
    }

    const currentTargetFields = detectedTarget === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS

    // Auto mapeamento por proximidade ou nome exato
    const autoMap: Record<string, string> = {}
    currentTargetFields.forEach((sf) => {
      const keyLower = String(sf.key).toLowerCase()
      const directMatch = headers.find((h) => {
        const hLow = h.toLowerCase().trim()
        if (hLow === keyLower) return true
        if (keyLower === 'cpf_titular' && (hLow === 'cpftitular' || hLow === 'cpf titular'))
          return true
        if (keyLower === 'cpf_dep' && (hLow === 'cpfdep' || hLow === 'cpf dependente')) return true
        if (keyLower === 'grau_parentesco' && (hLow === 'parentesco' || hLow === 'grau parentesco'))
          return true
        return false
      })
      if (directMatch) {
        autoMap[sf.key as string] = directMatch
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

  // Troca de tipo (Associados <-> Dependentes) na etapa 2
  const handleSwitchTargetType = (newTarget: ImportTargetType) => {
    setTargetType(newTarget)
    const newFields = newTarget === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS
    const autoMap: Record<string, string> = {}
    newFields.forEach((sf) => {
      const keyLower = String(sf.key).toLowerCase()
      const directMatch = fileHeaders.find((h) => {
        const hLow = h.toLowerCase().trim()
        return hLow === keyLower
      })
      if (directMatch) {
        autoMap[sf.key as string] = directMatch
      }
    })
    setMappings(autoMap)
  }

  const handleImport = async () => {
    if (targetType === 'members') {
      if (!mappings['nome']) {
        toast({
          title: 'Mapeamento obrigatório',
          description: 'Você precisa mapear ao menos a coluna do "Nome".',
          variant: 'destructive',
        })
        return
      }
    } else {
      // Dependents
      if (!mappings['nome'] || !mappings['cpf_titular']) {
        toast({
          title: 'Mapeamento obrigatório',
          description: 'Você precisa mapear as colunas de "Nome" e "CPF do Titular".',
          variant: 'destructive',
        })
        return
      }
    }

    setIsImporting(true)
    setStep(3)
    setProgress(0)

    let successCount = 0
    let errorCount = 0
    const total = parsedRows.length

    for (let i = 0; i < total; i++) {
      const row = parsedRows[i]

      if (targetType === 'dependents') {
        const depPayload: Partial<Dependent> = {}

        Object.entries(mappings).forEach(([sysField, csvCol]) => {
          if (!csvCol) return
          const rawVal = row[csvCol]
          if (rawVal === undefined || rawVal === '') return

          if (sysField === 'controle') {
            depPayload.controle = Number(rawVal.replace(/\D/g, '')) || undefined
          } else if (sysField === 'cpf_titular') {
            depPayload.cpf_titular = normalizeCpf(rawVal) || rawVal.trim()
          } else if (sysField === 'cpf_dep') {
            depPayload.cpf_dep = normalizeCpf(rawVal) || ''
          } else if (sysField === 'nome') {
            depPayload.nome = rawVal.trim().toUpperCase()
          } else if (sysField === 'situacao') {
            // Situação: D=Dependente, B=Beneficiário, C=Dependente e Beneficiário
            const s = rawVal.trim().toUpperCase()
            if (['D', 'B', 'C'].includes(s)) {
              depPayload.situacao = s as Dependent['situacao']
            } else {
              // fallback se veio o texto
              if (s.includes('BENEF') && s.includes('DEP')) depPayload.situacao = 'C'
              else if (s.includes('BENEF')) depPayload.situacao = 'B'
              else depPayload.situacao = 'D'
            }
          } else if (sysField === 'grau_parentesco') {
            // Grau: F=Filho, P=Pai, M=Mãe, O=Outros, T=Titular, E=Esposo(a)
            const g = rawVal.trim().toUpperCase()
            if (['F', 'P', 'M', 'O', 'T', 'E'].includes(g)) {
              depPayload.grau_parentesco = g as Dependent['grau_parentesco']
            } else {
              depPayload.grau_parentesco = 'O'
            }
          } else if (sysField === 'email') {
            depPayload.email = rawVal.trim()
          } else if (sysField === 'telefone') {
            depPayload.telefone = rawVal.trim()
          }
        })

        // Se não tiver nome ou titular, pula linha
        if (!depPayload.nome || !depPayload.cpf_titular) {
          errorCount++
          continue
        }

        if (!depPayload.situacao) depPayload.situacao = 'D'
        if (!depPayload.grau_parentesco) depPayload.grau_parentesco = 'O'

        try {
          await createDependent(depPayload)
          successCount++
        } catch (err: unknown) {
          console.error('Falha ao importar dependente linha', i + 1, err)
          errorCount++
        }
      } else {
        // Members
        const memberPayload: Partial<Member> = {}

        Object.entries(mappings).forEach(([sysField, csvCol]) => {
          if (!csvCol) return
          const rawVal = row[csvCol]
          if (rawVal === undefined || rawVal === '') return

          if (sysField === 'categoria') {
            const cleaned = rawVal.replace(/\D/g, '')
            if (cleaned) {
              memberPayload.categoria = Number(cleaned)
            } else {
              const normalized = rawVal.trim().toUpperCase()
              const matched = CATEGORIAS_OFICIAIS.find(
                (c) =>
                  c.label.toUpperCase() === normalized ||
                  normalized.includes(c.label.toUpperCase()),
              )
              memberPayload.categoria = matched ? matched.numero : undefined
            }
          } else if (sysField === 'controle' || sysField === 'formadesconto') {
            memberPayload[sysField] = Number(rawVal.replace(/\D/g, '')) || undefined
          } else if (sysField === 'valormensal') {
            const num = parseFloat(rawVal.replace(',', '.'))
            memberPayload.valormensal = isNaN(num) ? 0 : num > 1000 ? num / 100 : num
          } else if (
            sysField === 'dtanasc' ||
            sysField === 'adesao' ||
            sysField === 'data_inclusao' ||
            sysField === 'data_alteracao' ||
            sysField === 'data_exclusao'
          ) {
            let formattedDate = rawVal
            if (/^\d{8}$/.test(rawVal)) {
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
            ;(memberPayload as Record<string, unknown>)[sysField] = rawVal
          }
        })

        if (!memberPayload.vinculo) {
          memberPayload.vinculo = 'associado'
        }

        if (memberPayload.vinculo === 'funcionario' || memberPayload.vinculo === 'diretoria') {
          memberPayload.valormensal = 0
        }

        try {
          await createMember(memberPayload)
          successCount++
        } catch (err: unknown) {
          console.error('Falha ao importar membro linha', i + 1, err)
          errorCount++
        }
      }

      setProgress(Math.round(((i + 1) / total) * 100))
    }

    setIsImporting(false)
    setImportSummary({ total, success: successCount, errors: errorCount })

    const entidadeLabel = targetType === 'dependents' ? 'dependentes/beneficiários' : 'associados'
    toast({
      title: 'Importação finalizada',
      description: `${successCount} ${entidadeLabel} importados com sucesso! ${errorCount > 0 ? `(${errorCount} com erro ou já existentes)` : ''}`,
    })

    onSuccess()
  }

  const isDependents = targetType === 'dependents'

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
            Importar Dados via CSV
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-600">
            Carregue planilhas de Associados ou Dependentes/Beneficiários com mapeamento visual de
            colunas.
          </DialogDescription>
        </DialogHeader>

        {/* Etapa 1: Upload e seleção do tipo */}
        {step === 1 && (
          <div className="space-y-4 py-4">
            <div className="flex items-center justify-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Importar para:</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setTargetType('members')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                    targetType === 'members'
                      ? 'bg-white text-[#0F3A4D] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="h-3.5 w-3.5" /> Associados
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('dependents')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                    targetType === 'dependents'
                      ? 'bg-white text-[#0F3A4D] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users2 className="h-3.5 w-3.5" /> Dependentes / Beneficiários
                </button>
              </div>
            </div>

            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-teal-200 bg-teal-50/30 p-10 text-center transition-all hover:border-[#2E9E6B] hover:bg-teal-50/60 cursor-pointer">
              <UploadCloud className="h-12 w-12 text-[#0F3A4D]" />
              <span className="mt-3 text-base font-semibold text-[#0F3A4D]">
                Clique aqui para selecionar ou arraste o arquivo CSV
              </span>
              <span className="mt-1 text-xs text-slate-500">
                {isDependents
                  ? 'Planilha de dependentes (controle, cpf_titular, cpf_dep, nome, grau_parentesco, situacao...)'
                  : 'Planilha de associados cadastrais'}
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

            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                Mapeamento de Campos do Sistema
              </p>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Destino:</span>
                <Select
                  value={targetType}
                  onValueChange={(val) => handleSwitchTargetType(val as ImportTargetType)}
                >
                  <SelectTrigger className="h-7 text-xs w-48 bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="members">Associados (members)</SelectItem>
                    <SelectItem value="dependents">Dependentes (dependents)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 p-2 space-y-2 bg-slate-50/50">
              <div className="grid grid-cols-2 gap-3 px-2 py-1 text-xs font-bold text-slate-500 border-b border-slate-200">
                <span>Campo no Sistema ({isDependents ? 'Dependentes' : 'Associados'})</span>
                <span>Coluna Correspondente no CSV</span>
              </div>
              {activeFields.map((sf) => (
                <div
                  key={String(sf.key)}
                  className="grid grid-cols-2 items-center gap-3 px-2 py-1 text-xs"
                >
                  <span className="font-medium text-slate-800">
                    {sf.label} {sf.required && <span className="text-red-500">*</span>}
                  </span>
                  <Select
                    value={mappings[sf.key as string] || 'none'}
                    onValueChange={(val) =>
                      setMappings((prev) => ({
                        ...prev,
                        [sf.key as string]: val === 'none' ? '' : val,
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
                      const isSit = isDependents && sysKey === 'situacao' && val !== '(vazio)'
                      const isParentesco =
                        isDependents && sysKey === 'grau_parentesco' && val !== '(vazio)'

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
                          {isSit && (
                            <span className="text-teal-700 font-semibold ml-1">
                              ({getSituacaoLabel(val)})
                            </span>
                          )}
                          {isParentesco && (
                            <span className="text-teal-700 font-semibold ml-1">
                              ({getGrauParentescoLabel(val)})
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
                <h3 className="text-base font-bold text-[#1A2B3C]">
                  Importando {isDependents ? 'dependentes/beneficiários' : 'associados'}...
                </h3>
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
