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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { Dependent, Member } from '@/types/association'
import { createDependent, updateDependent } from '@/services/dependents'
import { getAllMembersSimple } from '@/services/members'
import { normalizeCpf, isValidCpf, formatCpf, normalizeName, normalizeControle } from '@/lib/cpf'
import pb from '@/lib/pocketbase/client'
import { SITUACOES_DEPENDENTE, GRAUS_PARENTESCO } from '@/lib/constants/dependents'
import { Users, Loader2, CheckCircle2 } from 'lucide-react'

interface DependentModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  dependentToEdit?: Dependent | null
  fixedTitularCpf?: string
  fixedTitularNome?: string
  onSuccess: () => void
}

export const DependentModal: React.FC<DependentModalProps> = ({
  open,
  onOpenChange,
  dependentToEdit,
  fixedTitularCpf,
  fixedTitularNome,
  onSuccess,
}) => {
  const { toast } = useToast()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [membersList, setMembersList] = useState<Member[]>([])

  // Formulário
  const [controle, setControle] = useState<string>('')
  const [cpfTitular, setCpfTitular] = useState<string>('')
  const [selectedTitularId, setSelectedTitularId] = useState<string>('')
  const [cpfDep, setCpfDep] = useState<string>('')
  const [nome, setNome] = useState<string>('')
  const [grauParentesco, setGrauParentesco] = useState<string>('F')
  const [situacao, setSituacao] = useState<string>('D')
  const [email, setEmail] = useState<string>('')
  const [telefone, setTelefone] = useState<string>('')
  const [cpfTitularError, setCpfTitularError] = useState<string | null>(null)
  const [cpfDepError, setCpfDepError] = useState<string | null>(null)

  // Carrega lista resumida de membros para autocomplete do titular se não tiver CPF fixo
  useEffect(() => {
    if (open && !fixedTitularCpf) {
      getAllMembersSimple()
        .then((m) => setMembersList(m))
        .catch((err) =>
          console.warn('Não foi possível carregar associados para seleção rápida:', err),
        )
    }
  }, [open, fixedTitularCpf])

  useEffect(() => {
    setCpfTitularError(null)
    setCpfDepError(null)
    if (open) {
      if (dependentToEdit) {
        setControle(dependentToEdit.controle !== undefined ? String(dependentToEdit.controle) : '')
        setCpfTitular(
          dependentToEdit.cpf_titular
            ? formatCpf(dependentToEdit.cpf_titular)
            : fixedTitularCpf
              ? formatCpf(fixedTitularCpf)
              : '',
        )
        setCpfDep(dependentToEdit.cpf_dep ? formatCpf(dependentToEdit.cpf_dep) : '')
        setNome(dependentToEdit.nome || '')
        setGrauParentesco(dependentToEdit.grau_parentesco || 'F')
        setSituacao(dependentToEdit.situacao || 'D')
        setEmail(dependentToEdit.email || '')
        setTelefone(dependentToEdit.telefone || '')
      } else {
        setControle('')
        setCpfTitular(fixedTitularCpf ? formatCpf(fixedTitularCpf) : '')
        setCpfDep('')
        setNome('')
        setGrauParentesco('F')
        setSituacao('D')
        setEmail('')
        setTelefone('')
      }
      setSelectedTitularId('')
    }
  }, [open, dependentToEdit, fixedTitularCpf])

  // Manipulador de digitação do CPF do Titular
  const handleCpfTitularChange = (value: string) => {
    const formatted = formatCpf(value)
    setCpfTitular(formatted)
    const clean = normalizeCpf(value)
    if (!clean) {
      setCpfTitularError('CPF do titular é obrigatório.')
    } else if (clean.length === 11) {
      if (!isValidCpf(clean)) {
        setCpfTitularError('CPF do titular inválido.')
      } else {
        setCpfTitularError(null)
      }
    } else {
      setCpfTitularError('Informe os 11 dígitos do CPF.')
    }
  }

  // Manipulador de digitação do CPF do Dependente (opcional, mas se preenchido deve ser válido)
  const handleCpfDepChange = (value: string) => {
    const formatted = formatCpf(value)
    setCpfDep(formatted)
    const clean = normalizeCpf(value)
    if (!clean) {
      setCpfDepError(null)
    } else if (clean.length === 11) {
      if (!isValidCpf(clean)) {
        setCpfDepError('CPF do dependente inválido.')
      } else {
        setCpfDepError(null)
      }
    } else {
      setCpfDepError('Informe os 11 dígitos do CPF ou deixe em branco.')
    }
  }

  // Quando seleciona um associado no dropdown de titulares
  const handleSelectTitular = (memberId: string) => {
    setSelectedTitularId(memberId)
    const m = membersList.find((item) => item.id === memberId)
    if (m?.cpf) {
      setCpfTitular(formatCpf(m.cpf))
      setCpfTitularError(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!nome.trim()) {
      toast({
        title: 'Campo obrigatório',
        description: 'Informe o nome completo do dependente/beneficiário.',
        variant: 'destructive',
      })
      return
    }

    const cleanedTitularCpf = normalizeCpf(cpfTitular)
    if (!cleanedTitularCpf) {
      setCpfTitularError('Informe o CPF do associado titular.')
      toast({
        title: 'Campo obrigatório',
        description: 'Informe o CPF do associado titular vinculado.',
        variant: 'destructive',
      })
      return
    }

    if (!isValidCpf(cleanedTitularCpf)) {
      setCpfTitularError('CPF do titular inválido.')
      toast({
        title: 'CPF inválido',
        description: 'O CPF do titular vinculado é inválido.',
        variant: 'destructive',
      })
      return
    }

    const cleanDepCpf = normalizeCpf(cpfDep)
    if (cleanDepCpf && !isValidCpf(cleanDepCpf)) {
      setCpfDepError('CPF do dependente inválido.')
      toast({
        title: 'CPF inválido',
        description:
          'O CPF do dependente é inválido (dígitos verificadores incorretos ou repetidos).',
        variant: 'destructive',
      })
      return
    }
    const normDepName = normalizeName(nome)
    const cleanControle = normalizeControle(controle)

    setIsSubmitting(true)

    try {
      // Checar duplicidade para dependente: mesmo titular + mesmo nome (+ cpf_dep quando houver)
      const existingDeps = await pb.collection('dependents').getFullList<Dependent>({
        filter: `cpf_titular = '${cleanedTitularCpf}'`,
      })

      const duplicate = existingDeps.find((d) => {
        if (dependentToEdit && d.id === dependentToEdit.id) return false
        const dNameNorm = normalizeName(d.nome)
        const dDepCpfNorm = normalizeCpf(d.cpf_dep)

        // Se ambos têm CPF do dependente, confere por CPF do dependente
        if (cleanDepCpf && dDepCpfNorm) {
          if (cleanDepCpf === dDepCpfNorm) return true
        }

        // Se o nome normalizado for igual:
        if (dNameNorm === normDepName) {
          // Se não houver divergência explícita de CPF
          if (!cleanDepCpf || !dDepCpfNorm || cleanDepCpf === dDepCpfNorm) {
            return true
          }
        }
        return false
      })

      if (duplicate) {
        toast({
          title: 'Dependente já cadastrado',
          description: `Já existe o dependente "${duplicate.nome}" vinculado a este titular (CPF titular: ${cleanedTitularCpf}).`,
          variant: 'destructive',
        })
        setIsSubmitting(false)
        return
      }

      const payload: Partial<Dependent> = {
        controle: cleanControle,
        cpf_titular: cleanedTitularCpf,
        cpf_dep: cleanDepCpf,
        nome: nome.trim().toUpperCase(),
        grau_parentesco: (grauParentesco || 'O') as Dependent['grau_parentesco'],
        situacao: (situacao || 'D') as Dependent['situacao'],
        email: email.trim(),
        telefone: telefone.trim(),
      }

      if (dependentToEdit) {
        await updateDependent(dependentToEdit.id, payload)
        toast({
          title: 'Registro atualizado',
          description: 'Os dados do dependente/beneficiário foram salvos com sucesso.',
        })
      } else {
        await createDependent(payload)
        toast({
          title: 'Cadastro realizado',
          description: 'Dependente/beneficiário incluído com sucesso.',
        })
      }
      onOpenChange(false)
      onSuccess()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha ao gravar no banco de dados.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const isEditing = !!dependentToEdit

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[620px] overflow-hidden rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold text-[#0F3A4D]">
            <Users className="h-6 w-6 text-[#2E9E6B]" />
            {isEditing ? 'Editar Dependente / Beneficiário' : 'Novo Dependente / Beneficiário'}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-600">
            Preencha os dados do dependente vinculado ao CPF do associado titular.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Seção 1: Titular Vinculado */}
          <div className="rounded-lg border border-teal-100 bg-teal-50/50 p-3 space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] block">
              Associado Titular Vinculado
            </span>

            {fixedTitularCpf ? (
              <div className="text-xs text-slate-700">
                <span>Titular: </span>
                <strong className="text-[#0F3A4D]">
                  {fixedTitularNome || 'Associado Atual'}
                </strong>{' '}
                &bull; CPF:{' '}
                <span className="font-mono font-medium">{formatCpf(fixedTitularCpf)}</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <Label
                    htmlFor="cpfTitular"
                    className={`text-xs ${cpfTitularError ? 'text-red-600 font-semibold' : 'text-slate-700'}`}
                  >
                    CPF do Titular *
                  </Label>
                  <Input
                    id="cpfTitular"
                    placeholder="000.000.000-00"
                    value={cpfTitular}
                    onChange={(e) => handleCpfTitularChange(e.target.value)}
                    maxLength={14}
                    required
                    className={`h-8 text-xs bg-white font-mono mt-1 ${
                      cpfTitularError
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {cpfTitularError && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {cpfTitularError}
                    </span>
                  )}
                </div>

                {membersList.length > 0 && (
                  <div>
                    <Label className="text-xs text-slate-700">Ou selecionar associado:</Label>
                    <Select value={selectedTitularId} onValueChange={handleSelectTitular}>
                      <SelectTrigger className="h-8 text-xs bg-white mt-1">
                        <SelectValue placeholder="Buscar associado..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-56">
                        {membersList.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.nome} ({m.cpf ? formatCpf(m.cpf) : 'sem CPF'})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Seção 2: Dados do Dependente */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-3">
              <Label htmlFor="nome" className="text-xs text-slate-700">
                Nome Completo *
              </Label>
              <Input
                id="nome"
                placeholder="Nome do dependente ou beneficiário"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                className="h-8 text-xs bg-white uppercase mt-1"
              />
            </div>

            <div>
              <Label
                htmlFor="cpfDep"
                className={`text-xs ${cpfDepError ? 'text-red-600 font-semibold' : 'text-slate-700'}`}
              >
                CPF do Dependente
              </Label>
              <Input
                id="cpfDep"
                placeholder="000.000.000-00 (se houver)"
                value={cpfDep}
                onChange={(e) => handleCpfDepChange(e.target.value)}
                maxLength={14}
                className={`h-8 text-xs bg-white font-mono mt-1 ${
                  cpfDepError ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30' : ''
                }`}
              />
              {cpfDepError && (
                <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                  {cpfDepError}
                </span>
              )}
            </div>

            <div>
              <Label className="text-xs text-slate-700">Situação *</Label>
              <Select value={situacao} onValueChange={setSituacao}>
                <SelectTrigger className="h-8 text-xs bg-white mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SITUACOES_DEPENDENTE.map((s) => (
                    <SelectItem key={s.codigo} value={s.codigo}>
                      <span className="font-semibold">{s.codigo}</span> - {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs text-slate-700">Grau de Parentesco *</Label>
              <Select value={grauParentesco} onValueChange={setGrauParentesco}>
                <SelectTrigger className="h-8 text-xs bg-white mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GRAUS_PARENTESCO.map((g) => (
                    <SelectItem key={g.codigo} value={g.codigo}>
                      <span className="font-semibold">{g.codigo}</span> - {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="telefone" className="text-xs text-slate-700">
                Telefone
              </Label>
              <Input
                id="telefone"
                placeholder="(11) 99999-9999"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="h-8 text-xs bg-white mt-1"
              />
            </div>

            <div className="md:col-span-2">
              <Label htmlFor="email" className="text-xs text-slate-700">
                E-mail
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="email@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-8 text-xs bg-white mt-1"
              />
            </div>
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
                (!!cpfTitular && !isValidCpf(cpfTitular)) ||
                (!!cpfDep && !isValidCpf(cpfDep))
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
                  {isEditing ? 'Salvar Alterações' : 'Cadastrar'}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
