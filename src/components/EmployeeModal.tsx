import React, { useState, useEffect } from 'react'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { Employee, Member, SituacaoEmployee, EmployeeListItem } from '@/types/association'
import {
  createEmployee,
  updateEmployee,
  findMemberByCpf,
  searchMembersAutocomplete,
  checkActiveEmployee,
  checkDiretoriaCargo,
  formatCpf,
  normalizeCpf,
} from '@/services/employees'
import { isValidCpf } from '@/lib/cpf'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import {
  Briefcase,
  Loader2,
  CheckCircle2,
  Search,
  UserCheck,
  AlertCircle,
  Calendar,
  DollarSign,
  Award,
} from 'lucide-react'

interface EmployeeModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemToEdit?: EmployeeListItem | null
  employeeToEdit?: Employee | null
  onSuccess: () => void
}

export const EmployeeModal: React.FC<EmployeeModalProps> = ({
  open,
  onOpenChange,
  itemToEdit,
  employeeToEdit,
  onSuccess,
}) => {
  const { toast } = useToast()
  const { user } = useAuth()
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Estados do formulário
  const [cpf, setCpf] = useState('')
  const [matricula, setMatricula] = useState('')
  const [cargo, setCargo] = useState('')
  const [salario, setSalario] = useState<string>('')
  const [dataAdmissao, setDataAdmissao] = useState('')
  const [situacao, setSituacao] = useState<SituacaoEmployee>('ativo')
  const [observacoes, setObservacoes] = useState('')
  const [atualizarVinculo, setAtualizarVinculo] = useState(true)
  const [cpfError, setCpfError] = useState<string | null>(null)

  // Estados da busca e autocomplete de associado
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Member[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)

  // ID existente de employee (se já houver registro complementar)
  const [existingEmployeeId, setExistingEmployeeId] = useState<string | null>(null)

  // Verificações de conflito
  const [checkingConflict, setCheckingConflict] = useState(false)
  const [activeConflict, setActiveConflict] = useState<Employee | null>(null)
  const [diretoriaCargoInfo, setDiretoriaCargoInfo] = useState<{
    hasCargo: boolean
    cargoLabel: string
  }>({ hasCargo: false, cargoLabel: '' })

  const isEditing = Boolean(itemToEdit || employeeToEdit)

  // Reset ou preenchimento ao abrir
  useEffect(() => {
    setCpfError(null)
    if (open) {
      if (itemToEdit) {
        setCpf(itemToEdit.cpf ? formatCpf(itemToEdit.cpf) : '')
        setMatricula(itemToEdit.matricula || '')
        setCargo(itemToEdit.cargo || '')
        setSalario(
          itemToEdit.salario !== undefined && itemToEdit.salario !== null
            ? String(itemToEdit.salario)
            : '',
        )
        setDataAdmissao(itemToEdit.data_admissao ? itemToEdit.data_admissao.slice(0, 10) : '')
        setSituacao(itemToEdit.situacao || 'ativo')
        setObservacoes(itemToEdit.observacoes || '')
        setAtualizarVinculo(false)
        setSelectedMember(itemToEdit.member)
        setExistingEmployeeId(itemToEdit.employeeId || null)
        setSearchQuery('')
        setSearchResults([])
        setActiveConflict(null)
        setDiretoriaCargoInfo({ hasCargo: false, cargoLabel: '' })

        if (itemToEdit.cpf) {
          checkDiretoriaCargo(itemToEdit.cpf).then((info) => {
            setDiretoriaCargoInfo({
              hasCargo: info.hasCargo,
              cargoLabel: info.cargoLabel,
            })
          })
        }
      } else if (employeeToEdit) {
        setCpf(employeeToEdit.member_cpf ? formatCpf(employeeToEdit.member_cpf) : '')
        setMatricula(employeeToEdit.matricula || '')
        setCargo(employeeToEdit.cargo || '')
        setSalario(
          employeeToEdit.salario !== undefined && employeeToEdit.salario !== null
            ? String(employeeToEdit.salario)
            : '',
        )
        setDataAdmissao(
          employeeToEdit.data_admissao ? employeeToEdit.data_admissao.slice(0, 10) : '',
        )
        setSituacao(employeeToEdit.situacao || 'ativo')
        setObservacoes(employeeToEdit.observacoes || '')
        setAtualizarVinculo(false)
        setSelectedMember(employeeToEdit.associado || null)
        setExistingEmployeeId(employeeToEdit.id)
        setSearchQuery('')
        setSearchResults([])
        setActiveConflict(null)
        setDiretoriaCargoInfo({ hasCargo: false, cargoLabel: '' })

        if (!employeeToEdit.associado && employeeToEdit.member_cpf) {
          findMemberByCpf(employeeToEdit.member_cpf).then((m) => {
            if (m) setSelectedMember(m)
          })
        }

        if (employeeToEdit.member_cpf) {
          checkDiretoriaCargo(employeeToEdit.member_cpf).then((info) => {
            setDiretoriaCargoInfo({
              hasCargo: info.hasCargo,
              cargoLabel: info.cargoLabel,
            })
          })
        }
      } else {
        const todayStr = new Date().toISOString().slice(0, 10)
        setCpf('')
        setMatricula('')
        setCargo('')
        setSalario('')
        setDataAdmissao(todayStr)
        setSituacao('ativo')
        setObservacoes('')
        setAtualizarVinculo(true)
        setSelectedMember(null)
        setExistingEmployeeId(null)
        setSearchQuery('')
        setSearchResults([])
        setActiveConflict(null)
        setDiretoriaCargoInfo({ hasCargo: false, cargoLabel: '' })
      }
    }
  }, [open, itemToEdit, employeeToEdit])

  // Manipulador de digitação de CPF com formatação dinâmica e validação
  const handleCpfInputChange = (value: string) => {
    const formatted = formatCpf(value)
    setCpf(formatted)
    const clean = normalizeCpf(value)
    if (!clean) {
      setCpfError('Informe o CPF do associado.')
    } else if (clean.length === 11) {
      if (!isValidCpf(clean)) {
        setCpfError('CPF inválido. Verifique os dígitos.')
      } else {
        setCpfError(null)
      }
    } else {
      setCpfError('Informe os 11 dígitos do CPF.')
    }
  }

  // Busca rápida de associados (autocomplete)
  useEffect(() => {
    if (!open || isEditing) return
    const timer = setTimeout(async () => {
      if (searchQuery.trim().length >= 2) {
        setIsSearching(true)
        try {
          const results = await searchMembersAutocomplete(searchQuery)
          setSearchResults(results)
        } catch (err) {
          console.error(err)
        } finally {
          setIsSearching(false)
        }
      } else {
        setSearchResults([])
      }
    }, 250)

    return () => clearTimeout(timer)
  }, [searchQuery, open, isEditing])

  // Verifica se o associado já é funcionário ativo ou membro da diretoria quando CPF muda
  useEffect(() => {
    if (!open) return
    const norm = normalizeCpf(cpf)
    if (!norm || norm.length !== 11) {
      setActiveConflict(null)
      setDiretoriaCargoInfo({ hasCargo: false, cargoLabel: '' })
      return
    }

    setCheckingConflict(true)
    const excludeId = existingEmployeeId || employeeToEdit?.id || undefined
    Promise.all([checkActiveEmployee(norm, excludeId), checkDiretoriaCargo(norm)])
      .then(([empConflict, dirInfo]) => {
        setActiveConflict(empConflict)
        setDiretoriaCargoInfo({
          hasCargo: dirInfo.hasCargo,
          cargoLabel: dirInfo.cargoLabel,
        })
      })
      .catch((err) => console.error(err))
      .finally(() => setCheckingConflict(false))
  }, [cpf, open, existingEmployeeId, employeeToEdit])

  const handleSelectMember = (member: Member) => {
    setSelectedMember(member)
    if (member.cpf) {
      setCpf(formatCpf(member.cpf))
      setCpfError(null)
    }
    setSearchResults([])
    setSearchQuery('')
    if (member.vinculo === 'funcionario') {
      setAtualizarVinculo(false)
    } else {
      setAtualizarVinculo(true)
    }
  }

  const handleCpfBlur = async () => {
    const norm = normalizeCpf(cpf)
    if (norm) {
      if (!isValidCpf(norm)) {
        setCpfError('CPF inválido. Verifique os dígitos.')
        return
      }
      setCpfError(null)
      if (!selectedMember || normalizeCpf(selectedMember.cpf) !== norm) {
        const found = await findMemberByCpf(norm)
        if (found) {
          setSelectedMember(found)
          if (found.vinculo === 'funcionario') {
            setAtualizarVinculo(false)
          } else {
            setAtualizarVinculo(true)
          }
        }
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const normCpf = normalizeCpf(cpf)
    if (!normCpf || normCpf.length !== 11) {
      setCpfError('Informe um CPF com 11 dígitos.')
      toast({
        title: 'CPF obrigatório',
        description: 'Informe o CPF do associado.',
        variant: 'destructive',
      })
      return
    }

    if (!isValidCpf(normCpf)) {
      setCpfError('CPF inválido. Verifique os dígitos.')
      toast({
        title: 'CPF inválido',
        description: 'O CPF informado é inválido (dígitos verificadores incorretos ou repetidos).',
        variant: 'destructive',
      })
      return
    }

    // Se a situação for ativo e existe outro funcionário ativo para este CPF
    if (situacao === 'ativo' && activeConflict) {
      toast({
        title: 'Funcionário já cadastrado',
        description: `Este associado (CPF ${formatCpf(normCpf)}) já possui um cadastro de funcionário ativo no sistema.`,
        variant: 'destructive',
      })
      return
    }

    setIsSubmitting(true)

    try {
      const userName = user?.nome_completo || user?.name || user?.email || 'Sistema'
      const numSalario = salario.trim() !== '' ? parseFloat(salario.replace(',', '.')) : null

      if (existingEmployeeId) {
        // Atualiza o registro complementar já existente em employees
        await updateEmployee(
          existingEmployeeId,
          {
            member_cpf: normCpf,
            matricula: matricula.trim(),
            cargo: cargo.trim(),
            salario: numSalario,
            data_admissao: dataAdmissao || null,
            situacao,
            observacoes: observacoes.trim(),
          },
          {
            atualizarVinculoAssociado: atualizarVinculo,
            registradoPor: userName,
          },
        )

        toast({
          title: 'Funcionário atualizado',
          description: 'Os dados funcionais foram salvos com sucesso.',
        })
      } else {
        // Cria novo registro de funcionário em employees (seja novo ou associado já com vinculo=funcionario que ainda não tinha dados complementares)
        await createEmployee(
          {
            member_cpf: normCpf,
            matricula: matricula.trim(),
            cargo: cargo.trim(),
            salario: numSalario !== null ? numSalario : undefined,
            data_admissao: dataAdmissao || undefined,
            situacao,
            observacoes: observacoes.trim(),
          },
          {
            atualizarVinculoAssociado: true,
            registradoPor: userName,
          },
        )

        toast({
          title: 'Funcionário salvo',
          description: `Dados funcionais vinculados ao associado com sucesso (isenção de mensalidade aplicada).`,
        })
      }

      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao salvar',
        description:
          err instanceof Error
            ? err.message
            : 'Ocorreu um erro ao salvar o registro de funcionário.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[650px] overflow-hidden rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <Briefcase className="h-6 w-6 text-[#2E9E6B]" />
            {isEditing ? 'Dados Funcionais do Associado' : 'Cadastrar / Vincular Funcionário'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            {isEditing
              ? 'Atualize os dados funcionais complementares: matrícula, cargo, salário, data de admissão e situação.'
              : 'Todo funcionário é associado da entidade. Localize o associado pelo CPF ou Nome para vinculá-lo como funcionário. Cargo e salário podem ser preenchidos agora ou editados posteriormente.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Seção 1: Busca e Seleção do Associado */}
          {!isEditing && (
            <div className="space-y-2 rounded-lg border border-teal-100 bg-teal-50/50 p-3">
              <span className="block text-xs font-bold uppercase tracking-wider text-[#0F3A4D]">
                1. Localizar Associado no Sistema
              </span>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Digite nome ou CPF do associado para buscar..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 bg-white pl-9 text-xs"
                />
                {isSearching && (
                  <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" />
                )}
              </div>

              {/* Lista flutuante de resultados do autocomplete */}
              {searchResults.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-md divide-y divide-slate-100 text-xs">
                  {searchResults.map((m) => (
                    <button
                      type="button"
                      key={m.id}
                      onClick={() => handleSelectMember(m)}
                      className="w-full p-2.5 text-left hover:bg-teal-50 transition flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-[#0F3A4D]">{m.nome}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          CPF: {formatCpf(m.cpf)} &bull; Vínculo: {m.vinculo || 'associado'}
                        </div>
                      </div>
                      <span className="text-[11px] font-medium text-[#2E9E6B]">
                        Selecionar &rarr;
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Dados do Associado Selecionado */}
          {selectedMember ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#0F3A4D] flex items-center gap-1.5">
                  <UserCheck className="h-4 w-4 text-[#2E9E6B]" />
                  {selectedMember.nome}
                </span>
                <span className="font-mono text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                  CPF: {formatCpf(selectedMember.cpf)}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-slate-600 pt-1">
                <div>
                  <span className="text-slate-400">Endereço: </span>
                  {selectedMember.endereco
                    ? `${selectedMember.endereco}${selectedMember.numero ? `, ${selectedMember.numero}` : ''} - ${selectedMember.cidade || ''}/${selectedMember.estado || ''}`
                    : 'Não informado no cadastro'}
                </div>
                <div>
                  <span className="text-slate-400">Forma Pgto: </span>
                  <strong>{getFormaDescontoLabel(selectedMember.formadesconto)}</strong>
                </div>
              </div>

              {selectedMember.vinculo && (
                <div className="text-[11px] pt-1 flex items-center gap-2">
                  <span className="text-slate-400">Vínculo Atual: </span>
                  <span className="font-semibold uppercase text-slate-700">
                    {selectedMember.vinculo}
                  </span>
                  {selectedMember.vinculo === 'funcionario' && (
                    <span className="text-emerald-600 font-medium">
                      (Já isento como funcionário)
                    </span>
                  )}
                  {selectedMember.vinculo === 'diretoria' && (
                    <span className="text-purple-600 font-medium">(Isento como diretoria)</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label
                  htmlFor="cpf"
                  className={`text-xs ${cpfError ? 'text-red-600 font-semibold' : 'text-slate-700'}`}
                >
                  CPF do Associado *
                </Label>
                <Input
                  id="cpf"
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => handleCpfInputChange(e.target.value)}
                  onBlur={handleCpfBlur}
                  maxLength={14}
                  required
                  disabled={isEditing}
                  className={`h-9 text-xs bg-white font-mono mt-1 ${
                    cpfError ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30' : ''
                  }`}
                />
                {cpfError && (
                  <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                    {cpfError}
                  </span>
                )}
              </div>
              <div className="flex items-end pb-1 text-xs text-slate-500">
                {checkingConflict ? (
                  <span className="flex items-center gap-1 text-teal-700 font-medium">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Verificando CPF...
                  </span>
                ) : (
                  <span>Digite 11 dígitos para formatação e validação automática.</span>
                )}
              </div>
            </div>
          )}

          {/* Alerta de Conflito de Funcionário Já Ativo */}
          {activeConflict && situacao === 'ativo' && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Associado já é funcionário ativo</p>
                <p className="text-[11px] text-red-800">
                  Este associado já possui um registro de funcionário com situação{' '}
                  <strong>Ativo</strong>
                  {activeConflict.cargo ? ` no cargo de "${activeConflict.cargo}"` : ''}. Não é
                  permitido duplicar o registro ativo.
                </p>
              </div>
            </div>
          )}

          {/* Alerta Informativo de Cargo na Diretoria */}
          {diretoriaCargoInfo.hasCargo && (
            <div className="rounded-lg border border-purple-200 bg-purple-50 p-3 text-xs text-purple-900 flex items-start gap-2">
              <Award className="h-4 w-4 text-purple-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Membro da Diretoria em Exercício</p>
                <p className="text-[11px] text-purple-800">
                  Este associado ocupa o cargo de <strong>{diretoriaCargoInfo.cargoLabel}</strong>{' '}
                  na Diretoria da SACCAMPEC. O cadastro de funcionário será vinculado normalmente.
                </p>
              </div>
            </div>
          )}

          {/* Seção 2: Dados do Funcionário (Cargo e Salário Opcionais) */}
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between">
              <span className="block text-xs font-bold uppercase tracking-wider text-[#0F3A4D]">
                2. Dados Funcionais
              </span>
              <span className="text-[11px] text-slate-400">
                (Cargo e salário podem ser editados depois)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="matricula" className="text-xs text-slate-700">
                  Matrícula Funcional (opcional)
                </Label>
                <Input
                  id="matricula"
                  placeholder="Ex: FUNC-0102"
                  value={matricula}
                  onChange={(e) => setMatricula(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
              </div>

              <div>
                <Label htmlFor="cargo" className="text-xs text-slate-700">
                  Cargo / Função (opcional)
                </Label>
                <Input
                  id="cargo"
                  placeholder="Ex: Assistente Administrativo, Zelador, Recepcionista"
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="salario" className="text-xs text-slate-700 flex items-center gap-1">
                  <DollarSign className="h-3 w-3 text-slate-400" />
                  Salário R$ (opcional)
                </Label>
                <Input
                  id="salario"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0,00"
                  value={salario}
                  onChange={(e) => setSalario(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
              </div>

              <div>
                <Label
                  htmlFor="dataAdmissao"
                  className="text-xs text-slate-700 flex items-center gap-1"
                >
                  <Calendar className="h-3 w-3 text-slate-400" />
                  Data de Admissão
                </Label>
                <Input
                  id="dataAdmissao"
                  type="date"
                  value={dataAdmissao}
                  onChange={(e) => setDataAdmissao(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
              </div>

              <div>
                <Label className="text-xs text-slate-700">Situação</Label>
                <Select
                  value={situacao}
                  onValueChange={(val) => setSituacao(val as SituacaoEmployee)}
                >
                  <SelectTrigger className="h-9 text-xs bg-white mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ativo">Ativo</SelectItem>
                    <SelectItem value="inativo">Inativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="observacoes" className="text-xs text-slate-700">
                Observações (opcional)
              </Label>
              <Textarea
                id="observacoes"
                placeholder="Anotações internas sobre o funcionário..."
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                rows={2}
                className="text-xs bg-white mt-1"
              />
            </div>

            {/* Checkbox de Atualização de Vínculo com Isenção */}
            {selectedMember?.vinculo !== 'funcionario' && (
              <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 mt-3">
                <div className="flex items-start space-x-2.5">
                  <Checkbox
                    id="atualizarVinculo"
                    checked={atualizarVinculo}
                    onCheckedChange={(checked) => setAtualizarVinculo(Boolean(checked))}
                    className="mt-0.5 data-[state=checked]:bg-[#2E9E6B] data-[state=checked]:border-[#2E9E6B]"
                  />
                  <div className="space-y-0.5">
                    <label
                      htmlFor="atualizarVinculo"
                      className="text-xs font-semibold text-[#0F3A4D] cursor-pointer"
                    >
                      Atualizar vínculo do associado para "Funcionário"
                    </label>
                    <p className="text-[11px] text-slate-600">
                      <strong>Isento de mensalidade automaticamente.</strong> Como todo funcionário
                      é associado isento (Categoria 10 FUNC CAMPEC), o associado terá seu vínculo
                      atualizado para "funcionario", garantindo a isenção de mensalidade no sistema.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-slate-100 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                isSubmitting ||
                (situacao === 'ativo' && !!activeConflict) ||
                (!!cpf && !isValidCpf(cpf))
              }
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Salvando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  {isEditing ? 'Salvar Alterações' : 'Cadastrar Funcionário'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
