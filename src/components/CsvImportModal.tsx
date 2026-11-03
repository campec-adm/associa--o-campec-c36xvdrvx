import React, { useState, useMemo, useRef } from 'react'
import {
  UploadCloud,
  CheckCircle2,
  FileSpreadsheet,
  ArrowRight,
  Loader2,
  Users,
  Users2,
  AlertTriangle,
  RefreshCw,
  Filter,
  Download,
  RotateCcw,
  StopCircle,
  AlertCircle,
  Clock,
  Gauge,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import { createMember, updateMember } from '@/services/members'
import { createDependent, updateDependent } from '@/services/dependents'
import { createExcluido, findExcluidoByCpf } from '@/services/excluidos'
import { Member, Dependent, Excluido } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { normalizeCpf, isValidCpf, formatCpf, normalizeControle } from '@/lib/cpf'
import {
  DuplicateStatus,
  RowPrecheckMember,
  RowPrecheckDependent,
  precheckMembersCsv,
  precheckDependentsCsv,
  precheckExclusionReasonsCsv,
  precheckExclusionsImportCsv,
  RowPrecheckExclusionReason,
  RowPrecheckExcludedMember,
} from '@/services/importCheck'
import { lookupExistingExclusionReasons } from '@/services/importCheck'
import { createExclusionReason, updateExclusionReason } from '@/services/exclusionReasons'
import pb from '@/lib/pocketbase/client'
import {
  processInBatches,
  downloadFailuresCsv,
  ImportItemFailure,
  BatchProcessingProgress,
} from '@/services/batchImport'

export type ImportTargetType = 'members' | 'dependents' | 'exclusion_reasons' | 'member_exclusions'
export type DuplicateStrategy = 'ignore' | 'update'

interface CsvImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultTarget?: ImportTargetType
  onSuccess: () => void
}

interface ImportItemWorkData {
  rowIndex: number
  rawRow: Record<string, string>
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
  { key: 'vinculo', label: 'Vínculo (associado/funcionario/diretoria/isencao_adm)' },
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

// Campos da coleção `exclusion_reasons` (tabela de motivos)
const EXCLUSION_REASON_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'codigo', label: 'Código do Motivo (codigo)', required: true },
  { key: 'descricao', label: 'Descrição do Motivo (descricao)', required: true },
  { key: 'controle', label: 'Controle Numérico (controle)' },
]

// Campos para importação direta na coleção excluidos
const MEMBER_EXCLUSION_FIELDS: { key: string; label: string; required?: boolean }[] = [
  { key: 'cpf', label: 'CPF do Associado (cpf)' },
  { key: 'nome', label: 'Nome Completo (nome)' },
  { key: 'controle', label: 'Código de Controle (controle)' },
  {
    key: 'motivo_exclusao',
    label: 'Código ou Descrição do Motivo (motivo)',
    required: true,
  },
  { key: 'data_exclusao', label: 'Data da Exclusão (data_exclusao)', required: true },
  { key: 'categoria', label: 'Categoria (categoria)' },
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
  { key: 'valormensal', label: 'Valor Mensal (valormensal)' },
]
export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  onOpenChange,
  defaultTarget = 'members',
  onSuccess,
}) => {
  const { toast } = useToast()
  const { user } = useAuth()
  const [targetType, setTargetType] = useState<ImportTargetType>(defaultTarget)
  const [step, setStep] = useState<1 | 2 | 3>(1) // 1: Upload, 2: Mapeamento & Prévia/Checagem, 3: Importando & Conclusão
  const [fileName, setFileName] = useState('')
  const [fileHeaders, setFileHeaders] = useState<string[]>([])
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([])
  const [mappings, setMappings] = useState<Record<string, string>>({})

  // Pré-checagem de duplicidade
  const [isPrechecking, setIsPrechecking] = useState(false)
  const [membersCheck, setMembersCheck] = useState<RowPrecheckMember[]>([])
  const [dependentsCheck, setDependentsCheck] = useState<RowPrecheckDependent[]>([])
  const [exclusionReasonsCheck, setExclusionReasonsCheck] = useState<RowPrecheckExclusionReason[]>(
    [],
  )
  const [memberExclusionsCheck, setMemberExclusionsCheck] = useState<RowPrecheckExcludedMember[]>(
    [],
  )

  // Homônimos liberados manualmente pelo usuário (índice da linha)
  const [allowedHomonyms, setAllowedHomonyms] = useState<Set<number>>(new Set())

  // Estratégia de duplicidade: 'ignore' (padrão) ou 'update'
  const [strategy, setStrategy] = useState<DuplicateStrategy>('ignore')

  // Filtro de exibição na tabela de prévia ('all' | 'new' | 'file_duplicate' | 'db_duplicate')
  const [previewFilter, setPreviewFilter] = useState<string>('all')

  // Execução da importação
  const [isImporting, setIsImporting] = useState(false)
  const [isReprocessing, setIsReprocessing] = useState(false)
  const [wasCancelled, setWasCancelled] = useState(false)
  const [progressData, setProgressData] = useState<BatchProcessingProgress>({
    processed: 0,
    total: 0,
    inserted: 0,
    updated: 0,
    ignored: 0,
    failed: 0,
    currentBatch: 0,
    totalBatches: 0,
    speedLinesPerSec: 0,
    percent: 0,
  })

  const [importSummary, setImportSummary] = useState<{
    total: number
    inserted: number
    updated: number
    ignored: number
    errors: number
  } | null>(null)

  // Relatório de falhas detalhado
  const [failures, setFailures] = useState<ImportItemFailure[]>([])

  // AbortController para cancelamento
  const abortControllerRef = useRef<AbortController | null>(null)

  const activeFields =
    targetType === 'dependents'
      ? DEPENDENT_FIELDS
      : targetType === 'exclusion_reasons'
        ? EXCLUSION_REASON_FIELDS
        : targetType === 'member_exclusions'
          ? MEMBER_EXCLUSION_FIELDS
          : MEMBER_FIELDS

  const resetState = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setStep(1)
    setFileName('')
    setFileHeaders([])
    setParsedRows([])
    setMappings({})
    setMembersCheck([])
    setDependentsCheck([])
    setExclusionReasonsCheck([])
    setMemberExclusionsCheck([])
    setAllowedHomonyms(new Set())
    setIsPrechecking(false)
    setIsImporting(false)
    setIsReprocessing(false)
    setWasCancelled(false)
    setProgressData({
      processed: 0,
      total: 0,
      inserted: 0,
      updated: 0,
      ignored: 0,
      failed: 0,
      currentBatch: 0,
      totalBatches: 0,
      speedLinesPerSec: 0,
      percent: 0,
    })
    setImportSummary(null)
    setFailures([])
    setStrategy('ignore')
    setPreviewFilter('all')
  }

  // Executa pré-checagem com os mapeamentos atuais
  const runPrecheck = async (
    target: ImportTargetType,
    rows: Record<string, string>[],
    maps: Record<string, string>,
  ) => {
    if (rows.length === 0) return
    setIsPrechecking(true)
    try {
      if (target === 'members') {
        const res = await precheckMembersCsv(rows, maps)
        setMembersCheck(res)
      } else if (target === 'dependents') {
        const res = await precheckDependentsCsv(rows, maps)
        setDependentsCheck(res)
      } else if (target === 'exclusion_reasons') {
        const res = await precheckExclusionReasonsCsv(rows, maps)
        setExclusionReasonsCheck(res)
      } else if (target === 'member_exclusions') {
        const res = await precheckExclusionsImportCsv(rows, maps)
        setMemberExclusionsCheck(res)
      }
    } catch (err) {
      console.error('Erro na pré-checagem de duplicidade:', err)
      toast({
        title: 'Erro na pré-checagem',
        description: 'Não foi possível verificar duplicidades no banco de dados.',
        variant: 'destructive',
      })
    } finally {
      setIsPrechecking(false)
    }
  }

  const parseCsvContent = async (text: string) => {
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

    // Detecção automática do tipo de dados (Associados, Dependentes, Motivos de Exclusão, Base de Excluídos)
    let detectedTarget = targetType
    const lowerHeaders = headers.map((h) => h.toLowerCase())
    if (
      lowerHeaders.includes('codigo') &&
      lowerHeaders.includes('descricao') &&
      !lowerHeaders.includes('cpf')
    ) {
      detectedTarget = 'exclusion_reasons'
      setTargetType('exclusion_reasons')
    } else if (
      (lowerHeaders.includes('motivo_exclusao') ||
        lowerHeaders.includes('motivo') ||
        lowerHeaders.includes('motivo exclusao')) &&
      (lowerHeaders.includes('data_exclusao') ||
        lowerHeaders.includes('data exclusao') ||
        lowerHeaders.includes('dtexclusao'))
    ) {
      detectedTarget = 'member_exclusions'
      setTargetType('member_exclusions')
    } else if (
      lowerHeaders.includes('cpf_titular') ||
      lowerHeaders.includes('cpf_dep') ||
      lowerHeaders.includes('grau_parentesco') ||
      lowerHeaders.includes('cpftitular')
    ) {
      detectedTarget = 'dependents'
      setTargetType('dependents')
    }

    const currentTargetFields =
      detectedTarget === 'dependents'
        ? DEPENDENT_FIELDS
        : detectedTarget === 'exclusion_reasons'
          ? EXCLUSION_REASON_FIELDS
          : detectedTarget === 'member_exclusions'
            ? MEMBER_EXCLUSION_FIELDS
            : MEMBER_FIELDS

    // Mapeamento automático inteligente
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
        if (keyLower === 'cpf' && (hLow === 'documento' || hLow === 'cpf/cnpj')) return true
        if (keyLower === 'nome' && (hLow === 'nome completo' || hLow === 'associado')) return true
        return false
      })
      if (directMatch) {
        autoMap[sf.key as string] = directMatch
      }
    })

    setMappings(autoMap)
    setStep(2)

    // Roda pré-checagem inicial
    await runPrecheck(detectedTarget, rows, autoMap)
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

  const handleSwitchTargetType = async (newTarget: ImportTargetType) => {
    setTargetType(newTarget)
    const newFields =
      newTarget === 'dependents'
        ? DEPENDENT_FIELDS
        : newTarget === 'exclusion_reasons'
          ? EXCLUSION_REASON_FIELDS
          : newTarget === 'member_exclusions'
            ? MEMBER_EXCLUSION_FIELDS
            : MEMBER_FIELDS
    const autoMap: Record<string, string> = {}
    newFields.forEach((sf) => {
      const keyLower = String(sf.key).toLowerCase()
      const directMatch = fileHeaders.find((h) => {
        const hLow = h.toLowerCase().trim()
        if (hLow === keyLower) return true
        if (keyLower === 'cpf_titular' && (hLow === 'cpftitular' || hLow === 'cpf titular'))
          return true
        if (keyLower === 'cpf_dep' && (hLow === 'cpfdep' || hLow === 'cpf dependente')) return true
        return false
      })
      if (directMatch) {
        autoMap[sf.key as string] = directMatch
      }
    })
    setMappings(autoMap)
    await runPrecheck(newTarget, parsedRows, autoMap)
  }

  const handleMappingChange = async (field: string, csvCol: string) => {
    const newMappings = {
      ...mappings,
      [field]: csvCol === 'none' ? '' : csvCol,
    }
    setMappings(newMappings)
    // Se mudou campo chave (cpf, controle, cpf_titular, nome), refaz pré-checagem
    if (['cpf', 'controle', 'cpf_titular', 'cpf_dep', 'nome'].includes(field)) {
      await runPrecheck(targetType, parsedRows, newMappings)
    }
  }

  // Contadores para o resumo visual
  const stats = useMemo(() => {
    if (targetType === 'members') {
      let news = 0
      let fileDups = 0
      let dbDups = 0
      membersCheck.forEach((m) => {
        if (m.status === 'new') news++
        else if (m.status === 'file_duplicate') fileDups++
        else if (m.status === 'db_duplicate') dbDups++
      })
      return { news, fileDups, dbDups, total: membersCheck.length }
    } else if (targetType === 'dependents') {
      let news = 0
      let fileDups = 0
      let dbDups = 0
      dependentsCheck.forEach((d) => {
        const isHomonymForced = allowedHomonyms.has(d.rowIndex)
        if (isHomonymForced || d.status === 'new') news++
        else if (d.status === 'file_duplicate') fileDups++
        else if (d.status === 'db_duplicate') dbDups++
      })
      return { news, fileDups, dbDups, total: dependentsCheck.length }
    } else if (targetType === 'exclusion_reasons') {
      let news = 0
      let fileDups = 0
      let dbDups = 0
      exclusionReasonsCheck.forEach((r) => {
        if (r.status === 'new') news++
        else if (r.status === 'file_duplicate') fileDups++
        else if (r.status === 'db_duplicate') dbDups++
      })
      return { news, fileDups, dbDups, total: exclusionReasonsCheck.length }
    } else {
      let news = 0
      let fileDups = 0
      let dbDups = 0
      memberExclusionsCheck.forEach((e) => {
        if (e.status === 'new') news++
        else if (e.status === 'file_duplicate') fileDups++
        else if (e.status === 'db_duplicate') dbDups++
      })
      return { news, fileDups, dbDups, total: memberExclusionsCheck.length }
    }
  }, [
    targetType,
    membersCheck,
    dependentsCheck,
    exclusionReasonsCheck,
    memberExclusionsCheck,
    allowedHomonyms,
  ])

  // Linhas filtradas para a tabela de prévia
  const displayedRows = useMemo(() => {
    if (targetType === 'members') {
      return membersCheck.filter((item) => {
        if (previewFilter === 'all') return true
        return item.status === previewFilter
      })
    } else if (targetType === 'dependents') {
      return dependentsCheck.filter((item) => {
        const effectiveStatus = allowedHomonyms.has(item.rowIndex) ? 'new' : item.status
        if (previewFilter === 'all') return true
        return effectiveStatus === previewFilter
      })
    } else if (targetType === 'exclusion_reasons') {
      return exclusionReasonsCheck.filter((item) => {
        if (previewFilter === 'all') return true
        return item.status === previewFilter
      })
    } else {
      return memberExclusionsCheck.filter((item) => {
        if (previewFilter === 'all') return true
        return item.status === previewFilter
      })
    }
  }, [
    targetType,
    membersCheck,
    dependentsCheck,
    exclusionReasonsCheck,
    memberExclusionsCheck,
    previewFilter,
    allowedHomonyms,
  ])

  // Alterna permissão de homônimo para dependente
  const toggleHomonym = (rowIndex: number) => {
    setAllowedHomonyms((prev) => {
      const next = new Set(prev)
      if (next.has(rowIndex)) next.delete(rowIndex)
      else next.add(rowIndex)
      return next
    })
  }

  // Cancela a importação em andamento
  const handleCancelImport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      setWasCancelled(true)
      toast({
        title: 'Cancelando importação...',
        description: 'Aguardando o encerramento do lote em execução.',
      })
    }
  }

  /**
   * Constrói e processa um único item de associado
   */
  const processSingleMemberItem = async (
    item: ImportItemWorkData,
  ): Promise<'inserted' | 'updated' | 'ignored'> => {
    const { rowIndex, rawRow } = item
    const check = membersCheck.find((c) => c.rowIndex === rowIndex)
    const currentStatus = check?.status || 'new'

    // 1. Linhas duplicadas no arquivo CSV são sempre ignoradas
    if (currentStatus === 'file_duplicate') {
      return 'ignored'
    }

    // Validação de CPF do Associado: rejeita linha se CPF estiver vazio ou inválido
    const rawCpfVal = mappings['cpf'] ? rawRow[mappings['cpf']] : ''
    const cleanCpfVal = normalizeCpf(rawCpfVal)
    if (!cleanCpfVal || !isValidCpf(cleanCpfVal)) {
      throw new Error('CPF inválido')
    }

    // 2. Já cadastrada: ignorar ou atualizar
    if (currentStatus === 'db_duplicate') {
      if (strategy === 'ignore') {
        return 'ignored'
      }

      if (strategy === 'update' && check?.conflictingDbMember?.id) {
        const memberUpdatePayload: Partial<Member> = {}
        Object.entries(mappings).forEach(([sysField, csvCol]) => {
          if (!csvCol) return
          const rawVal = rawRow[csvCol]
          if (rawVal === undefined || rawVal === '') return

          if (sysField === 'categoria') {
            const cleaned = rawVal.replace(/\D/g, '')
            if (cleaned) {
              memberUpdatePayload.categoria = Number(cleaned)
            } else {
              const normalized = rawVal.trim().toUpperCase()
              const matched = CATEGORIAS_OFICIAIS.find(
                (c) =>
                  c.label.toUpperCase() === normalized ||
                  normalized.includes(c.label.toUpperCase()),
              )
              if (matched) memberUpdatePayload.categoria = matched.numero
            }
          } else if (sysField === 'controle') {
            memberUpdatePayload.controle = normalizeControle(rawVal)
          } else if (sysField === 'formadesconto') {
            memberUpdatePayload.formadesconto = Number(rawVal.replace(/\D/g, '')) || undefined
          } else if (sysField === 'cpf') {
            memberUpdatePayload.cpf = normalizeCpf(rawVal)
          } else if (sysField === 'valormensal') {
            const num = parseFloat(rawVal.replace(',', '.'))
            if (!isNaN(num)) memberUpdatePayload.valormensal = num > 1000 ? num / 100 : num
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
            ;(memberUpdatePayload as Record<string, unknown>)[sysField] = formattedDate
          } else {
            ;(memberUpdatePayload as Record<string, unknown>)[sysField] = rawVal
          }
        })

        await updateMember(check.conflictingDbMember.id, memberUpdatePayload)
        return 'updated'
      }
    }

    // 3. Linha Nova: cria associado
    const memberPayload: Partial<Member> = {}
    Object.entries(mappings).forEach(([sysField, csvCol]) => {
      if (!csvCol) return
      const rawVal = rawRow[csvCol]
      if (rawVal === undefined || rawVal === '') return

      if (sysField === 'categoria') {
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
      } else if (sysField === 'controle') {
        memberPayload.controle = normalizeControle(rawVal)
      } else if (sysField === 'formadesconto') {
        memberPayload.formadesconto = Number(rawVal.replace(/\D/g, '')) || undefined
      } else if (sysField === 'cpf') {
        memberPayload.cpf = normalizeCpf(rawVal)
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
        ;(memberPayload as Record<string, unknown>)[sysField] = formattedDate
      } else if (sysField === 'usuario_sistema') {
        memberPayload.usuario_sistema =
          rawVal.toLowerCase() === 'sim' || rawVal.toLowerCase() === 'true' || rawVal === '1'
      } else {
        ;(memberPayload as Record<string, unknown>)[sysField] = rawVal
      }
    })

    if (!memberPayload.nome) {
      throw new Error('Nome do associado é obrigatório')
    }

    if (!memberPayload.vinculo) {
      memberPayload.vinculo = 'associado'
    }
    if (
      memberPayload.vinculo === 'funcionario' ||
      memberPayload.vinculo === 'diretoria' ||
      memberPayload.vinculo === 'isencao_adm'
    ) {
      memberPayload.valormensal = 0
    }

    await createMember(memberPayload)
    return 'inserted'
  }

  /**
   * Constrói e processa um único item de dependente
   */
  const processSingleDependentItem = async (
    item: ImportItemWorkData,
  ): Promise<'inserted' | 'updated' | 'ignored'> => {
    const { rowIndex, rawRow } = item
    const check = dependentsCheck.find((c) => c.rowIndex === rowIndex)
    const isHomonymAllowed = allowedHomonyms.has(rowIndex)
    const currentStatus = isHomonymAllowed ? 'new' : check?.status || 'new'

    // 1. Linhas marcadas como duplicadas no próprio arquivo CSV são sempre ignoradas
    if (currentStatus === 'file_duplicate') {
      return 'ignored'
    }

    // Validação do CPF do Titular e CPF do Dependente (se preenchido)
    const rawTitularCpf = mappings['cpf_titular'] ? rawRow[mappings['cpf_titular']] : ''
    const cleanTitularCpf = normalizeCpf(rawTitularCpf)
    if (!cleanTitularCpf || !isValidCpf(cleanTitularCpf)) {
      throw new Error('CPF inválido (CPF do titular)')
    }

    const rawDepCpf = mappings['cpf_dep'] ? rawRow[mappings['cpf_dep']] : ''
    const cleanDepCpf = normalizeCpf(rawDepCpf)
    if (cleanDepCpf && !isValidCpf(cleanDepCpf)) {
      throw new Error('CPF inválido (CPF do dependente)')
    }

    // 2. Linhas já cadastradas no banco
    if (currentStatus === 'db_duplicate') {
      if (strategy === 'ignore') {
        return 'ignored'
      }

      if (strategy === 'update' && check?.conflictingDbDependent?.id) {
        const depPayload: Partial<Dependent> = {}
        Object.entries(mappings).forEach(([sysField, csvCol]) => {
          if (!csvCol) return
          const rawVal = rawRow[csvCol]
          if (rawVal === undefined || rawVal === '') return

          if (sysField === 'controle') {
            depPayload.controle = normalizeControle(rawVal)
          } else if (sysField === 'cpf_titular') {
            depPayload.cpf_titular = normalizeCpf(rawVal) || rawVal.trim()
          } else if (sysField === 'cpf_dep') {
            depPayload.cpf_dep = normalizeCpf(rawVal) || ''
          } else if (sysField === 'nome') {
            depPayload.nome = rawVal.trim().toUpperCase()
          } else if (sysField === 'situacao') {
            const s = rawVal.trim().toUpperCase()
            if (['D', 'B', 'C'].includes(s)) depPayload.situacao = s as Dependent['situacao']
          } else if (sysField === 'grau_parentesco') {
            const g = rawVal.trim().toUpperCase()
            if (['F', 'P', 'M', 'O', 'T', 'E'].includes(g)) {
              depPayload.grau_parentesco = g as Dependent['grau_parentesco']
            }
          } else if (sysField === 'email') {
            depPayload.email = rawVal.trim()
          } else if (sysField === 'telefone') {
            depPayload.telefone = rawVal.trim()
          }
        })

        await updateDependent(check.conflictingDbDependent.id, depPayload)
        return 'updated'
      }
    }

    // 3. Linha Nova: cria registro no banco
    const depPayload: Partial<Dependent> = {}
    Object.entries(mappings).forEach(([sysField, csvCol]) => {
      if (!csvCol) return
      const rawVal = rawRow[csvCol]
      if (rawVal === undefined || rawVal === '') return

      if (sysField === 'controle') {
        depPayload.controle = normalizeControle(rawVal)
      } else if (sysField === 'cpf_titular') {
        depPayload.cpf_titular = normalizeCpf(rawVal) || rawVal.trim()
      } else if (sysField === 'cpf_dep') {
        depPayload.cpf_dep = normalizeCpf(rawVal) || ''
      } else if (sysField === 'nome') {
        depPayload.nome = rawVal.trim().toUpperCase()
      } else if (sysField === 'situacao') {
        const s = rawVal.trim().toUpperCase()
        if (['D', 'B', 'C'].includes(s)) depPayload.situacao = s as Dependent['situacao']
        else if (s.includes('BENEF') && s.includes('DEP')) depPayload.situacao = 'C'
        else if (s.includes('BENEF')) depPayload.situacao = 'B'
        else depPayload.situacao = 'D'
      } else if (sysField === 'grau_parentesco') {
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

    if (!depPayload.nome || !depPayload.cpf_titular) {
      throw new Error('Nome do dependente e CPF do titular são obrigatórios')
    }

    if (!depPayload.situacao) depPayload.situacao = 'D'
    if (!depPayload.grau_parentesco) depPayload.grau_parentesco = 'O'

    await createDependent(depPayload)
    return 'inserted'
  }

  /**
   * Constrói e processa um único item de motivo de exclusão
   */
  const processSingleExclusionReasonItem = async (
    item: ImportItemWorkData,
  ): Promise<'inserted' | 'updated' | 'ignored'> => {
    const { rowIndex, rawRow } = item
    const check = exclusionReasonsCheck.find((c) => c.rowIndex === rowIndex)
    const currentStatus = check?.status || 'new'

    if (currentStatus === 'file_duplicate') {
      return 'ignored'
    }

    const rawCodigo = mappings['codigo'] ? rawRow[mappings['codigo']] : ''
    const rawDesc = mappings['descricao'] ? rawRow[mappings['descricao']] : ''
    const rawControle = mappings['controle'] ? rawRow[mappings['controle']] : ''

    const cleanCodigo = (rawCodigo || '').trim().toUpperCase()
    const cleanDesc = (rawDesc || '').trim().toUpperCase()
    const cleanControle = normalizeControle(rawControle)

    if (!cleanCodigo) {
      throw new Error('Código do motivo é obrigatório')
    }
    if (!cleanDesc) {
      throw new Error('Descrição do motivo é obrigatória')
    }

    if (currentStatus === 'db_duplicate') {
      if (strategy === 'ignore') {
        return 'ignored'
      }
      if (strategy === 'update') {
        const existingReasons = await lookupExistingExclusionReasons()
        const existing = existingReasons.get(cleanCodigo)
        if (existing?.id) {
          await updateExclusionReason(existing.id, {
            codigo: cleanCodigo,
            descricao: cleanDesc,
            controle: cleanControle,
          })
          return 'updated'
        }
      }
    }

    await createExclusionReason({
      codigo: cleanCodigo,
      descricao: cleanDesc,
      controle: cleanControle,
    })
    return 'inserted'
  }

  /**
   * Constrói e processa um único item da base de associados excluídos (gravação direta na coleção `excluidos`)
   */
  const processSingleMemberExclusionItem = async (
    item: ImportItemWorkData,
  ): Promise<'inserted' | 'updated' | 'ignored'> => {
    const { rowIndex, rawRow } = item
    const check = memberExclusionsCheck.find((c) => c.rowIndex === rowIndex)

    if (check?.status === 'file_duplicate') {
      return 'ignored'
    }

    // Se o motivo não existir em exclusion_reasons, lança erro para compor relatório de falhas
    if (check?.motivoInvalido) {
      const rawM = mappings['motivo_exclusao'] ? rawRow[mappings['motivo_exclusao']] : ''
      throw new Error(`Motivo de exclusão inexistente na tabela de motivos: "${rawM || 'vazio'}"`)
    }

    const rawCpf = mappings['cpf'] ? rawRow[mappings['cpf']] : ''
    const rawNome = mappings['nome'] ? rawRow[mappings['nome']] : ''
    const rawCtrl = mappings['controle'] ? rawRow[mappings['controle']] : ''
    const rawMotivo = mappings['motivo_exclusao'] ? rawRow[mappings['motivo_exclusao']] : ''
    const rawData = mappings['data_exclusao'] ? rawRow[mappings['data_exclusao']] : ''

    const cleanCpf = normalizeCpf(rawCpf)
    const cleanCtrl = normalizeControle(rawCtrl)
    const reasonText = check?.matchedReasonText || rawMotivo.trim()

    if (!reasonText) {
      throw new Error('Motivo de exclusão é obrigatório')
    }

    // Formatar data (aceita dd/mm/aaaa, aaaammdd ou aaaa-mm-dd)
    let formattedDate = rawData.trim()
    if (/^\d{8}$/.test(formattedDate)) {
      const y = formattedDate.substring(0, 4)
      const m = formattedDate.substring(4, 6)
      const d = formattedDate.substring(6, 8)
      formattedDate = `${y}-${m}-${d} 00:00:00.000Z`
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(formattedDate)) {
      const parts = formattedDate.split('/')
      formattedDate = `${parts[2]}-${parts[1]}-${parts[0]} 00:00:00.000Z`
    } else if (formattedDate && !formattedDate.includes('T') && !formattedDate.includes(' ')) {
      formattedDate = `${formattedDate} 00:00:00.000Z`
    }

    if (!formattedDate) {
      throw new Error('Data de exclusão é obrigatória')
    }

    // Nome do operador logado
    const currentUserName = user?.nome_completo || user?.name || user?.email || 'Importador CSV'

    // Se houver member existente correspondente para enriquecer dados
    const matchedMember = check?.matchedMember

    const finalNome = (
      rawNome ||
      matchedMember?.nome ||
      (cleanCpf ? `EXCLUÍDO CPF ${cleanCpf}` : 'NOME NÃO INFORMADO')
    )
      .trim()
      .toUpperCase()

    // Monta o payload completo para a coleção `excluidos`
    const excluidoPayload: Partial<Excluido> = {
      cpf: cleanCpf || matchedMember?.cpf || '',
      nome: finalNome,
      controle: cleanCtrl || matchedMember?.controle,
      categoria: mappings['categoria']
        ? Number(rawRow[mappings['categoria']]) || 1
        : matchedMember?.categoria || 1,
      motivo: reasonText,
      data_exclusao: formattedDate,
      operador: currentUserName,
      endereco: mappings['endereco'] ? rawRow[mappings['endereco']] : matchedMember?.endereco,
      numero: mappings['numero'] ? rawRow[mappings['numero']] : matchedMember?.numero,
      bairro: mappings['bairro'] ? rawRow[mappings['bairro']] : matchedMember?.bairro,
      compl: mappings['compl'] ? rawRow[mappings['compl']] : matchedMember?.compl,
      cidade: mappings['cidade'] ? rawRow[mappings['cidade']] : matchedMember?.cidade,
      estado: mappings['estado'] ? rawRow[mappings['estado']] : matchedMember?.estado,
      cep: mappings['cep'] ? rawRow[mappings['cep']] : matchedMember?.cep,
      telefone: mappings['telefone'] ? rawRow[mappings['telefone']] : matchedMember?.telefone,
      email: mappings['email'] ? rawRow[mappings['email']] : matchedMember?.email,
      valormensal: mappings['valormensal']
        ? Number(rawRow[mappings['valormensal']]) || 0
        : matchedMember?.valormensal || 0,
      dtanasc: mappings['dtanasc'] ? rawRow[mappings['dtanasc']] : matchedMember?.dtanasc,
      vinculo: matchedMember?.vinculo || 'associado',
    }

    // Verificar se já existe registro em `excluidos` com este CPF
    if (cleanCpf) {
      const existingExcluido = await findExcluidoByCpf(cleanCpf)
      if (existingExcluido) {
        if (strategy === 'ignore') {
          return 'ignored'
        }
        if (strategy === 'update') {
          await pb.collection('excluidos').update(existingExcluido.id, excluidoPayload)
          return 'updated'
        }
      }
    }

    await createExcluido(excluidoPayload)
    return 'inserted'
  }

  // Executa a importação respeitando a estratégia escolhida com controle de ritmo em lotes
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
    } else if (targetType === 'dependents') {
      if (!mappings['nome'] || !mappings['cpf_titular']) {
        toast({
          title: 'Mapeamento obrigatório',
          description: 'Você precisa mapear as colunas de "Nome" e "CPF do Titular".',
          variant: 'destructive',
        })
        return
      }
    } else if (targetType === 'exclusion_reasons') {
      if (!mappings['codigo'] || !mappings['descricao']) {
        toast({
          title: 'Mapeamento obrigatório',
          description: 'Você precisa mapear as colunas de "Código" e "Descrição" do motivo.',
          variant: 'destructive',
        })
        return
      }
    } else if (targetType === 'member_exclusions') {
      if (
        (!mappings['cpf'] && !mappings['controle']) ||
        !mappings['motivo_exclusao'] ||
        !mappings['data_exclusao']
      ) {
        toast({
          title: 'Mapeamento obrigatório',
          description:
            'Mapeie o identificador (CPF ou Controle), o "Motivo de Exclusão" e a "Data de Exclusão".',
          variant: 'destructive',
        })
        return
      }
    }

    setIsImporting(true)
    setIsReprocessing(false)
    setWasCancelled(false)
    setStep(3)
    setFailures([])

    const controller = new AbortController()
    abortControllerRef.current = controller

    const itemsToProcess: ImportItemWorkData[] = parsedRows.map((row, idx) => ({
      rowIndex: idx + 1,
      rawRow: row,
    }))

    try {
      const result = await processInBatches<ImportItemWorkData>(
        {
          items: itemsToProcess,
          batchSize: 15,
          batchPauseMs: 350,
          maxRetries: 5,
          initialBackoffMs: 1000,
          maxBackoffMs: 10000,
          onProgress: (p) => setProgressData(p),
          getItemInfo: (item) => {
            const raw = item.rawRow
            let name = mappings['nome'] ? raw[mappings['nome']] || '' : ''
            if (targetType === 'exclusion_reasons') {
              name = mappings['descricao'] ? raw[mappings['descricao']] || '' : ''
            } else if (targetType === 'member_exclusions') {
              const check = memberExclusionsCheck.find((c) => c.rowIndex === item.rowIndex)
              name = check?.matchedMember?.nome || raw[mappings['motivo_exclusao']] || ''
            }
            const cpfKey = targetType === 'dependents' ? 'cpf_dep' : 'cpf'
            const cpf = mappings[cpfKey] ? raw[mappings[cpfKey]] || '' : ''
            const controle = mappings['controle'] ? raw[mappings['controle']] : ''
            return {
              rowIndex: item.rowIndex,
              name,
              cpf,
              controle,
              rawRow: raw,
            }
          },
          processItem: async (item) => {
            if (targetType === 'members') {
              return await processSingleMemberItem(item)
            } else if (targetType === 'dependents') {
              return await processSingleDependentItem(item)
            } else if (targetType === 'exclusion_reasons') {
              return await processSingleExclusionReasonItem(item)
            } else {
              return await processSingleMemberExclusionItem(item)
            }
          },
        },
        controller.signal,
      )

      setWasCancelled(result.isCancelled)
      setFailures(result.failures)
      setImportSummary({
        total: result.total,
        inserted: result.inserted,
        updated: result.updated,
        ignored: result.ignored,
        errors: result.failures.length,
      })

      const entidadeLabel =
        targetType === 'dependents'
          ? 'dependentes'
          : targetType === 'exclusion_reasons'
            ? 'motivos de exclusão'
            : targetType === 'member_exclusions'
              ? 'exclusões de associados'
              : 'associados'
      if (result.isCancelled) {
        toast({
          title: 'Importação interrompida',
          description: `${result.inserted} novos ${entidadeLabel} importados e ${result.updated} atualizados antes do cancelamento.`,
        })
      } else {
        toast({
          title: 'Importação concluída',
          description: `${result.inserted} novos ${entidadeLabel} importados, ${result.updated} atualizados e ${result.failures.length} falhas registradas.`,
        })
      }

      if (result.inserted > 0 || result.updated > 0) {
        onSuccess()
      }
    } catch (err: unknown) {
      console.error('Falha geral no processo de importação:', err)
      toast({
        title: 'Erro na importação',
        description: err instanceof Error ? err.message : 'Falha ao importar lotes',
        variant: 'destructive',
      })
    } finally {
      setIsImporting(false)
      abortControllerRef.current = null
    }
  }

  // Reprocessamento exclusivo das linhas que falharam
  const handleReprocessFailures = async () => {
    if (failures.length === 0) return

    setIsImporting(true)
    setIsReprocessing(true)
    setWasCancelled(false)

    const controller = new AbortController()
    abortControllerRef.current = controller

    const failedItems: ImportItemWorkData[] = failures.map((f) => ({
      rowIndex: f.rowIndex,
      rawRow: f.rawRow,
    }))

    try {
      const result = await processInBatches<ImportItemWorkData>(
        {
          items: failedItems,
          batchSize: 10,
          batchPauseMs: 400,
          maxRetries: 5,
          initialBackoffMs: 1200,
          maxBackoffMs: 10000,
          onProgress: (p) => setProgressData(p),
          getItemInfo: (item) => {
            const raw = item.rawRow
            const name = mappings['nome'] ? raw[mappings['nome']] || '' : ''
            const cpfKey = targetType === 'dependents' ? 'cpf_dep' : 'cpf'
            const cpf = mappings[cpfKey] ? raw[mappings[cpfKey]] || '' : ''
            const controle = mappings['controle'] ? raw[mappings['controle']] : ''
            return {
              rowIndex: item.rowIndex,
              name,
              cpf,
              controle,
              rawRow: raw,
            }
          },
          processItem: async (item) => {
            if (targetType === 'members') {
              return await processSingleMemberItem(item)
            } else if (targetType === 'dependents') {
              return await processSingleDependentItem(item)
            } else if (targetType === 'exclusion_reasons') {
              return await processSingleExclusionReasonItem(item)
            } else {
              return await processSingleMemberExclusionItem(item)
            }
          },
        },
        controller.signal,
      )

      setWasCancelled(result.isCancelled)

      // Atualiza lista de falhas com as linhas que ainda persistiram
      setFailures(result.failures)

      // Atualiza o resumo consolidado
      setImportSummary((prev) => {
        if (!prev) return null
        return {
          total: prev.total,
          inserted: prev.inserted + result.inserted,
          updated: prev.updated + result.updated,
          ignored: prev.ignored + result.ignored,
          errors: result.failures.length,
        }
      })

      const recuperadas = result.inserted + result.updated
      toast({
        title: 'Reprocessamento finalizado',
        description: `${recuperadas} linha(s) recuperadas com sucesso. Restam ${result.failures.length} falhas.`,
      })

      if (recuperadas > 0) {
        onSuccess()
      }
    } catch (err: unknown) {
      console.error('Falha ao reprocessar rejeitadas:', err)
      toast({
        title: 'Erro ao reprocessar',
        description: err instanceof Error ? err.message : 'Falha no reprocessamento',
        variant: 'destructive',
      })
    } finally {
      setIsImporting(false)
      setIsReprocessing(false)
      abortControllerRef.current = null
    }
  }

  const handleDownloadCsvReport = () => {
    downloadFailuresCsv(failures, targetType, fileHeaders)
  }

  const isDependents = targetType === 'dependents'
  const isExclusionReasons = targetType === 'exclusion_reasons'
  const isMemberExclusions = targetType === 'member_exclusions'

  // Renderiza badge de status de duplicidade na prévia
  const renderStatusBadge = (status: DuplicateStatus, conflictReason?: string) => {
    switch (status) {
      case 'new':
        return (
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-300">
            ● Nova
          </span>
        )
      case 'file_duplicate':
        return (
          <span
            title={conflictReason}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-300 cursor-help"
          >
            ● Duplicada no arquivo
          </span>
        )
      case 'db_duplicate':
        return (
          <span
            title={conflictReason}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-300 cursor-help"
          >
            ● Já cadastrada
          </span>
        )
    }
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
      <DialogContent className="max-w-[920px] max-h-[94vh] flex flex-col overflow-hidden rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
        <DialogHeader className="shrink-0 pb-2">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <FileSpreadsheet className="h-6 w-6 text-[#2E9E6B]" />
            Importar Dados via CSV
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Importação em lotes com tolerância a rate limit (429), retry automático e relatório
            completo de falhas.
          </DialogDescription>
        </DialogHeader>

        {/* Etapa 1: Upload e seleção do tipo */}
        {step === 1 && (
          <div className="space-y-4 py-4 overflow-y-auto">
            <div className="flex items-center justify-center gap-3">
              <span className="text-xs font-semibold text-slate-700">Importar para:</span>
              <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setTargetType('members')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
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
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                    targetType === 'dependents'
                      ? 'bg-white text-[#0F3A4D] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users2 className="h-3.5 w-3.5" /> Dependentes
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('exclusion_reasons')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                    targetType === 'exclusion_reasons'
                      ? 'bg-white text-[#0F3A4D] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-amber-600" /> Tabela de Motivos
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('member_exclusions')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                    targetType === 'member_exclusions'
                      ? 'bg-white text-rose-700 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <AlertCircle className="h-3.5 w-3.5 text-rose-600" /> Base de Excluídos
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
                  : isExclusionReasons
                    ? 'Planilha de motivos de exclusão (ex.: controle, codigo, descricao)'
                    : isMemberExclusions
                      ? 'Planilha de associados excluídos (cpf, controle, motivo_exclusao, data_exclusao)'
                      : 'Planilha de associados cadastrais'}
              </span>
              <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
        )}

        {/* Etapa 2: Mapeamento de Colunas + Prévia com Pré-checagem */}
        {step === 2 && (
          <div className="space-y-4 py-1 overflow-y-auto pr-1 flex-1">
            {/* Banner do arquivo e troca de destino */}
            <div className="flex flex-wrap items-center justify-between rounded-lg bg-teal-50 p-2.5 text-xs text-teal-900 border border-teal-200 gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#2E9E6B]" />
                <span>
                  Arquivo: <strong>{fileName}</strong> &bull; {parsedRows.length} linhas detectadas
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">Destino:</span>
                  <Select
                    value={targetType}
                    onValueChange={(val) => handleSwitchTargetType(val as ImportTargetType)}
                  >
                    <SelectTrigger className="h-7 text-xs w-44 bg-white border-teal-300">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="members">Associados (members)</SelectItem>
                      <SelectItem value="dependents">Dependentes (dependents)</SelectItem>
                      <SelectItem value="exclusion_reasons">
                        Motivos de Exclusão (tabela)
                      </SelectItem>
                      <SelectItem value="member_exclusions">
                        Base de Excluídos (atualizar)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <button
                  type="button"
                  onClick={resetState}
                  className="text-xs text-teal-700 underline hover:text-teal-900"
                >
                  Trocar arquivo
                </button>
              </div>
            </div>

            {/* Mapeamento de Campos */}
            <details className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
              <summary className="text-xs font-bold text-slate-700 uppercase tracking-wider cursor-pointer hover:text-[#0F3A4D] flex items-center justify-between">
                <span>
                  Configurar Mapeamento de Colunas ({Object.values(mappings).filter(Boolean).length}{' '}
                  mapeadas)
                </span>
                <span className="text-[11px] font-normal text-teal-700 lowercase underline">
                  clique para ver/alterar
                </span>
              </summary>
              <div className="max-h-48 overflow-y-auto mt-2 space-y-1.5 pr-1 border-t pt-2">
                <div className="grid grid-cols-2 gap-3 px-2 py-1 text-xs font-bold text-slate-500 border-b border-slate-200">
                  <span>
                    Campo do Sistema (
                    {isDependents
                      ? 'Dependentes'
                      : isExclusionReasons
                        ? 'Motivos de Exclusão'
                        : isMemberExclusions
                          ? 'Base de Excluídos'
                          : 'Associados'}
                    )
                  </span>
                  <span>Coluna Correspondente no CSV</span>
                </div>
                {activeFields.map((sf) => (
                  <div
                    key={String(sf.key)}
                    className="grid grid-cols-2 items-center gap-3 px-2 py-0.5 text-xs"
                  >
                    <span className="font-medium text-slate-800">
                      {sf.label} {sf.required && <span className="text-red-500">*</span>}
                    </span>
                    <Select
                      value={mappings[sf.key as string] || 'none'}
                      onValueChange={(val) => handleMappingChange(sf.key as string, val)}
                    >
                      <SelectTrigger className="h-7 text-xs bg-white">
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
            </details>

            {/* Seletor de Estratégia de Duplicidade */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 text-[#2E9E6B]" />
                  Estratégia para Registros Já Cadastrados no Banco
                </Label>
                <span className="text-[11px] text-slate-500">
                  * Linhas duplicadas internamente no arquivo sempre mantêm apenas a 1ª ocorrência.
                </span>
              </div>

              <RadioGroup
                value={strategy}
                onValueChange={(val) => setStrategy(val as DuplicateStrategy)}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1"
              >
                <div
                  onClick={() => setStrategy('ignore')}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-all ${
                    strategy === 'ignore'
                      ? 'border-[#2E9E6B] bg-emerald-50/40 shadow-xs'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <RadioGroupItem
                    value="ignore"
                    id="strat-ignore"
                    className="mt-0.5 text-[#2E9E6B]"
                  />
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="strat-ignore"
                      className="font-bold text-xs text-slate-800 cursor-pointer"
                    >
                      Ignorar duplicados (Padrão)
                    </Label>
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Pula as linhas conflitantes, mantendo os registros já existentes no banco
                      intactos.
                    </p>
                  </div>
                </div>

                <div
                  onClick={() => setStrategy('update')}
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-all ${
                    strategy === 'update'
                      ? 'border-[#2E9E6B] bg-emerald-50/40 shadow-xs'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <RadioGroupItem
                    value="update"
                    id="strat-update"
                    className="mt-0.5 text-[#2E9E6B]"
                  />
                  <div className="space-y-0.5">
                    <Label
                      htmlFor="strat-update"
                      className="font-bold text-xs text-slate-800 cursor-pointer"
                    >
                      Atualizar existentes com os dados do CSV
                    </Label>
                    <p className="text-[11px] text-slate-500 leading-tight">
                      Sobrescreve os campos mapeados do associado/dependente existente sem limpar
                      dados ausentes.
                    </p>
                  </div>
                </div>
              </RadioGroup>
            </div>

            {/* Resumo da Pré-checagem e Filtros */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-[#0F3A4D] uppercase tracking-wider">
                    Prévia e Verificação de Duplicidade
                  </h4>
                  {isPrechecking && (
                    <span className="flex items-center gap-1 text-[11px] text-teal-700 animate-pulse font-medium">
                      <Loader2 className="h-3 w-3 animate-spin" /> Verificando no banco...
                    </span>
                  )}
                </div>

                {/* Filtro visual por estado */}
                <div className="flex items-center gap-1.5 text-xs">
                  <Filter className="h-3 w-3 text-slate-400" />
                  <span className="text-slate-500 text-[11px]">Exibir:</span>
                  <div className="inline-flex rounded-md bg-slate-100 p-0.5 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('all')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        previewFilter === 'all'
                          ? 'bg-white shadow-xs font-bold text-slate-800'
                          : 'text-slate-600'
                      }`}
                    >
                      Todas ({stats.total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('new')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        previewFilter === 'new'
                          ? 'bg-white shadow-xs font-bold text-emerald-700'
                          : 'text-slate-600'
                      }`}
                    >
                      Novas ({stats.news})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('file_duplicate')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        previewFilter === 'file_duplicate'
                          ? 'bg-white shadow-xs font-bold text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      Dup. Arquivo ({stats.fileDups})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewFilter('db_duplicate')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        previewFilter === 'db_duplicate'
                          ? 'bg-white shadow-xs font-bold text-rose-700'
                          : 'text-slate-600'
                      }`}
                    >
                      Já cadastradas ({stats.dbDups})
                    </button>
                  </div>
                </div>
              </div>

              {/* Tabela de Prévia Linha por Linha */}
              <div className="max-h-60 overflow-y-auto border rounded-lg border-slate-200 bg-slate-50/30">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-100 text-slate-600 font-semibold border-b border-slate-200 z-10">
                    <tr>
                      <th className="px-2.5 py-1.5 w-14">Linha</th>
                      <th className="px-2.5 py-1.5 w-32">Status</th>
                      {isExclusionReasons ? (
                        <>
                          <th className="px-2.5 py-1.5 w-28 font-mono">Código</th>
                          <th className="px-2.5 py-1.5">Descrição</th>
                          <th className="px-2.5 py-1.5 w-24 font-mono">Controle</th>
                        </>
                      ) : isMemberExclusions ? (
                        <>
                          <th className="px-2.5 py-1.5">Associado Encontrado</th>
                          <th className="px-2.5 py-1.5 w-32 font-mono">CPF</th>
                          <th className="px-2.5 py-1.5 w-24 font-mono">Controle</th>
                          <th className="px-2.5 py-1.5">Motivo &bull; Data</th>
                        </>
                      ) : (
                        <>
                          <th className="px-2.5 py-1.5">Nome</th>
                          <th className="px-2.5 py-1.5 w-32 font-mono">
                            {isDependents ? 'CPF Titular' : 'CPF'}
                          </th>
                          {isDependents && (
                            <th className="px-2.5 py-1.5 w-28 font-mono">CPF Dep.</th>
                          )}
                          {!isDependents && (
                            <th className="px-2.5 py-1.5 w-24 font-mono">Controle</th>
                          )}
                        </>
                      )}
                      <th className="px-2.5 py-1.5">Conflito / Observação</th>
                      {isDependents && (
                        <th className="px-2.5 py-1.5 text-center w-28">Homônimo?</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {displayedRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-slate-400">
                          Nenhuma linha encontrada para o filtro selecionado.
                        </td>
                      </tr>
                    ) : (
                      displayedRows.map((item) => {
                        if (isExclusionReasons) {
                          const rItem = item as RowPrecheckExclusionReason
                          return (
                            <tr
                              key={rItem.rowIndex}
                              className={`hover:bg-slate-50 transition-colors ${
                                rItem.status === 'file_duplicate'
                                  ? 'bg-amber-50/40'
                                  : rItem.status === 'db_duplicate'
                                    ? 'bg-rose-50/40'
                                    : ''
                              }`}
                            >
                              <td className="px-2.5 py-2 font-mono text-slate-500 font-medium">
                                #{rItem.rowIndex}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                {renderStatusBadge(rItem.status, rItem.conflictReason)}
                              </td>
                              <td className="px-2.5 py-2 font-mono font-bold text-slate-800">
                                {rItem.codigo || '-'}
                              </td>
                              <td className="px-2.5 py-2 font-medium text-slate-800">
                                {rItem.descricao || '(Sem descrição)'}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-600">
                                {rItem.controle || '-'}
                              </td>
                              <td className="px-2.5 py-2 text-slate-600 text-[11px]">
                                {rItem.conflictReason ? (
                                  <span
                                    className={
                                      rItem.status === 'file_duplicate'
                                        ? 'text-amber-700 font-medium'
                                        : 'text-rose-700 font-medium'
                                    }
                                  >
                                    {rItem.conflictReason}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Pronto para importar</span>
                                )}
                              </td>
                            </tr>
                          )
                        }

                        if (isMemberExclusions) {
                          const eItem = item as RowPrecheckExcludedMember
                          return (
                            <tr
                              key={eItem.rowIndex}
                              className={`hover:bg-slate-50 transition-colors ${
                                eItem.status === 'file_duplicate'
                                  ? 'bg-amber-50/40'
                                  : eItem.status === 'db_duplicate'
                                    ? 'bg-rose-50/40'
                                    : ''
                              }`}
                            >
                              <td className="px-2.5 py-2 font-mono text-slate-500 font-medium">
                                #{eItem.rowIndex}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                {renderStatusBadge(eItem.status, eItem.conflictReason)}
                              </td>
                              <td className="px-2.5 py-2 font-medium text-slate-800">
                                {eItem.matchedMember?.nome || (
                                  <span className="text-rose-600 italic">
                                    Associado não localizado
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-600 whitespace-nowrap">
                                {formatCpf(eItem.normalizedCpf) || '-'}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-600">
                                {eItem.normalizedControle || '-'}
                              </td>
                              <td className="px-2.5 py-2 text-xs">
                                <span className="font-semibold text-rose-700">
                                  {eItem.matchedReasonText || 'Motivo n/d'}
                                </span>
                                {eItem.dataExclusaoFormatted && (
                                  <span className="text-slate-500 text-[11px] block">
                                    {eItem.dataExclusaoFormatted}
                                  </span>
                                )}
                              </td>
                              <td className="px-2.5 py-2 text-slate-600 text-[11px]">
                                {eItem.conflictReason ? (
                                  <span
                                    className={
                                      eItem.status === 'file_duplicate'
                                        ? 'text-amber-700 font-medium'
                                        : 'text-rose-700 font-medium'
                                    }
                                  >
                                    {eItem.conflictReason}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-medium">
                                    Localizado para exclusão
                                  </span>
                                )}
                              </td>
                            </tr>
                          )
                        }

                        const isDep = isDependents
                        const depItem = isDep ? (item as RowPrecheckDependent) : null
                        const memItem = !isDep ? (item as RowPrecheckMember) : null
                        const isHomonymForced = isDep && allowedHomonyms.has(item.rowIndex)
                        const effectiveStatus = isHomonymForced ? 'new' : item.status

                        return (
                          <tr
                            key={item.rowIndex}
                            className={`hover:bg-slate-50 transition-colors ${
                              effectiveStatus === 'file_duplicate'
                                ? 'bg-amber-50/40'
                                : effectiveStatus === 'db_duplicate'
                                  ? 'bg-rose-50/40'
                                  : ''
                            }`}
                          >
                            <td className="px-2.5 py-2 font-mono text-slate-500 font-medium">
                              #{item.rowIndex}
                            </td>
                            <td className="px-2.5 py-2 whitespace-nowrap">
                              {renderStatusBadge(effectiveStatus, item.conflictReason)}
                            </td>
                            <td className="px-2.5 py-2 font-medium text-slate-800">
                              {item.name || '(Sem nome)'}
                            </td>
                            <td className="px-2.5 py-2 font-mono text-slate-600 whitespace-nowrap">
                              {isDep
                                ? formatCpf(depItem?.normalizedTitularCpf) || '-'
                                : formatCpf(memItem?.normalizedCpf) || '-'}
                            </td>
                            {isDep && (
                              <td className="px-2.5 py-2 font-mono text-slate-600 whitespace-nowrap">
                                {formatCpf(depItem?.normalizedDepCpf) || '-'}
                              </td>
                            )}
                            {!isDep && (
                              <td className="px-2.5 py-2 font-mono text-slate-600">
                                {memItem?.normalizedControle || '-'}
                              </td>
                            )}
                            <td className="px-2.5 py-2 text-slate-600 text-[11px]">
                              {isHomonymForced ? (
                                <span className="text-emerald-700 font-semibold">
                                  Inclusão forçada pelo usuário (homônimo permitido)
                                </span>
                              ) : item.conflictReason ? (
                                <span
                                  className={
                                    item.status === 'file_duplicate'
                                      ? 'text-amber-700 font-medium'
                                      : 'text-rose-700 font-medium'
                                  }
                                >
                                  {item.conflictReason}
                                </span>
                              ) : (
                                <span className="text-slate-400">Pronto para importar</span>
                              )}
                            </td>
                            {isDep && (
                              <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                {(item.status === 'db_duplicate' ||
                                  item.status === 'file_duplicate') && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={isHomonymForced ? 'default' : 'outline'}
                                    onClick={() => toggleHomonym(item.rowIndex)}
                                    className={`h-6 text-[10px] px-2 ${
                                      isHomonymForced
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                        : 'text-slate-600'
                                    }`}
                                    title="Permitir cadastrar este dependente mesmo com mesmo titular e nome homônimo"
                                  >
                                    {isHomonymForced ? 'Homônimo ✓' : 'Permitir'}
                                  </Button>
                                )}
                              </td>
                            )}
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Informação sobre o que acontecerá na importação */}
              <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600 border border-slate-200 flex items-center justify-between">
                <div>
                  <strong>Previsão de processamento: </strong>
                  <span className="text-emerald-700 font-semibold">
                    {stats.news} novos a cadastrar
                  </span>
                  ,{' '}
                  <span
                    className={
                      strategy === 'update' ? 'text-blue-700 font-semibold' : 'text-slate-600'
                    }
                  >
                    {strategy === 'update'
                      ? `${stats.dbDups} existentes a atualizar`
                      : `${stats.dbDups} já existentes a ignorar`}
                  </span>
                  ,{' '}
                  <span className="text-amber-700 font-semibold">
                    {stats.fileDups} duplicatas internas a ignorar
                  </span>
                  .
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Etapa 3: Progresso em tempo real, Falhas e Resultados */}
        {step === 3 && (
          <div className="py-4 space-y-4 overflow-y-auto pr-1 flex-1">
            {isImporting ? (
              <div className="flex flex-col items-center gap-3 py-6 px-4 bg-slate-50/50 rounded-xl border border-slate-200">
                <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
                <div className="text-center">
                  <h3 className="text-base font-bold text-[#1A2B3C]">
                    {isReprocessing
                      ? 'Reprocessando apenas as linhas rejeitadas...'
                      : `Importando ${isDependents ? 'dependentes/beneficiários' : 'associados'} em lotes...`}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Controle ativo de taxa de envio (lotes de 15 com backoff automático contra rate
                    limit 429).
                  </p>
                </div>

                {/* Barra e Métricas de Progresso */}
                <div className="w-full max-w-lg mt-2 space-y-2">
                  <Progress value={progressData.percent} className="h-2.5 bg-slate-200" />
                  <div className="flex justify-between items-center text-xs font-medium text-slate-600">
                    <span className="font-bold text-[#0F3A4D]">
                      {progressData.processed} de {progressData.total} linhas (
                      {progressData.percent}%)
                    </span>
                    <span className="flex items-center gap-1 text-slate-500 font-mono">
                      <Gauge className="h-3.5 w-3.5 text-teal-600" />
                      {progressData.speedLinesPerSec} lin/s &bull; Lote {progressData.currentBatch}/
                      {progressData.totalBatches}
                    </span>
                  </div>

                  {progressData.currentStatusText && (
                    <div className="flex items-center gap-2 rounded bg-amber-50 px-3 py-1.5 text-xs text-amber-800 border border-amber-200 animate-pulse">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>{progressData.currentStatusText}</span>
                    </div>
                  )}

                  {/* Placares em andamento */}
                  <div className="grid grid-cols-4 gap-2 pt-2 text-center text-xs">
                    <div className="rounded bg-white p-2 border border-slate-200">
                      <div className="text-[11px] text-slate-500">Inseridos</div>
                      <div className="text-sm font-bold text-emerald-600">
                        {progressData.inserted}
                      </div>
                    </div>
                    <div className="rounded bg-white p-2 border border-slate-200">
                      <div className="text-[11px] text-slate-500">Atualizados</div>
                      <div className="text-sm font-bold text-blue-600">{progressData.updated}</div>
                    </div>
                    <div className="rounded bg-white p-2 border border-slate-200">
                      <div className="text-[11px] text-slate-500">Ignorados</div>
                      <div className="text-sm font-bold text-amber-600">{progressData.ignored}</div>
                    </div>
                    <div className="rounded bg-white p-2 border border-slate-200">
                      <div className="text-[11px] text-slate-500">Falhas</div>
                      <div className="text-sm font-bold text-rose-600">{progressData.failed}</div>
                    </div>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCancelImport}
                  className="mt-2 text-rose-700 border-rose-300 hover:bg-rose-50 gap-1.5 text-xs"
                >
                  <StopCircle className="h-4 w-4" /> Cancelar Importação
                </Button>
              </div>
            ) : (
              <div className="space-y-4 animate-fade-in">
                {/* Cabeçalho do Resultado */}
                <div className="flex flex-col items-center gap-2 text-center">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-full ${
                      wasCancelled
                        ? 'bg-amber-100 text-amber-700'
                        : failures.length > 0
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {wasCancelled ? (
                      <AlertCircle className="h-6 w-6" />
                    ) : failures.length > 0 ? (
                      <AlertTriangle className="h-6 w-6" />
                    ) : (
                      <CheckCircle2 className="h-6 w-6" />
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-[#1A2B3C]">
                    {wasCancelled
                      ? 'Processamento Interrompido'
                      : failures.length > 0
                        ? 'Processamento Finalizado com Pendências'
                        : 'Importação Concluída com Sucesso!'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {wasCancelled
                      ? 'A importação foi cancelada pelo usuário. Os registros aprovados até a pausa foram gravados com segurança.'
                      : failures.length > 0
                        ? 'As linhas válidas foram gravadas. Você pode baixar o relatório de falhas ou tentar reprocessá-las agora.'
                        : 'Todos os cadastros foram processados e inseridos no banco de dados.'}
                  </p>
                </div>

                {/* Resumo Consolidado */}
                {importSummary && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 w-full rounded-xl bg-slate-50 p-3 text-xs border border-slate-200">
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Total Analisado</div>
                      <div className="text-base font-bold text-slate-800">
                        {importSummary.total}
                      </div>
                    </div>
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Inseridos</div>
                      <div className="text-base font-bold text-emerald-600">
                        {importSummary.inserted}
                      </div>
                    </div>
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Atualizados</div>
                      <div className="text-base font-bold text-blue-600">
                        {importSummary.updated}
                      </div>
                    </div>
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Ignorados / Repetidos</div>
                      <div className="text-base font-bold text-amber-600">
                        {importSummary.ignored}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Rejeitados / Erros</div>
                      <div
                        className={`text-base font-bold ${
                          importSummary.errors > 0 ? 'text-rose-600' : 'text-slate-400'
                        }`}
                      >
                        {importSummary.errors}
                      </div>
                    </div>
                  </div>
                )}

                {/* Seção do Relatório de Falhas Detalhado */}
                {failures.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/20 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 pb-2">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-rose-600" />
                        <h4 className="text-xs font-bold text-rose-900 uppercase tracking-wider">
                          Relatório Detalhado de Linhas Rejeitadas ({failures.length})
                        </h4>
                      </div>

                      {/* Botões de Ação do Relatório */}
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleDownloadCsvReport}
                          className="h-7 text-xs border-slate-300 text-slate-700 hover:bg-slate-100 gap-1.5"
                          title="Baixar planilha CSV com o motivo de erro de cada linha rejeitada"
                        >
                          <Download className="h-3.5 w-3.5 text-[#0F3A4D]" />
                          Baixar relatório (CSV)
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          onClick={handleReprocessFailures}
                          disabled={isImporting}
                          className="h-7 text-xs bg-[#0F3A4D] hover:bg-[#154b63] text-white gap-1.5"
                          title="Tentar importar apenas as linhas que foram rejeitadas"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reprocessar rejeitadas
                        </Button>
                      </div>
                    </div>

                    {/* Tabela de Falhas */}
                    <div className="max-h-56 overflow-y-auto border rounded-lg border-rose-200 bg-white">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="sticky top-0 bg-rose-50 text-rose-900 font-semibold border-b border-rose-200 z-10">
                          <tr>
                            <th className="px-2.5 py-1.5 w-16">Linha CSV</th>
                            <th className="px-2.5 py-1.5">Nome</th>
                            <th className="px-2.5 py-1.5 w-32 font-mono">CPF</th>
                            <th className="px-2.5 py-1.5 w-24 font-mono">Controle</th>
                            <th className="px-2.5 py-1.5 w-20 text-center">Tentativas</th>
                            <th className="px-2.5 py-1.5">Motivo da Rejeição</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rose-100">
                          {failures.map((f, idx) => (
                            <tr key={`${f.rowIndex}-${idx}`} className="hover:bg-rose-50/40">
                              <td className="px-2.5 py-2 font-mono font-bold text-rose-800">
                                #{f.rowIndex}
                              </td>
                              <td className="px-2.5 py-2 font-medium text-slate-800">
                                {f.name || '(Sem nome)'}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-600 whitespace-nowrap">
                                {formatCpf(f.cpf) || f.cpf || '-'}
                              </td>
                              <td className="px-2.5 py-2 font-mono text-slate-600">
                                {f.controle || '-'}
                              </td>
                              <td className="px-2.5 py-2 text-center font-mono text-slate-500">
                                {f.attempts}x
                              </td>
                              <td className="px-2.5 py-2 text-rose-700 font-medium">{f.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
                      <span>
                        Dica: Use <strong>Baixar relatório (CSV)</strong> para analisar no Excel ou
                        clique em <strong>Reprocessar rejeitadas</strong> se a causa de erro foi
                        temporária (rate limit 429).
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="shrink-0 border-t border-slate-100 pt-3">
          {step === 1 && (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          )}

          {step === 2 && (
            <div className="flex w-full justify-between items-center">
              <Button variant="outline" onClick={() => setStep(1)} disabled={isImporting}>
                Voltar
              </Button>
              <Button
                onClick={handleImport}
                disabled={isImporting || isPrechecking}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-2"
              >
                {isPrechecking ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Verificando...
                  </>
                ) : (
                  <>
                    Iniciar Importação
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          )}

          {step === 3 && (
            <div className="flex w-full justify-between items-center">
              <div>
                {failures.length > 0 && !isImporting && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleReprocessFailures}
                    className="text-xs border-teal-300 text-[#0F3A4D] hover:bg-teal-50 gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reprocessar {failures.length} rejeitada(s)
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isImporting ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleCancelImport}
                    className="text-rose-700 border-rose-300 hover:bg-rose-50"
                  >
                    Parar Processamento
                  </Button>
                ) : (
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
              </div>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
