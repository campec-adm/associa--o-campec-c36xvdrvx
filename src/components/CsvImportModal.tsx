import React, { useState, useMemo } from 'react'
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
  Info,
  Check,
  Search,
  Filter,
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
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import { createMember, updateMember } from '@/services/members'
import { createDependent, updateDependent } from '@/services/dependents'
import { Member, Dependent } from '@/types/association'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { normalizeCpf, formatCpf, normalizeControle } from '@/lib/cpf'
import {
  DuplicateStatus,
  RowPrecheckMember,
  RowPrecheckDependent,
  precheckMembersCsv,
  precheckDependentsCsv,
} from '@/services/importCheck'

export type ImportTargetType = 'members' | 'dependents'
export type DuplicateStrategy = 'ignore' | 'update'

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
  const [step, setStep] = useState<1 | 2 | 3>(1) // 1: Upload, 2: Mapeamento & Prévia/Checagem, 3: Importando & Conclusão
  const [fileName, setFileName] = useState('')
  const [fileHeaders, setFileHeaders] = useState<string[]>([])
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([])
  const [mappings, setMappings] = useState<Record<string, string>>({})

  // Pré-checagem de duplicidade
  const [isPrechecking, setIsPrechecking] = useState(false)
  const [membersCheck, setMembersCheck] = useState<RowPrecheckMember[]>([])
  const [dependentsCheck, setDependentsCheck] = useState<RowPrecheckDependent[]>([])

  // Homônimos liberados manualmente pelo usuário (índice da linha)
  const [allowedHomonyms, setAllowedHomonyms] = useState<Set<number>>(new Set())

  // Estratégia de duplicidade: 'ignore' (padrão) ou 'update'
  const [strategy, setStrategy] = useState<DuplicateStrategy>('ignore')

  // Filtro de exibição na tabela de prévia ('all' | 'new' | 'file_duplicate' | 'db_duplicate')
  const [previewFilter, setPreviewFilter] = useState<string>('all')

  // Execução da importação
  const [isImporting, setIsImporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [importSummary, setImportSummary] = useState<{
    total: number
    inserted: number
    updated: number
    ignored: number
    errors: number
  } | null>(null)

  const activeFields = targetType === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS

  const resetState = () => {
    setStep(1)
    setFileName('')
    setFileHeaders([])
    setParsedRows([])
    setMappings({})
    setMembersCheck([])
    setDependentsCheck([])
    setAllowedHomonyms(new Set())
    setIsPrechecking(false)
    setIsImporting(false)
    setProgress(0)
    setImportSummary(null)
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
      } else {
        const res = await precheckDependentsCsv(rows, maps)
        setDependentsCheck(res)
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

    // Detecção automática de Associados vs Dependentes
    let detectedTarget = targetType
    const lowerHeaders = headers.map((h) => h.toLowerCase())
    if (
      lowerHeaders.includes('cpf_titular') ||
      lowerHeaders.includes('cpf_dep') ||
      lowerHeaders.includes('grau_parentesco') ||
      lowerHeaders.includes('cpftitular')
    ) {
      detectedTarget = 'dependents'
      setTargetType('dependents')
    }

    const currentTargetFields = detectedTarget === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS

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
    const newFields = newTarget === 'dependents' ? DEPENDENT_FIELDS : MEMBER_FIELDS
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
    } else {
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
    }
  }, [targetType, membersCheck, dependentsCheck, allowedHomonyms])

  // Linhas filtradas para a tabela de prévia
  const displayedRows = useMemo(() => {
    if (targetType === 'members') {
      return membersCheck.filter((item) => {
        if (previewFilter === 'all') return true
        return item.status === previewFilter
      })
    } else {
      return dependentsCheck.filter((item) => {
        const effectiveStatus = allowedHomonyms.has(item.rowIndex) ? 'new' : item.status
        if (previewFilter === 'all') return true
        return effectiveStatus === previewFilter
      })
    }
  }, [targetType, membersCheck, dependentsCheck, previewFilter, allowedHomonyms])

  // Alterna permissão de homônimo para dependente
  const toggleHomonym = (rowIndex: number) => {
    setAllowedHomonyms((prev) => {
      const next = new Set(prev)
      if (next.has(rowIndex)) next.delete(rowIndex)
      else next.add(rowIndex)
      return next
    })
  }

  // Executa a importação respeitando a estratégia escolhida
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

    let insertedCount = 0
    let updatedCount = 0
    let ignoredCount = 0
    let errorCount = 0
    const total = parsedRows.length

    for (let i = 0; i < total; i++) {
      const rowIndex = i + 1
      const row = parsedRows[i]

      if (targetType === 'dependents') {
        const check = dependentsCheck.find((c) => c.rowIndex === rowIndex)
        const isHomonymAllowed = allowedHomonyms.has(rowIndex)
        const currentStatus = isHomonymAllowed ? 'new' : check?.status || 'new'

        // 1. Linhas marcadas como duplicadas no próprio arquivo CSV são sempre ignoradas
        if (currentStatus === 'file_duplicate') {
          ignoredCount++
          setProgress(Math.round(((i + 1) / total) * 100))
          continue
        }

        // 2. Linhas já cadastradas no banco:
        if (currentStatus === 'db_duplicate') {
          if (strategy === 'ignore') {
            ignoredCount++
            setProgress(Math.round(((i + 1) / total) * 100))
            continue
          }
          // Se for 'update', atualiza o dependente existente
          if (strategy === 'update' && check?.conflictingDbDependent?.id) {
            const depPayload: Partial<Dependent> = {}
            Object.entries(mappings).forEach(([sysField, csvCol]) => {
              if (!csvCol) return
              const rawVal = row[csvCol]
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

            try {
              await updateDependent(check.conflictingDbDependent.id, depPayload)
              updatedCount++
            } catch (err) {
              console.error('Falha ao atualizar dependente linha', rowIndex, err)
              errorCount++
            }

            setProgress(Math.round(((i + 1) / total) * 100))
            continue
          }
        }

        // 3. Linha Nova: cria registro no banco
        const depPayload: Partial<Dependent> = {}
        Object.entries(mappings).forEach(([sysField, csvCol]) => {
          if (!csvCol) return
          const rawVal = row[csvCol]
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
          errorCount++
          setProgress(Math.round(((i + 1) / total) * 100))
          continue
        }

        if (!depPayload.situacao) depPayload.situacao = 'D'
        if (!depPayload.grau_parentesco) depPayload.grau_parentesco = 'O'

        try {
          await createDependent(depPayload)
          insertedCount++
        } catch (err) {
          console.error('Falha ao importar dependente linha', rowIndex, err)
          errorCount++
        }
      } else {
        // MEMBERS
        const check = membersCheck.find((c) => c.rowIndex === rowIndex)
        const currentStatus = check?.status || 'new'

        // 1. Linhas duplicadas no arquivo CSV são sempre ignoradas
        if (currentStatus === 'file_duplicate') {
          ignoredCount++
          setProgress(Math.round(((i + 1) / total) * 100))
          continue
        }

        // 2. Já cadastrada: ignorar ou atualizar
        if (currentStatus === 'db_duplicate') {
          if (strategy === 'ignore') {
            ignoredCount++
            setProgress(Math.round(((i + 1) / total) * 100))
            continue
          }
          if (strategy === 'update' && check?.conflictingDbMember?.id) {
            const memberUpdatePayload: Partial<Member> = {}
            Object.entries(mappings).forEach(([sysField, csvCol]) => {
              if (!csvCol) return
              const rawVal = row[csvCol]
              // Não limpa campos ausentes ou vazios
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

            try {
              await updateMember(check.conflictingDbMember.id, memberUpdatePayload)
              updatedCount++
            } catch (err) {
              console.error('Falha ao atualizar membro existente linha', rowIndex, err)
              errorCount++
            }

            setProgress(Math.round(((i + 1) / total) * 100))
            continue
          }
        }

        // 3. Linha Nova: cria associado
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

        if (!memberPayload.vinculo) {
          memberPayload.vinculo = 'associado'
        }
        if (memberPayload.vinculo === 'funcionario' || memberPayload.vinculo === 'diretoria') {
          memberPayload.valormensal = 0
        }

        try {
          await createMember(memberPayload)
          insertedCount++
        } catch (err) {
          console.error('Falha ao importar membro linha', rowIndex, err)
          errorCount++
        }
      }

      setProgress(Math.round(((i + 1) / total) * 100))
    }

    setIsImporting(false)
    setImportSummary({
      total,
      inserted: insertedCount,
      updated: updatedCount,
      ignored: ignoredCount,
      errors: errorCount,
    })

    const entidadeLabel = targetType === 'dependents' ? 'dependentes' : 'associados'
    toast({
      title: 'Importação concluída',
      description: `${insertedCount} novos ${entidadeLabel} importados, ${updatedCount} atualizados e ${ignoredCount} ignorados.`,
    })

    onSuccess()
  }

  const isDependents = targetType === 'dependents'

  // Renderiza badge de status de duplicidade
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
      <DialogContent className="max-w-[880px] max-h-[92vh] flex flex-col overflow-hidden rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
        <DialogHeader className="shrink-0 pb-2">
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <FileSpreadsheet className="h-6 w-6 text-[#2E9E6B]" />
            Importar Dados via CSV
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Pré-checagem automática de duplicidade com classificação por linha e opção de ignorar ou
            atualizar registros existentes.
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

            {/* Mapeamento de Campos (colapsável ou compacto) */}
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
                  <span>Campo do Sistema ({isDependents ? 'Dependentes' : 'Associados'})</span>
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
                      <th className="px-2.5 py-1.5">Nome</th>
                      <th className="px-2.5 py-1.5 w-32 font-mono">
                        {isDependents ? 'CPF Titular' : 'CPF'}
                      </th>
                      {isDependents && <th className="px-2.5 py-1.5 w-28 font-mono">CPF Dep.</th>}
                      {!isDependents && <th className="px-2.5 py-1.5 w-24 font-mono">Controle</th>}
                      <th className="px-2.5 py-1.5">Conflito / Observação</th>
                      {isDependents && (
                        <th className="px-2.5 py-1.5 text-center w-28">Homônimo?</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {displayedRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={isDependents ? 7 : 6}
                          className="px-3 py-6 text-center text-slate-400"
                        >
                          Nenhuma linha encontrada para o filtro selecionado.
                        </td>
                      </tr>
                    ) : (
                      displayedRows.map((item) => {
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

        {/* Etapa 3: Progresso e Resultado */}
        {step === 3 && (
          <div className="py-8 text-center space-y-4 overflow-y-auto">
            {isImporting ? (
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="h-10 w-10 animate-spin text-[#0F3A4D]" />
                <h3 className="text-base font-bold text-[#1A2B3C]">
                  Processando importação de{' '}
                  {isDependents ? 'dependentes/beneficiários' : 'associados'}...
                </h3>
                <p className="text-xs text-slate-500">
                  {strategy === 'update'
                    ? 'Inserindo novos registros e atualizando registros existentes no PocketBase.'
                    : 'Inserindo novos registros e ignorando registros duplicados.'}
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
                  <div className="grid grid-cols-4 gap-2 w-full max-w-lg rounded-xl bg-slate-50 p-4 text-xs border border-slate-200">
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Total</div>
                      <div className="text-base font-bold text-slate-800">
                        {importSummary.total}
                      </div>
                    </div>
                    <div className="border-r pr-2">
                      <div className="text-slate-500">Novos (Importados)</div>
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
                    <div>
                      <div className="text-slate-500">Ignorados / Repetidos</div>
                      <div className="text-base font-bold text-amber-600">
                        {importSummary.ignored}
                      </div>
                    </div>
                  </div>
                )}
                {importSummary && importSummary.errors > 0 && (
                  <div className="text-xs text-rose-600 font-medium flex items-center gap-1">
                    <AlertTriangle className="h-4 w-4" />
                    {importSummary.errors} linha(s) não puderam ser processadas devido a falhas de
                    validação.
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
