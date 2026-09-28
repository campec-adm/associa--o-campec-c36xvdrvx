import React, { useState, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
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
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { createMember, updateMember } from '@/services/members'
import { Member, VinculoType, PerfilType } from '@/types/association'
import { useAuth } from '@/contexts/AuthContext'
import { UserCheck, ShieldAlert, Loader2 } from 'lucide-react'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { FORMAS_DESCONTO } from '@/lib/constants/paymentMethods'
import { normalizeCpf, isValidCpf, formatCpf, normalizeControle } from '@/lib/cpf'
import { fetchAddressByCep, normalizeCep, formatCep } from '@/services/viacep'
import { getAllExclusionReasons } from '@/services/exclusionReasons'
import { ExclusionReason } from '@/types/association'
import pb from '@/lib/pocketbase/client'

interface MemberModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  memberToEdit?: Member | null
  onSuccess: () => void
}

export const MemberModal: React.FC<MemberModalProps> = ({
  open,
  onOpenChange,
  memberToEdit,
  onSuccess,
}) => {
  const { toast } = useToast()
  const { user, perfil: currentPerfil } = useAuth()
  const isAdmin = currentPerfil === 'admin' || user?.perfil === 'admin'
  const [loading, setLoading] = useState(false)
  const [loadingCep, setLoadingCep] = useState(false)
  const [cepError, setCepError] = useState<string | null>(null)
  const [cpfError, setCpfError] = useState<string | null>(null)
  const [exclusionReasonsList, setExclusionReasonsList] = useState<ExclusionReason[]>([])
  const [addressErrors, setAddressErrors] = useState<{
    cep?: string
    endereco?: string
    numero?: string
    bairro?: string
    cidade?: string
    estado?: string
  }>({})

  const [formData, setFormData] = useState<Partial<Member>>({
    nome: '',
    cpf: '',
    controle: undefined,
    categoria: 1,
    dtanasc: '',
    endereco: '',
    numero: '',
    bairro: '',
    compl: '',
    cidade: 'São Paulo',
    estado: 'SP',
    cep: '',
    telefone: '',
    email: '',
    formadesconto: 1,
    banco: '',
    agencia: '',
    dgagen: '',
    conta: '',
    dgconta: '',
    valormensal: 85.0,
    adesao: new Date().toISOString().substring(0, 10),
    direito_seguro: 'S',
    vinculo: 'associado',
    usuario_sistema: false,
    perfil: undefined,
  })

  useEffect(() => {
    setCpfError(null)
    setCepError(null)
    setAddressErrors({})
    // Carregar lista de motivos de exclusão
    getAllExclusionReasons().then((reasons) => {
      setExclusionReasonsList(reasons)
    })

    if (memberToEdit) {
      setFormData({
        ...memberToEdit,
        cpf: memberToEdit.cpf ? formatCpf(memberToEdit.cpf) : '',
        cep: memberToEdit.cep ? formatCep(memberToEdit.cep) : '',
        dtanasc: memberToEdit.dtanasc ? memberToEdit.dtanasc.substring(0, 10) : '',
        adesao: memberToEdit.adesao ? memberToEdit.adesao.substring(0, 10) : '',
        data_exclusao: memberToEdit.data_exclusao
          ? memberToEdit.data_exclusao.substring(0, 10)
          : '',
      })
    } else {
      setFormData({
        nome: '',
        cpf: '',
        controle: undefined,
        categoria: 1,
        dtanasc: '',
        endereco: '',
        numero: '',
        bairro: '',
        compl: '',
        cidade: 'São Paulo',
        estado: 'SP',
        cep: '',
        telefone: '',
        email: '',
        formadesconto: 1,
        banco: '',
        agencia: '',
        dgagen: '',
        conta: '',
        dgconta: '',
        valormensal: 85.0,
        adesao: new Date().toISOString().substring(0, 10),
        direito_seguro: 'S',
        vinculo: 'associado',
        usuario_sistema: false,
        perfil: undefined,
        motivo_exclusao: '',
        data_exclusao: '',
      })
    }
  }, [memberToEdit, open])

  // Limpa erro de um campo de endereço ao alterar
  const clearAddressError = (
    field: 'cep' | 'endereco' | 'numero' | 'bairro' | 'cidade' | 'estado',
  ) => {
    setAddressErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  // Busca CEP via ViaCEP
  const handleCepInputChange = async (value: string) => {
    const formatted = formatCep(value)
    handleChange('cep', formatted)
    setCepError(null)
    clearAddressError('cep')

    const raw = normalizeCep(value)
    if (raw.length === 8) {
      setLoadingCep(true)
      try {
        const data = await fetchAddressByCep(raw)
        if (data) {
          setFormData((prev) => ({
            ...prev,
            cep: formatted,
            endereco: data.logradouro || prev.endereco || '',
            bairro: data.bairro || prev.bairro || '',
            cidade: data.localidade || prev.cidade || '',
            estado: data.uf ? data.uf.toUpperCase() : prev.estado || '',
          }))
          // Limpa erros dos campos preenchidos automaticamente pelo ViaCEP
          setAddressErrors((prev) => {
            const next = { ...prev }
            delete next.cep
            if (data.logradouro) delete next.endereco
            if (data.bairro) delete next.bairro
            if (data.localidade) delete next.cidade
            if (data.uf) delete next.estado
            return next
          })
        } else {
          setCepError('CEP não encontrado. Preencha o endereço manualmente.')
        }
      } catch {
        setCepError('Erro ao consultar CEP. Preencha o endereço manualmente.')
      } finally {
        setLoadingCep(false)
      }
    }
  }

  // Manipulador de digitação do CPF com formatação automática e validação
  const handleCpfInputChange = (value: string) => {
    const formatted = formatCpf(value)
    handleChange('cpf', formatted)
    const clean = normalizeCpf(value)
    if (!clean) {
      setCpfError('O CPF do associado é obrigatório.')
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

  const isIsento = formData.vinculo === 'funcionario' || formData.vinculo === 'diretoria'

  const handleChange = (field: keyof Member, value: unknown) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: value }
      // Se for isento, zera mensalidade
      if (field === 'vinculo' && (value === 'funcionario' || value === 'diretoria')) {
        next.valormensal = 0
      } else if (
        field === 'vinculo' &&
        value === 'associado' &&
        (!prev.valormensal || prev.valormensal === 0)
      ) {
        next.valormensal = 85.0
      }
      return next
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.nome?.trim()) {
      toast({
        title: 'Campo obrigatório',
        description: 'O nome do associado é obrigatório.',
        variant: 'destructive',
      })
      return
    }

    const cleanCpf = normalizeCpf(formData.cpf)
    if (!cleanCpf) {
      setCpfError('O CPF do associado é obrigatório.')
      toast({
        title: 'CPF obrigatório',
        description: 'O CPF do associado é obrigatório.',
        variant: 'destructive',
      })
      return
    }

    if (!isValidCpf(cleanCpf)) {
      setCpfError('CPF inválido. Verifique os dígitos e tente novamente.')
      toast({
        title: 'CPF inválido',
        description: 'O CPF digitado é inválido (dígitos verificadores incorretos ou repetidos).',
        variant: 'destructive',
      })
      return
    }

    if (isAdmin && formData.usuario_sistema && !formData.perfil) {
      toast({
        title: 'Perfil obrigatório',
        description: 'Quando "Usuário do Sistema" for Sim, o campo Perfil deve ser selecionado.',
        variant: 'destructive',
      })
      return
    }

    // Validação dos campos obrigatórios de endereço: CEP, Endereço, Número, Bairro, Cidade, Estado (Compl. permanece opcional)
    const newAddressErrors: {
      cep?: string
      endereco?: string
      numero?: string
      bairro?: string
      cidade?: string
      estado?: string
    } = {}

    const cleanCep = normalizeCep(formData.cep || '')
    if (!cleanCep) {
      newAddressErrors.cep = 'Informe o CEP'
    } else if (cleanCep.length !== 8) {
      newAddressErrors.cep = 'CEP deve ter 8 dígitos'
    }

    if (!formData.endereco?.trim()) {
      newAddressErrors.endereco = 'Informe o logradouro / endereço'
    }

    if (!formData.numero?.trim()) {
      newAddressErrors.numero = 'Informe o número'
    }

    if (!formData.bairro?.trim()) {
      newAddressErrors.bairro = 'Informe o bairro'
    }

    if (!formData.cidade?.trim()) {
      newAddressErrors.cidade = 'Informe a cidade'
    }

    if (!formData.estado?.trim()) {
      newAddressErrors.estado = 'Informe a UF'
    } else if (formData.estado.trim().length !== 2) {
      newAddressErrors.estado = 'UF deve ter 2 letras'
    }

    if (Object.keys(newAddressErrors).length > 0) {
      setAddressErrors(newAddressErrors)
      const firstError =
        newAddressErrors.cep ||
        newAddressErrors.numero ||
        newAddressErrors.endereco ||
        newAddressErrors.bairro ||
        newAddressErrors.cidade ||
        newAddressErrors.estado
      toast({
        title: 'Endereço incompleto',
        description: `Preencha todos os campos obrigatórios de endereço. ${firstError ? `(${firstError})` : ''}`,
        variant: 'destructive',
      })
      return
    }

    const cleanControle = normalizeControle(formData.controle)

    setLoading(true)
    try {
      // Checar duplicidade de CPF ou Controle ao criar ou alterar
      if (cleanCpf) {
        const cpfFilter = memberToEdit
          ? `cpf = '${cleanCpf}' && id != '${memberToEdit.id}'`
          : `cpf = '${cleanCpf}'`
        const existingCpf = await pb
          .collection('members')
          .getList<Member>(1, 1, { filter: cpfFilter })
        if (existingCpf.totalItems > 0) {
          toast({
            title: 'CPF já cadastrado',
            description: `Este CPF já está associado a outro registro: "${existingCpf.items[0].nome}".`,
            variant: 'destructive',
          })
          setLoading(false)
          return
        }
      }

      if (cleanControle) {
        const controleFilter = memberToEdit
          ? `controle = ${cleanControle} && id != '${memberToEdit.id}'`
          : `controle = ${cleanControle}`
        const existingCtrl = await pb
          .collection('members')
          .getList<Member>(1, 1, { filter: controleFilter })
        if (existingCtrl.totalItems > 0) {
          toast({
            title: 'Código de controle já cadastrado',
            description: `O código de controle ${cleanControle} já pertence a: "${existingCtrl.items[0].nome}".`,
            variant: 'destructive',
          })
          setLoading(false)
          return
        }
      }

      const currentUserName = user?.nome_completo || user?.name || user?.email || 'Sistema'

      const payload: Partial<Member> = {
        ...formData,
        cpf: cleanCpf,
        controle: cleanControle,
        valormensal: isIsento ? 0 : Number(formData.valormensal) || 0,
        categoria: formData.categoria ? Number(formData.categoria) : 1,
        formadesconto: formData.formadesconto ? Number(formData.formadesconto) : 1,
        dtanasc: formData.dtanasc ? `${formData.dtanasc} 00:00:00.000Z` : undefined,
        adesao: formData.adesao ? `${formData.adesao} 00:00:00.000Z` : undefined,
        motivo_exclusao: formData.motivo_exclusao?.trim() || '',
        data_exclusao: formData.data_exclusao ? `${formData.data_exclusao} 00:00:00.000Z` : '',
      }

      // Se o usuário logado NÃO for admin, preserva os valores originais ou desativa por segurança
      if (!isAdmin) {
        if (memberToEdit) {
          payload.usuario_sistema = memberToEdit.usuario_sistema ?? false
          payload.perfil = memberToEdit.perfil
        } else {
          payload.usuario_sistema = false
          payload.perfil = undefined
        }
      }

      if (memberToEdit) {
        payload.usuario_alteracao = currentUserName
        payload.data_alteracao = new Date().toISOString()
        await updateMember(memberToEdit.id, payload)
        toast({ title: 'Sucesso', description: 'Associado atualizado com sucesso!' })
      } else {
        payload.usuario_inclusao = currentUserName
        payload.data_inclusao = new Date().toISOString()
        await createMember(payload)
        toast({ title: 'Sucesso', description: 'Novo associado cadastrado com sucesso!' })
      }

      onSuccess()
      onOpenChange(false)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha ao processar operação',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[760px] max-h-[90vh] overflow-y-auto rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-[#0F3A4D]">
            {memberToEdit ? 'Editar Associado' : 'Novo Associado'}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 py-2">
          {/* Seção 1: Identificação Principal */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] border-b pb-1 mb-3">
              1. Identificação
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Label className="text-xs font-medium">Nome Completo *</Label>
                <Input
                  required
                  value={formData.nome || ''}
                  onChange={(e) => handleChange('nome', e.target.value)}
                  placeholder="Nome do associado"
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label
                  className={`text-xs font-medium ${cpfError ? 'text-red-600 font-semibold' : ''}`}
                >
                  CPF *
                </Label>
                <Input
                  required
                  value={formData.cpf || ''}
                  onChange={(e) => handleCpfInputChange(e.target.value)}
                  placeholder="000.000.000-00"
                  className={`h-9 text-xs font-mono ${
                    cpfError ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30' : ''
                  }`}
                  maxLength={14}
                />
                {cpfError && (
                  <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                    {cpfError}
                  </span>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium">Categoria</Label>
                <Select
                  value={
                    formData.categoria !== undefined && formData.categoria !== null
                      ? String(formData.categoria)
                      : '1'
                  }
                  onValueChange={(val) => handleChange('categoria', Number(val))}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue placeholder="Selecione a categoria" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {CATEGORIAS_OFICIAIS.map((cat) => (
                      <SelectItem key={cat.numero} value={String(cat.numero)}>
                        {cat.numero}. {cat.label}
                      </SelectItem>
                    ))}
                    {formData.categoria &&
                      !CATEGORIAS_OFICIAIS.some((c) => c.numero === formData.categoria) && (
                        <SelectItem value={String(formData.categoria)}>
                          {formData.categoria} - Categoria {formData.categoria}
                        </SelectItem>
                      )}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium">Data de Nascimento</Label>
                <Input
                  type="date"
                  value={formData.dtanasc || ''}
                  onChange={(e) => handleChange('dtanasc', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Seção 2: Vínculo & Regras de Mensalidade */}
          <div className="rounded-lg bg-teal-50/50 p-3.5 border border-teal-200/60">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] mb-3 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-[#2E9E6B]" />
              2. Vínculo Associativo & Regras de Cobrança
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-medium">Vínculo com a Associação</Label>
                <Select
                  value={formData.vinculo || 'associado'}
                  onValueChange={(val) => handleChange('vinculo', val as VinculoType)}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="associado">Associado Padrão</SelectItem>
                    <SelectItem value="funcionario">Funcionário (Isento)</SelectItem>
                    <SelectItem value="diretoria">Diretoria (Isento)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium">
                  Valor Mensal (R$)
                  {isIsento && (
                    <span className="ml-1 text-[11px] font-bold text-[#2E9E6B]">(ISENTO)</span>
                  )}
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  disabled={isIsento}
                  value={isIsento ? 0 : (formData.valormensal ?? 85.0)}
                  onChange={(e) => handleChange('valormensal', parseFloat(e.target.value) || 0)}
                  className="h-9 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Data de Adesão</Label>
                <Input
                  type="date"
                  value={formData.adesao || ''}
                  onChange={(e) => handleChange('adesao', e.target.value)}
                  className="h-9 text-xs bg-white"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Direito a Seguro?</Label>
                <Select
                  value={formData.direito_seguro || 'S'}
                  onValueChange={(val) => handleChange('direito_seguro', val)}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="S">Sim (S)</SelectItem>
                    <SelectItem value="N">Não (N)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {isAdmin && (
                <>
                  <div className="flex flex-col justify-end">
                    <div className="flex items-center gap-2">
                      <Switch
                        id="user-sys"
                        checked={formData.usuario_sistema || false}
                        onCheckedChange={(checked) => handleChange('usuario_sistema', checked)}
                      />
                      <Label htmlFor="user-sys" className="text-xs font-medium cursor-pointer">
                        Acesso ao Sistema?
                      </Label>
                    </div>
                  </div>

                  <div>
                    <Label className="text-xs font-medium">
                      Perfil no Sistema
                      {formData.usuario_sistema && <span className="text-red-500">*</span>}
                    </Label>
                    <Select
                      disabled={!formData.usuario_sistema}
                      value={formData.perfil || 'none'}
                      onValueChange={(val) =>
                        handleChange('perfil', val === 'none' ? undefined : (val as PerfilType))
                      }
                    >
                      <SelectTrigger className="h-9 text-xs bg-white disabled:bg-slate-100">
                        <SelectValue placeholder="Selecione o perfil" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Nenhum</SelectItem>
                        <SelectItem value="atendente">Atendente</SelectItem>
                        <SelectItem value="analista">Analista</SelectItem>
                        <SelectItem value="admin">Administrador</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Seção 3: Contato & Endereço */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] border-b pb-1 mb-3">
              3. Contato & Endereço
            </h4>

            {/* Contato */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
              <div>
                <Label className="text-xs font-medium">Telefone / WhatsApp</Label>
                <Input
                  value={formData.telefone || ''}
                  onChange={(e) => handleChange('telefone', e.target.value)}
                  placeholder="Ex: (11) 98765-4321"
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">E-mail</Label>
                <Input
                  type="email"
                  value={formData.email || ''}
                  onChange={(e) => handleChange('email', e.target.value)}
                  placeholder="email@exemplo.com"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Endereço com CEP no topo */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  Endereço Residencial
                </span>
                <span className="text-[11px] text-slate-500">
                  Digite o CEP para autocompletar logradouro, bairro, cidade e estado.
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <Label
                    className={`text-xs font-medium flex items-center gap-1.5 ${
                      addressErrors.cep ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    CEP *
                    {loadingCep && (
                      <span className="text-[11px] text-teal-600 font-normal flex items-center gap-1">
                        <Loader2 className="h-3 w-3 animate-spin" /> Buscando no ViaCEP...
                      </span>
                    )}
                  </Label>
                  <Input
                    required
                    value={formData.cep || ''}
                    onChange={(e) => handleCepInputChange(e.target.value)}
                    placeholder="00000-000"
                    maxLength={9}
                    className={`h-9 text-xs font-mono bg-white ${
                      addressErrors.cep
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : cepError
                          ? 'border-amber-500 focus-visible:ring-amber-400'
                          : ''
                    }`}
                  />
                  {addressErrors.cep ? (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.cep}
                    </span>
                  ) : cepError ? (
                    <span className="text-[11px] text-amber-700 font-medium block mt-0.5">
                      {cepError}
                    </span>
                  ) : null}
                </div>

                <div className="sm:col-span-2">
                  <Label
                    className={`text-xs font-medium ${
                      addressErrors.numero ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    Número *
                  </Label>
                  <Input
                    required
                    value={formData.numero || ''}
                    onChange={(e) => {
                      handleChange('numero', e.target.value)
                      clearAddressError('numero')
                    }}
                    placeholder="123 ou S/N"
                    className={`h-9 text-xs bg-white ${
                      addressErrors.numero
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {addressErrors.numero && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.numero}
                    </span>
                  )}
                </div>

                <div className="sm:col-span-3">
                  <Label
                    className={`text-xs font-medium ${
                      addressErrors.endereco ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    Logradouro / Endereço *
                  </Label>
                  <Input
                    required
                    value={formData.endereco || ''}
                    onChange={(e) => {
                      handleChange('endereco', e.target.value)
                      clearAddressError('endereco')
                    }}
                    placeholder="Rua, Avenida, etc."
                    className={`h-9 text-xs bg-white ${
                      addressErrors.endereco
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {addressErrors.endereco && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.endereco}
                    </span>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium text-slate-600">
                    Complemento{' '}
                    <span className="text-[10px] text-slate-400 font-normal">(opcional)</span>
                  </Label>
                  <Input
                    value={formData.compl || ''}
                    onChange={(e) => handleChange('compl', e.target.value)}
                    placeholder="Apto, Bloco"
                    className="h-9 text-xs bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <Label
                    className={`text-xs font-medium ${
                      addressErrors.bairro ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    Bairro *
                  </Label>
                  <Input
                    required
                    value={formData.bairro || ''}
                    onChange={(e) => {
                      handleChange('bairro', e.target.value)
                      clearAddressError('bairro')
                    }}
                    placeholder="Bairro"
                    className={`h-9 text-xs bg-white ${
                      addressErrors.bairro
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {addressErrors.bairro && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.bairro}
                    </span>
                  )}
                </div>

                <div>
                  <Label
                    className={`text-xs font-medium ${
                      addressErrors.cidade ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    Cidade *
                  </Label>
                  <Input
                    required
                    value={formData.cidade || ''}
                    onChange={(e) => {
                      handleChange('cidade', e.target.value)
                      clearAddressError('cidade')
                    }}
                    placeholder="Cidade"
                    className={`h-9 text-xs bg-white ${
                      addressErrors.cidade
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {addressErrors.cidade && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.cidade}
                    </span>
                  )}
                </div>

                <div>
                  <Label
                    className={`text-xs font-medium ${
                      addressErrors.estado ? 'text-red-600 font-semibold' : ''
                    }`}
                  >
                    Estado (UF) *
                  </Label>
                  <Input
                    required
                    value={formData.estado || ''}
                    onChange={(e) => {
                      handleChange('estado', e.target.value.toUpperCase())
                      clearAddressError('estado')
                    }}
                    placeholder="SP"
                    maxLength={2}
                    className={`h-9 text-xs bg-white uppercase font-mono ${
                      addressErrors.estado
                        ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                        : ''
                    }`}
                  />
                  {addressErrors.estado && (
                    <span className="text-[11px] text-red-600 font-medium block mt-0.5">
                      {addressErrors.estado}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Seção 4: Dados Bancários & Consignação */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] border-b pb-1 mb-3">
              4. Dados Bancários & Desconto
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <div className="col-span-2 sm:col-span-2">
                <Label className="text-xs font-medium">Forma de Desconto</Label>
                <Select
                  value={
                    formData.formadesconto !== undefined && formData.formadesconto !== null
                      ? String(formData.formadesconto)
                      : '1'
                  }
                  onValueChange={(val) => handleChange('formadesconto', Number(val))}
                >
                  <SelectTrigger className="h-9 text-xs bg-white">
                    <SelectValue placeholder="Selecione a forma de desconto" />
                  </SelectTrigger>
                  <SelectContent>
                    {FORMAS_DESCONTO.map((f) => (
                      <SelectItem key={f.codigo} value={String(f.codigo)}>
                        {f.codigo} - {f.label}
                      </SelectItem>
                    ))}
                    {formData.formadesconto &&
                      !FORMAS_DESCONTO.some((f) => f.codigo === formData.formadesconto) && (
                        <SelectItem value={String(formData.formadesconto)}>
                          {formData.formadesconto} - Outro ({formData.formadesconto})
                        </SelectItem>
                      )}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium">Banco</Label>
                <Input
                  value={formData.banco || ''}
                  onChange={(e) => handleChange('banco', e.target.value)}
                  placeholder="001"
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Agência</Label>
                <Input
                  value={formData.agencia || ''}
                  onChange={(e) => handleChange('agencia', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Díg. Agência</Label>
                <Input
                  value={formData.dgagen || ''}
                  onChange={(e) => handleChange('dgagen', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Conta</Label>
                <Input
                  value={formData.conta || ''}
                  onChange={(e) => handleChange('conta', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-medium">Díg. Conta</Label>
                <Input
                  value={formData.dgconta || ''}
                  onChange={(e) => handleChange('dgconta', e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Seção 5: Situação do Associado (Exclusão) */}
          <div className="rounded-lg bg-rose-50/40 p-3.5 border border-rose-200/60">
            <h4 className="text-xs font-bold uppercase tracking-wider text-rose-900 mb-2 flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              5. Situação Cadastral (Exclusão)
            </h4>
            <p className="text-[11px] text-slate-500 mb-3">
              Preencha os campos abaixo caso o associado esteja excluído ou desvinculado do quadro
              associativo.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-medium text-slate-700">Motivo da Exclusão</Label>
                <Select
                  value={formData.motivo_exclusao || 'none'}
                  onValueChange={(val) =>
                    handleChange('motivo_exclusao', val === 'none' ? '' : val)
                  }
                >
                  <SelectTrigger className="h-9 text-xs bg-white border-rose-200">
                    <SelectValue placeholder="Selecione o motivo de exclusão (ou Ativo)" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="none">-- Nenhum (Associado Ativo) --</SelectItem>
                    {exclusionReasonsList.map((r) => (
                      <SelectItem key={r.id} value={r.descricao}>
                        {r.codigo} - {r.descricao}
                      </SelectItem>
                    ))}
                    {/* Se o associado já tinha um motivo gravado que não esteja na tabela */}
                    {formData.motivo_exclusao &&
                      !exclusionReasonsList.some(
                        (r) => r.descricao === formData.motivo_exclusao,
                      ) && (
                        <SelectItem value={formData.motivo_exclusao}>
                          {formData.motivo_exclusao}
                        </SelectItem>
                      )}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Data da Exclusão</Label>
                <Input
                  type="date"
                  value={formData.data_exclusao || ''}
                  onChange={(e) => handleChange('data_exclusao', e.target.value)}
                  className="h-9 text-xs bg-white border-rose-200"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="border-t border-slate-100 pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={loading || loadingCep || (!!formData.cpf && !isValidCpf(formData.cpf))}
              className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]"
            >
              {loading ? 'Salvando...' : memberToEdit ? 'Atualizar Associado' : 'Salvar Cadastro'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
