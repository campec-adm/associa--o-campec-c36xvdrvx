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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import { CargoDiretoria, DiretoriaMember, Member } from '@/types/association'
import {
  CARGOS_DIRETORIA,
  getCargoLabel,
  createDiretoriaMember,
  updateDiretoriaMember,
  findMemberByCpf,
  searchMembersAutocomplete,
  checkActiveCargo,
  formatCpf,
  normalizeCpf,
} from '@/services/diretoria'
import { isValidCpf } from '@/lib/cpf'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import {
  Award,
  Briefcase,
  Loader2,
  CheckCircle2,
  Search,
  UserCheck,
  AlertCircle,
  Calendar,
} from 'lucide-react'

interface DiretoriaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  memberToEdit?: DiretoriaMember | null
  onSuccess: () => void
}

export const DiretoriaModal: React.FC<DiretoriaModalProps> = ({
  open,
  onOpenChange,
  memberToEdit,
  onSuccess,
}) => {
  const { toast } = useToast()
  const { user } = useAuth()
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Estados do formulário
  const [cpf, setCpf] = useState('')
  const [cargo, setCargo] = useState<CargoDiretoria>('presidente')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [atualizarVinculo, setAtualizarVinculo] = useState(true)
  const [cpfError, setCpfError] = useState<string | null>(null)

  // Estados da busca e autocomplete de associado
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Member[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const [checkingConflict, setCheckingConflict] = useState(false)
  const [activeConflict, setActiveConflict] = useState<DiretoriaMember | null>(null)
  const [isEmployeeInfo, setIsEmployeeInfo] = useState<{ isEmployee: boolean; cargo?: string }>({
    isEmployee: false,
  })

  const isEditing = !!memberToEdit

  // Reset ou preenchimento ao abrir
  useEffect(() => {
    setCpfError(null)
    if (open) {
      if (memberToEdit) {
        setCpf(memberToEdit.cpf ? formatCpf(memberToEdit.cpf) : '')
        setCargo(memberToEdit.cargo || 'presidente')
        setDataInicio(memberToEdit.data_inicio ? memberToEdit.data_inicio.slice(0, 10) : '')
        setDataFim(memberToEdit.data_fim ? memberToEdit.data_fim.slice(0, 10) : '')
        setAtualizarVinculo(false)
        setSelectedMember(memberToEdit.associado || null)
        setSearchQuery('')
        setSearchResults([])
        setActiveConflict(null)
        setIsEmployeeInfo({ isEmployee: false })

        // Se não tiver dados do associado enriquecido, busca
        if (!memberToEdit.associado && memberToEdit.cpf) {
          findMemberByCpf(memberToEdit.cpf).then((m) => {
            if (m) setSelectedMember(m)
          })
        }
      } else {
        const todayStr = new Date().toISOString().slice(0, 10)
        setCpf('')
        setCargo('presidente')
        setDataInicio(todayStr)
        setDataFim('')
        setAtualizarVinculo(true)
        setSelectedMember(null)
        setSearchQuery('')
        setSearchResults([])
        setActiveConflict(null)
        setIsEmployeeInfo({ isEmployee: false })
      }
    }
  }, [open, memberToEdit])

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

  // Verifica conflito de cargo ativo quando CPF muda
  useEffect(() => {
    if (!open) return
    const norm = normalizeCpf(cpf)
    if (!norm || norm.length !== 11) {
      setActiveConflict(null)
      return
    }

    setCheckingConflict(true)
    Promise.all([
      checkActiveCargo(norm, memberToEdit?.id),
      pb
        .collection('employees')
        .getFirstListItem(`member_cpf ~ '${norm}' && situacao = 'ativo'`)
        .catch(() => null),
    ])
      .then(([conflict, emp]) => {
        setActiveConflict(conflict)
        if (emp) {
          setIsEmployeeInfo({ isEmployee: true, cargo: emp.cargo || undefined })
        } else {
          setIsEmployeeInfo({ isEmployee: false })
        }
      })
      .catch((err) => console.error(err))
      .finally(() => setCheckingConflict(false))
  }, [cpf, open, memberToEdit])

  const handleSelectMember = (member: Member) => {
    setSelectedMember(member)
    if (member.cpf) {
      setCpf(formatCpf(member.cpf))
      setCpfError(null)
    }
    setSearchResults([])
    setSearchQuery('')
    // Se o associado já for diretoria ou funcionário, desmarca ou deixa informativo
    if (member.vinculo === 'diretoria' || member.vinculo === 'funcionario') {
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
          if (found.vinculo === 'diretoria' || found.vinculo === 'funcionario') {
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

    if (!cargo) {
      toast({
        title: 'Cargo obrigatório',
        description: 'Selecione o cargo que o membro ocupará na diretoria.',
        variant: 'destructive',
      })
      return
    }

    // Se não há data_fim (mandato vigente) e existe conflito de cargo ativo
    if ((!dataFim || dataFim.trim() === '') && activeConflict) {
      toast({
        title: 'Cargo simultâneo não permitido',
        description: `Este associado já ocupa o cargo de ${getCargoLabel(activeConflict.cargo)} em mandato vigente. Encerre o mandato anterior informando a Data Fim antes de cadastrar novo cargo.`,
        variant: 'destructive',
      })
      return
    }

    setIsSubmitting(true)

    try {
      const userName = user?.nome_completo || user?.name || user?.email || 'Sistema'

      if (isEditing && memberToEdit) {
        await updateDiretoriaMember(memberToEdit.id, {
          cpf: normCpf,
          cargo,
          data_inicio: dataInicio || undefined,
          data_fim: dataFim || undefined,
          registrado_por: userName,
        })

        toast({
          title: 'Mandato atualizado',
          description: 'Os dados do membro da diretoria foram salvos com sucesso.',
        })
      } else {
        await createDiretoriaMember(
          {
            cpf: normCpf,
            cargo,
            data_inicio: dataInicio || undefined,
            data_fim: dataFim || undefined,
            registrado_por: userName,
          },
          {
            atualizarVinculoAssociado: atualizarVinculo,
          },
        )

        toast({
          title: 'Membro registrado na Diretoria',
          description: `Associado incluído como ${getCargoLabel(cargo)} com sucesso.`,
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
            : 'Ocorreu um erro ao registrar o membro na diretoria.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[620px] overflow-hidden rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <Award className="h-6 w-6 text-[#2E9E6B]" />
            {isEditing ? 'Editar Membro da Diretoria' : 'Nomear Membro da Diretoria'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            {isEditing
              ? 'Altere o cargo ou o período de vigência do mandato deste membro da diretoria ou conselho.'
              : 'Selecione um associado da SACCAMPEC pelo CPF ou Nome e atribua seu cargo oficial na diretoria ou conselhos.'}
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
                <div className="text-[11px] pt-1">
                  <span className="text-slate-400">Vínculo Atual: </span>
                  <span className="font-semibold uppercase text-slate-700">
                    {selectedMember.vinculo}
                  </span>
                  {selectedMember.vinculo === 'diretoria' && (
                    <span className="ml-1.5 text-emerald-600 font-medium">(Já isento)</span>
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

          {/* Alerta de Conflito de Cargo Vigente */}
          {activeConflict && (!dataFim || dataFim.trim() === '') && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Associado já possui cargo ativo na Diretoria</p>
                <p className="text-[11px] text-amber-800">
                  Atualmente ocupa o cargo de{' '}
                  <strong className="uppercase">{getCargoLabel(activeConflict.cargo)}</strong>{' '}
                  {activeConflict.data_inicio
                    ? `desde ${new Date(activeConflict.data_inicio).toLocaleDateString('pt-BR')}`
                    : ''}
                  . Um associado não pode ocupar dois cargos ao mesmo tempo com mandato em vigor.
                  Para prosseguir, defina a <strong>Data Fim</strong> do mandato atual antes.
                </p>
              </div>
            </div>
          )}

          {/* Alerta Informativo se o Associado for Funcionário */}
          {isEmployeeInfo.isEmployee && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 flex items-start gap-2">
              <Briefcase className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Associado é Funcionário da Entidade</p>
                <p className="text-[11px] text-blue-800">
                  Este associado está cadastrado no quadro de funcionários
                  {isEmployeeInfo.cargo ? ` com a função de "${isEmployeeInfo.cargo}"` : ''}. Como
                  todo funcionário é sócio da entidade, a vinculação a cargo na diretoria é
                  permitida.
                </p>
              </div>
            </div>
          )}

          {/* Seção 2: Cargo e Mandato */}
          <div className="space-y-3 border-t border-slate-100 pt-3">
            <span className="block text-xs font-bold uppercase tracking-wider text-[#0F3A4D]">
              2. Cargo e Vigência do Mandato
            </span>

            <div>
              <Label className="text-xs text-slate-700">Cargo Oficial *</Label>
              <Select value={cargo} onValueChange={(val) => setCargo(val as CargoDiretoria)}>
                <SelectTrigger className="h-9 text-xs bg-white mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Diretoria Executiva
                  </div>
                  {CARGOS_DIRETORIA.filter((c) => c.ordem <= 4).map((c) => (
                    <SelectItem key={c.cargo} value={c.cargo}>
                      <span className="font-semibold">{c.label}</span>
                      <span className="text-slate-400 text-[11px] ml-2">({c.descricao})</span>
                    </SelectItem>
                  ))}
                  <div className="px-2 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-t border-slate-100 mt-1">
                    Conselhos
                  </div>
                  {CARGOS_DIRETORIA.filter((c) => c.ordem > 4).map((c) => (
                    <SelectItem key={c.cargo} value={c.cargo}>
                      <span className="font-semibold">{c.label}</span>
                      <span className="text-slate-400 text-[11px] ml-2">({c.descricao})</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label
                  htmlFor="dataInicio"
                  className="text-xs text-slate-700 flex items-center gap-1"
                >
                  <Calendar className="h-3 w-3 text-slate-400" />
                  Início do Mandato
                </Label>
                <Input
                  id="dataInicio"
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
              </div>

              <div>
                <Label htmlFor="dataFim" className="text-xs text-slate-700 flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-400" />
                  Fim do Mandato (opcional)
                </Label>
                <Input
                  id="dataFim"
                  type="date"
                  value={dataFim}
                  onChange={(e) => setDataFim(e.target.value)}
                  className="h-9 text-xs bg-white mt-1"
                />
                <span className="text-[10px] text-slate-400">
                  Em branco = Mandato atual / em exercício
                </span>
              </div>
            </div>

            {/* Checkbox de Atualização de Vínculo */}
            {!isEditing && selectedMember?.vinculo !== 'diretoria' && (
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
                      Atualizar vínculo do associado para "Diretoria"
                    </label>
                    <p className="text-[11px] text-slate-600">
                      <strong>Isento de mensalidade automaticamente.</strong> O associado terá o
                      campo <em>vinculo</em> alterado para "diretoria", aplicando as regras de
                      isenção no sistema.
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
                (!!activeConflict && (!dataFim || dataFim.trim() === '')) ||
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
                  {isEditing ? 'Salvar Alterações' : 'Confirmar Nomeação'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
