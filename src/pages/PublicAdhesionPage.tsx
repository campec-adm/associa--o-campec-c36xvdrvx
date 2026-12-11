import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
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
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  ShieldCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Send,
  Loader2,
  UserCheck,
  FileCheck2,
  CreditCard,
  Building,
  Info,
  Calendar,
  Lock,
  RefreshCw,
  Sparkles,
} from 'lucide-react'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import { CATEGORIAS_OFICIAIS } from '@/lib/constants/categories'
import { FORMAS_DESCONTO } from '@/lib/constants/paymentMethods'
import { formatarDataNascimento } from '@/lib/dataNascimento'
import { AdhesionDependentItem } from '@/types/association'
import { calculateAge, evaluateStatutoryCompliance } from '@/lib/constants/dependents'
import { checkCpfAdhesion, submitAdhesionRequest } from '@/services/adhesions'
import { SignatureCanvas } from '@/components/SignatureCanvas'
import { DocumentPhotoUpload } from '@/components/DocumentPhotoUpload'
import { DependentListManager } from '@/components/DependentListManager'
import { PhotoCaptureGuide } from '@/components/PhotoCaptureGuide'
import { fetchAddressByCep, formatCep, normalizeCep } from '@/services/viacep'

export default function PublicAdhesionPage() {
  const [searchParams] = useSearchParams()
  // Estado da etapa de consulta de CPF (1º campo da ficha)
  const [cpfInput, setCpfInput] = useState('')
  const [checkingCpf, setCheckingCpf] = useState(false)
  const [cpfChecked, setCpfChecked] = useState(false)
  const [cpfError, setCpfError] = useState<string | null>(null)
  const lastCheckedCpfRef = useRef<string>('')

  // Mensagem amigável de solicitação pendente
  const [pendingNotice, setPendingNotice] = useState<{
    message: string
    created?: string
    requestId?: string
  } | null>(null)

  // Modo da ficha: 'adesao' ou 'recadastramento'
  const [modo, setModo] = useState<'adesao' | 'recadastramento'>('adesao')
  // Origem dos dados recuperados: 'members' | 'excluidos' | 'novo'
  const [origemCadastro, setOrigemCadastro] = useState<'members' | 'excluidos' | 'novo'>('novo')
  // Direito ao seguro gravado previamente (para associados existentes em Atualização Cadastral)
  const [direitoSeguroGravado, setDireitoSeguroGravado] = useState<string | null>(null)

  // Dados Pessoais do Titular
  const [nome, setNome] = useState('')
  const [dtanasc, setDtanasc] = useState('')
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [categoria, setCategoria] = useState<number>(6) // Padrão: 6 - CIVIL

  // Endereço
  const [cep, setCep] = useState('')
  const [endereco, setEndereco] = useState('')
  const [numero, setNumero] = useState('')
  const [compl, setCompl] = useState('')
  const [bairro, setBairro] = useState('')
  const [cidade, setCidade] = useState('')
  const [estado, setEstado] = useState('SP')
  const [loadingCep, setLoadingCep] = useState(false)
  const [cepError, setCepError] = useState<string | null>(null)
  const [addressErrors, setAddressErrors] = useState<{
    cep?: string
    endereco?: string
    numero?: string
    bairro?: string
    cidade?: string
    estado?: string
  }>({})

  // Forma de Pagamento e Dados Bancários
  const [formadesconto, setFormadesconto] = useState<number>(3) // Padrão: 3 - Boleto
  const [banco, setBanco] = useState('')
  const [agencia, setAgencia] = useState('')
  const [dgagen, setDgagen] = useState('')
  const [conta, setConta] = useState('')
  const [dgconta, setDgconta] = useState('')

  // Dependentes
  const [dependents, setDependents] = useState<AdhesionDependentItem[]>([])

  // Validação de Identidade (Arquivos e Assinatura)
  const [assinaturaBlob, setAssinaturaBlob] = useState<Blob | null>(null)
  const [documentoFoto, setDocumentoFoto] = useState<File | null>(null)
  const [selfieDocumento, setSelfieDocumento] = useState<File | null>(null)

  // Declarações obrigatórias
  const [declaraMaior70, setDeclaraMaior70] = useState(false)
  const [declaraEstatuto, setDeclaraEstatuto] = useState(false)

  // Diálogo modal de ciência obrigatória para maiores de 70 anos
  const [openModalCiencia70, setOpenModalCiencia70] = useState(false)
  const [birthDateError, setBirthDateError] = useState<string | null>(null)

  // Estado de envio e conclusão
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitSuccess, setSubmitSuccess] = useState<boolean>(false)
  const [submitProtocol, setSubmitProtocol] = useState<string>('')
  const [generalError, setGeneralError] = useState<string | null>(null)

  // Cálculo da idade a partir da dtanasc (anos completos na data de hoje)
  const idadeCalculada = useMemo(() => {
    if (!dtanasc) return null
    // Evitar desvios de timezone interpretando yyyy-mm-dd
    const parts = dtanasc.split('-').map(Number)
    if (parts.length !== 3 || parts.some(isNaN)) return null
    const [year, month, day] = parts
    const today = new Date()
    let age = today.getFullYear() - year
    const currentMonth = today.getMonth() + 1
    const currentDay = today.getDate()
    if (currentMonth < month || (currentMonth === month && currentDay < day)) {
      age--
    }
    return age >= 0 ? age : null
  }, [dtanasc])

  const isMaiorDe70 = idadeCalculada !== null && idadeCalculada >= 70

  // Regra definitiva de Direito ao Seguro na Adesão:
  // Se idade < 70 anos -> 'Sim' ('S')
  // Se idade >= 70 anos -> 'Não' ('N')
  const direitoSeguroAdesao = useMemo(() => {
    if (idadeCalculada === null) return 'S' // Padrão antes do cálculo
    return idadeCalculada < 70 ? 'S' : 'N'
  }, [idadeCalculada])

  // Limpa erro de campo de endereço individual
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

  // Consulta de endereço pelo CEP via ViaCEP
  const handleCepChange = async (value: string) => {
    const formatted = formatCep(value)
    setCep(formatted)
    setCepError(null)
    clearAddressError('cep')
    const raw = normalizeCep(value)
    if (raw.length === 8) {
      setLoadingCep(true)
      try {
        const data = await fetchAddressByCep(raw)
        if (data) {
          if (data.logradouro) {
            setEndereco(data.logradouro)
            clearAddressError('endereco')
          }
          if (data.bairro) {
            setBairro(data.bairro)
            clearAddressError('bairro')
          }
          if (data.localidade) {
            setCidade(data.localidade)
            clearAddressError('cidade')
          }
          if (data.uf) {
            setEstado(data.uf.toUpperCase())
            clearAddressError('estado')
          }
        } else {
          setCepError('CEP não encontrado. Por favor, preencha o endereço manualmente.')
        }
      } catch {
        setCepError('Erro ao consultar CEP. Preencha manualmente.')
      } finally {
        setLoadingCep(false)
      }
    }
  }

  // Executa a busca real de CPF (usada pelo onChange aos 11 dígitos, onBlur ou botão)
  const executeCpfSearch = useCallback(
    async (rawCpf: string, force = false) => {
      const clean = normalizeCpf(rawCpf)
      if (!clean) {
        setCpfError(null)
        setCpfChecked(false)
        lastCheckedCpfRef.current = ''
        return
      }

      if (clean.length < 11) {
        setCpfError('Informe os 11 dígitos do CPF.')
        setCpfChecked(false)
        return
      }

      if (!isValidCpf(clean)) {
        setCpfError('CPF inválido. Verifique os dígitos digitados.')
        setCpfChecked(false)
        return
      }

      // Evita requisição repetida se já foi verificado e não foi forçado
      if (!force && lastCheckedCpfRef.current === clean && cpfChecked) {
        return
      }

      setCpfError(null)
      setPendingNotice(null)
      setCheckingCpf(true)
      lastCheckedCpfRef.current = clean

      try {
        const res = await checkCpfAdhesion(clean)

        if (res.status === 'pending_analysis') {
          setPendingNotice({
            message:
              res.message ||
              'Já existe uma ficha cadastral enviada com este CPF aguardando análise pela diretoria.',
            created: res.created,
            requestId: res.requestId,
          })
          setCpfChecked(false)
          return
        }

        if (res.status === 'existing_member' && res.member) {
          setModo('recadastramento')
          setOrigemCadastro('members')
          const m = res.member
          setNome(m.nome || '')
          setDtanasc(m.dtanasc ? m.dtanasc.split('T')[0] : '')
          setTelefone(m.telefone || '')
          setEmail(m.email || '')
          setCategoria(m.categoria || 6)
          setCep(m.cep || '')
          setEndereco(m.endereco || '')
          setNumero(m.numero || '')
          setCompl(m.compl || '')
          setBairro(m.bairro || '')
          setCidade(m.cidade || '')
          setEstado(m.estado || 'SP')
          setFormadesconto(m.formadesconto || 3)
          setBanco(m.banco || '')
          setAgencia(m.agencia || '')
          setDgagen(m.dgagen || '')
          setConta(m.conta || '')
          setDgconta(m.dgconta || '')
          setDireitoSeguroGravado(m.direito_seguro || 'S')
          setDeclaraMaior70(false)

          if (res.dependents && res.dependents.length > 0) {
            setDependents(res.dependents)
          } else {
            setDependents([])
          }
        } else if (res.status === 'excluded_member' && res.member) {
          // Encontrado em excluidos: carregar os dados cadastrais mas abrir como NOVA ADESÃO com a regra dos 70 anos
          setModo('adesao')
          setOrigemCadastro('excluidos')
          setDireitoSeguroGravado(null)
          const m = res.member
          setNome(m.nome || '')
          setDtanasc(m.dtanasc ? m.dtanasc.split('T')[0] : '')
          setBirthDateError(null)
          setDeclaraMaior70(false)
          setTelefone(m.telefone || '')
          setEmail(m.email || '')
          setCategoria(m.categoria || 6)
          setCep(m.cep || '')
          setEndereco(m.endereco || '')
          setNumero(m.numero || '')
          setCompl(m.compl || '')
          setBairro(m.bairro || '')
          setCidade(m.cidade || '')
          setEstado(m.estado || 'SP')
          setFormadesconto(m.formadesconto || 3)
          setBanco(m.banco || '')
          setAgencia(m.agencia || '')
          setDgagen(m.dgagen || '')
          setConta(m.conta || '')
          setDgconta(m.dgconta || '')
          setDependents([])

          // Testar idade de 70 anos para o excluído
          if (m.dtanasc) {
            const parts = m.dtanasc.split('T')[0].split('-').map(Number)
            if (parts.length === 3 && !parts.some(isNaN)) {
              const [year, month, day] = parts
              const today = new Date()
              let age = today.getFullYear() - year
              const currentMonth = today.getMonth() + 1
              const currentDay = today.getDate()
              if (currentMonth < month || (currentMonth === month && currentDay < day)) {
                age--
              }
              if (age >= 70) {
                setOpenModalCiencia70(true)
              }
            }
          }
        } else {
          // CPF não encontrado: nova candidatura limpa
          setModo('adesao')
          setOrigemCadastro('novo')
          setDireitoSeguroGravado(null)
          setNome('')
          setDtanasc('')
          setBirthDateError(null)
          setDeclaraMaior70(false)
          setTelefone('')
          setEmail('')
          setCategoria(6)
          setCep('')
          setEndereco('')
          setNumero('')
          setCompl('')
          setBairro('')
          setCidade('')
          setEstado('SP')
          setFormadesconto(3)
          setBanco('')
          setAgencia('')
          setDgagen('')
          setConta('')
          setDgconta('')
          setDependents([])
        }

        setCpfChecked(true)
      } catch (err: any) {
        setCpfError(
          err?.message || 'Erro ao consultar o CPF. Verifique sua conexão e tente novamente.',
        )
        setCpfChecked(false)
      } finally {
        setCheckingCpf(false)
      }
    },
    [cpfChecked],
  )

  // Manipulador de digitação do CPF com busca automática ao completar 11 dígitos
  const handleCpfChange = (value: string) => {
    const clean = normalizeCpf(value)
    setCpfInput(clean)
    setPendingNotice(null)

    // Se o usuário alterou o CPF, resetar status de checagem prévia
    if (clean !== lastCheckedCpfRef.current) {
      if (cpfChecked) setCpfChecked(false)
      if (cpfError) setCpfError(null)
    }

    // Disparo automático ao completar exatamente 11 dígitos válidos
    if (clean.length === 11) {
      if (isValidCpf(clean)) {
        setCpfError(null)
        executeCpfSearch(clean)
      } else {
        setCpfError('CPF inválido. Verifique os dígitos informados.')
      }
    }
  }

  // Manipulador onBlur: dispara a busca se tiver 11 dígitos e ainda não foi verificado
  const handleCpfBlur = () => {
    const clean = normalizeCpf(cpfInput)
    if (!clean) {
      setCpfError(null)
      return
    }
    if (clean.length === 11) {
      if (isValidCpf(clean)) {
        if (clean !== lastCheckedCpfRef.current || !cpfChecked) {
          executeCpfSearch(clean)
        }
      } else {
        setCpfError('CPF inválido. Verifique os dígitos e tente novamente.')
      }
    } else {
      setCpfError('Informe os 11 dígitos do CPF.')
    }
  }

  // Consulta manual ao pressionar o botão ou Enter
  const handleCheckCpf = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    const clean = normalizeCpf(cpfInput)
    if (!clean) {
      setCpfError('Por favor, informe o CPF do titular.')
      return
    }
    executeCpfSearch(clean, true)
  }

  // Carrega automaticamente CPF vindo via query param (?cpf=...)
  useEffect(() => {
    const paramCpf = searchParams.get('cpf')
    if (paramCpf) {
      const clean = normalizeCpf(paramCpf)
      if (clean && clean.length === 11 && isValidCpf(clean)) {
        setCpfInput(clean)
        executeCpfSearch(clean, true)
      }
    }
  }, [searchParams, executeCpfSearch])

  // Manipulador de mudança na data de nascimento
  const handleDtanascChange = (value: string) => {
    setDtanasc(value)
    setBirthDateError(null)
    // Se mudou a data, recalcular se abre modal de 70 anos
    if (value) {
      const parts = value.split('-').map(Number)
      if (parts.length === 3 && !parts.some(isNaN)) {
        const [year, month, day] = parts
        const today = new Date()
        let age = today.getFullYear() - year
        const currentMonth = today.getMonth() + 1
        const currentDay = today.getDate()
        if (currentMonth < month || (currentMonth === month && currentDay < day)) {
          age--
        }
        if (modo === 'adesao' && age >= 70 && !declaraMaior70) {
          // Abre modal de ciência obrigatório de imediato para clareza
          setOpenModalCiencia70(true)
        }
      }
    } else {
      setDeclaraMaior70(false)
    }
  }

  // Envio final da ficha de adesão
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setGeneralError(null)
    setBirthDateError(null)

    // Validações obrigatórias
    if (!isValidCpf(cpfInput)) {
      setGeneralError('O CPF do titular é inválido.')
      return
    }

    if (!nome.trim()) {
      setGeneralError('Informe seu nome completo.')
      return
    }

    if (!dtanasc) {
      const errorMsg = 'A data de nascimento é obrigatória para a adesão.'
      setBirthDateError(errorMsg)
      setGeneralError(errorMsg)
      return
    }

    // Se idade >= 70 anos em nova adesão, verificar obrigatoriedade da confirmação de ciência no diálogo
    if (modo === 'adesao' && isMaiorDe70 && !declaraMaior70) {
      setOpenModalCiencia70(true)
      setGeneralError(
        'Adesão bloqueada: É obrigatório declarar ciência de que associados com 70 anos ou mais não possuem direito ao seguro.',
      )
      return
    }

    // Validação dos campos obrigatórios de endereço: CEP, Endereço, Número, Bairro, Cidade e Estado (Complemento permanece opcional)
    const newAddressErrors: {
      cep?: string
      endereco?: string
      numero?: string
      bairro?: string
      cidade?: string
      estado?: string
    } = {}

    const cleanCep = normalizeCep(cep)
    if (!cleanCep) {
      newAddressErrors.cep = 'Informe o CEP (campo obrigatório).'
    } else if (cleanCep.length !== 8) {
      newAddressErrors.cep = 'Informe um CEP válido com 8 dígitos.'
    }

    if (!endereco.trim()) {
      newAddressErrors.endereco = 'Informe o logradouro / endereço residencial (campo obrigatório).'
    }

    if (!numero.trim()) {
      newAddressErrors.numero = 'Informe o número do endereço (campo obrigatório).'
    }

    if (!bairro.trim()) {
      newAddressErrors.bairro = 'Informe o bairro (campo obrigatório).'
    }

    if (!cidade.trim()) {
      newAddressErrors.cidade = 'Informe a cidade (campo obrigatório).'
    }

    if (!estado.trim()) {
      newAddressErrors.estado = 'Informe o estado/UF (campo obrigatório).'
    } else if (estado.trim().length !== 2) {
      newAddressErrors.estado = 'Informe uma UF válida com 2 letras.'
    }

    if (Object.keys(newAddressErrors).length > 0) {
      setAddressErrors(newAddressErrors)
      const firstErrorMessage =
        newAddressErrors.cep ||
        newAddressErrors.endereco ||
        newAddressErrors.numero ||
        newAddressErrors.bairro ||
        newAddressErrors.cidade ||
        newAddressErrors.estado
      setGeneralError(
        firstErrorMessage ||
          'Preencha todos os campos obrigatórios do endereço residencial (CEP, Endereço, Número, Bairro, Cidade e Estado).',
      )
      return
    }

    // Validar dependentes informados (nome, data de nascimento obrigatória, CPF e regra estatutária)
    for (let i = 0; i < dependents.length; i++) {
      const dep = dependents[i]
      const depNome = dep.nome?.trim() || `Dependente #${i + 1}`

      if (!dep.nome || !dep.nome.trim()) {
        setGeneralError(`Informe o nome completo do dependente #${i + 1}.`)
        return
      }

      const birth = dep.data_nascimento || dep.dtanasc
      if (!birth || !birth.trim()) {
        setGeneralError(
          `A data de nascimento é obrigatória para o dependente #${i + 1} (${depNome}). Ela é necessária para verificação da regra estatutária.`,
        )
        return
      }

      if (dep.cpf_dep && !isValidCpf(dep.cpf_dep)) {
        setGeneralError(`O CPF do dependente #${i + 1} (${depNome}) é inválido.`)
        return
      }

      // Regra estatutária:
      // Se for dependente (situação D ou C):
      // - Filho(a) DEVE ter idade menor que 18 anos
      const compliance = evaluateStatutoryCompliance(dep.grau_parentesco, birth, dep.situacao)

      if (compliance.status === 'filho_maior') {
        setGeneralError(
          `Bloqueio estatutário no dependente #${i + 1} (${depNome}): Filho(a) dependente somente menor de 18 anos (idade calculada: ${compliance.age} anos).`,
        )
        return
      }

      if (compliance.status === 'grau_invalido') {
        setGeneralError(
          `Atenção no dependente #${i + 1} (${depNome}): O estatuto define dependente exclusivamente como cônjuge/companheiro(a) ou filho(a) menor de 18 anos. Para outros parentescos, altere a situação para "Beneficiário (B)" ou regularize o cadastro.`,
        )
        return
      }
    }

    if (!telefone.trim()) {
      setGeneralError('Informe seu telefone de contato.')
      return
    }

    if (formadesconto === 2) {
      if (!banco.trim() || !agencia.trim() || !conta.trim()) {
        setGeneralError(
          'Para a opção de Débito em Conta, preencha os dados bancários completos (Banco, Agência e Conta).',
        )
        return
      }
    }

    if (modo === 'adesao' && isMaiorDe70 && !declaraMaior70) {
      setOpenModalCiencia70(true)
      setGeneralError(
        'Adesão bloqueada: É obrigatório declarar ciência no diálogo de que associados com 70 anos ou mais não possuem direito ao seguro.',
      )
      return
    }

    if (!declaraEstatuto) {
      setGeneralError(
        'É obrigatório declarar conhecimento e concordância com o Estatuto Social e Regimento Interno.',
      )
      return
    }

    if (!assinaturaBlob) {
      setGeneralError('Por favor, assine virtualmente no campo indicado antes de enviar.')
      return
    }

    if (!documentoFoto) {
      setGeneralError('Por favor, tire a foto do seu documento oficial (RG ou CNH) com a câmera.')
      return
    }

    if (!selfieDocumento) {
      setGeneralError(
        'Por favor, tire a foto do titular segurando o documento de identidade com a câmera.',
      )
      return
    }

    setIsSubmitting(true)
    try {
      const created = await submitAdhesionRequest({
        modo,
        cpf: cpfInput,
        nome,
        dtanasc: dtanasc ? `${dtanasc} 00:00:00.000Z` : undefined,
        telefone,
        email,
        categoria,
        endereco,
        numero,
        compl,
        bairro,
        cidade,
        estado,
        cep,
        formadesconto,
        banco: formadesconto === 2 ? banco : '',
        agencia: formadesconto === 2 ? agencia : '',
        dgagen: formadesconto === 2 ? dgagen : '',
        conta: formadesconto === 2 ? conta : '',
        dgconta: formadesconto === 2 ? dgconta : '',
        dependentes: dependents,
        declaracao_maior_70: modo === 'adesao' ? declaraMaior70 : false,
        declaracao_estatuto: declaraEstatuto,
        direito_seguro: modo === 'adesao' ? direitoSeguroAdesao : direitoSeguroGravado || undefined,
        assinaturaFile: assinaturaBlob,
        documentoFotoFile: documentoFoto,
        selfieDocumentoFile: selfieDocumento,
      })

      setSubmitProtocol(created.id)
      setSubmitSuccess(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err: any) {
      setGeneralError(
        err?.message ||
          'Ocorreu uma falha ao enviar sua ficha. Por favor, verifique os campos e tente novamente.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const currentDateString = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })

  // Tela de sucesso final
  if (submitSuccess) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] py-12 px-4 flex items-center justify-center">
        <Card className="max-w-xl w-full border-slate-200 shadow-lg bg-white text-center p-6 sm:p-8 space-y-6">
          <div className="flex flex-col items-center gap-2">
            <img
              src="/logo-campec.png"
              alt="Logo CAMPEC"
              className="h-16 w-auto object-contain mx-auto"
            />
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-bold text-slate-800">Ficha Enviada com Sucesso!</h2>
            <p className="text-sm text-slate-600">
              Sua solicitação de{' '}
              <strong className="text-teal-700">
                {modo === 'adesao'
                  ? origemCadastro === 'excluidos'
                    ? 'Nova Adesão (Ex-associado)'
                    : 'Nova Adesão'
                  : 'Atualização Cadastral'}
              </strong>{' '}
              foi recebida e encaminhada para a fila de aprovação da diretoria da CAMPEC.
            </p>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 text-left space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Protocolo da Solicitação:</span>
              <span className="font-mono font-bold text-slate-800">{submitProtocol}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Candidato / Associado:</span>
              <span className="font-semibold text-slate-800">{nome.toUpperCase()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">CPF:</span>
              <span className="font-semibold text-slate-800">{formatCpf(cpfInput)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Data de Envio:</span>
              <span className="text-slate-800">{currentDateString}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Dependentes Inclusos:</span>
              <span className="text-slate-800 font-semibold">{dependents.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Status Atual:</span>
              <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px]">
                Aguardando Aprovação Interna
              </Badge>
            </div>
          </div>

          <div className="text-xs text-slate-500 leading-relaxed border-t border-slate-200 pt-4">
            Após a análise e conferência dos documentos pela nossa equipe, o cadastro será efetivado
            no sistema. Em caso de dúvidas, entre em contato com nossa secretaria.
          </div>

          <Button
            onClick={() => {
              setSubmitSuccess(false)
              setCpfChecked(false)
              setCpfInput('')
            }}
            variant="outline"
            className="w-full"
          >
            Preencher outra ficha
          </Button>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA]">
      {/* Top Header Público */}
      <header className="border-b border-teal-900/60 bg-[#0F3A4D] text-white py-4 px-4 sm:px-8 shadow-md">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-12 w-auto bg-white rounded-lg p-1 shadow flex items-center justify-center border border-teal-500/30">
              <img
                src="/logo-campec.png"
                alt="CAMPEC - Associação dos Policiais Militares"
                className="h-10 w-auto object-contain"
              />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white leading-tight">
                CAMPEC &bull; Adesões e Atualização Cadastral
              </h1>
              <p className="text-xs text-teal-200/90 font-medium">
                Associação dos Policiais Militares &bull; Ficha Oficial Online
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-teal-100 bg-teal-950/40 px-3 py-1.5 rounded-full border border-teal-600/30">
            <ShieldCheck className="h-4 w-4 text-[#2E9E6B]" />
            <span>Ambiente Seguro &bull; Secretaria Online</span>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Bloco 1: Primeiro campo do formulário — CPF do Titular em destaque com busca automática */}
        <Card className="border-2 border-teal-600/30 shadow-md bg-white overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-[#0F3A4D] via-teal-600 to-[#E07B39]" />
          <CardHeader className="pb-3 bg-gradient-to-b from-teal-50/50 to-transparent">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <CardTitle className="text-base sm:text-lg text-slate-800 flex items-center gap-2">
                <Search className="h-5 w-5 text-teal-700 shrink-0" />
                <span>1º Campo Obrigatório &bull; CPF do Titular</span>
              </CardTitle>
              <span className="inline-flex items-center gap-1.5 text-xs text-teal-800 bg-teal-100/70 border border-teal-200 px-2.5 py-1 rounded-full font-medium w-fit">
                <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                Busca automática ao digitar 11 dígitos
              </span>
            </div>
            <CardDescription className="text-xs text-slate-600 leading-relaxed">
              O CPF é o <strong>primeiro dado a ser digitado</strong>. Ao completar os 11 dígitos ou
              sair do campo, nosso sistema consulta automaticamente a base para carregar seus dados
              (se já associado) ou liberar a ficha de nova adesão.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 pb-5 space-y-4">
            <form onSubmit={handleCheckCpf} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1 max-w-md space-y-1">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="cpf-titular-adhesion"
                      className="text-xs font-bold text-slate-800 flex items-center gap-1"
                    >
                      CPF do Titular <span className="text-red-500">*</span>
                    </Label>
                    {checkingCpf && (
                      <span className="text-[11px] text-teal-700 font-semibold flex items-center gap-1 animate-pulse">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600" />
                        Consultando base de dados...
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="cpf-titular-adhesion"
                      type="text"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      value={formatCpf(cpfInput)}
                      onChange={(e) => handleCpfChange(e.target.value)}
                      onBlur={handleCpfBlur}
                      maxLength={14}
                      autoFocus
                      className={`h-11 text-base font-semibold tracking-wide pr-10 transition-colors ${
                        cpfError
                          ? 'border-red-500 bg-red-50/40 text-red-900 focus-visible:ring-red-400'
                          : cpfChecked
                            ? 'border-emerald-500 bg-emerald-50/20 text-slate-900 focus-visible:ring-emerald-400'
                            : 'border-slate-300 bg-slate-50 focus:bg-white focus-visible:ring-teal-500'
                      }`}
                      disabled={checkingCpf}
                      required
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                      {checkingCpf ? (
                        <Loader2 className="h-5 w-5 animate-spin text-teal-600" />
                      ) : cpfChecked ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      ) : cpfError ? (
                        <AlertTriangle className="h-5 w-5 text-red-500" />
                      ) : (
                        <Search className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-500 block">
                    Digite apenas números ou cole com pontuação. A validação é imediata.
                  </span>
                </div>

                <div className="flex gap-2">
                  <Button
                    type="submit"
                    disabled={checkingCpf || normalizeCpf(cpfInput).length < 11}
                    className="h-11 bg-[#0F3A4D] hover:bg-teal-900 text-white font-semibold gap-2 px-5 shadow-sm"
                  >
                    {checkingCpf ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Consultando...</span>
                      </>
                    ) : (
                      <>
                        <Search className="h-4 w-4" />
                        <span>{cpfChecked ? 'Reconsultar' : 'Consultar CPF'}</span>
                      </>
                    )}
                  </Button>

                  {cpfChecked && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setCpfInput('')
                        setCpfChecked(false)
                        setCpfError(null)
                        setPendingNotice(null)
                        lastCheckedCpfRef.current = ''
                      }}
                      className="h-11 px-3 text-xs text-slate-600 hover:text-slate-900"
                      title="Digitar outro CPF"
                    >
                      <RefreshCw className="h-4 w-4 mr-1" />
                      Trocar CPF
                    </Button>
                  )}
                </div>
              </div>

              {/* Mensagem de Erro de CPF */}
              {cpfError && (
                <div className="flex items-start gap-2.5 rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  <div>
                    <span className="font-semibold block">Atenção ao CPF:</span>
                    <span>{cpfError}</span>
                  </div>
                </div>
              )}

              {/* Mensagem de Ficha Já em Análise */}
              {pendingNotice && (
                <div className="rounded-lg bg-amber-50 border border-amber-300 p-4 space-y-2 shadow-sm">
                  <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
                    <Clock className="h-5 w-5 text-amber-600 shrink-0" />
                    Solicitação já enviada e em análise pela diretoria
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed font-medium">
                    {pendingNotice.message}
                  </p>
                  {pendingNotice.created && (
                    <p className="text-[11px] text-amber-700 pt-1 border-t border-amber-200/60">
                      Enviada em:{' '}
                      <strong>{new Date(pendingNotice.created).toLocaleString('pt-BR')}</strong>{' '}
                      &bull; Protocolo:{' '}
                      <code className="bg-amber-100 px-1 py-0.5 rounded text-[11px] font-mono">
                        {pendingNotice.requestId}
                      </code>
                    </p>
                  )}
                  <p className="text-[11px] text-amber-700">
                    Aguarde a análise da diretoria ou entre em contato com a secretaria da
                    associação se precisar retificar algum dado antes da aprovação.
                  </p>
                </div>
              )}

              {/* Feedback pós-consulta com direcionamento de fluxo */}
              {cpfChecked && (
                <div
                  className={`flex items-start gap-3 rounded-lg p-3.5 text-xs border shadow-sm ${
                    modo === 'recadastramento'
                      ? 'bg-teal-50 border-teal-200 text-teal-900'
                      : origemCadastro === 'excluidos'
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <CheckCircle2
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      modo === 'recadastramento'
                        ? 'text-teal-700'
                        : origemCadastro === 'excluidos'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  />
                  <div className="space-y-1">
                    {modo === 'recadastramento' ? (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong className="text-sm text-teal-950">
                            Associado ativo localizado no sistema!
                          </strong>
                          <Badge className="bg-teal-700 text-white text-[10px] uppercase font-bold">
                            Modo: Atualização Cadastral
                          </Badge>
                        </div>
                        <p className="leading-relaxed">
                          Seus dados cadastrais foram pré-carregados automaticamente abaixo para
                          conferência e atualização.{' '}
                          <strong>
                            Seu direito adquirido ao seguro de vida é preservado integralmente
                          </strong>{' '}
                          (sem aplicação de nova regra de idade).
                        </p>
                      </>
                    ) : origemCadastro === 'excluidos' ? (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong className="text-sm text-amber-950">
                            Registro anterior encontrado na base de inativos/excluídos!
                          </strong>
                          <Badge className="bg-[#E07B39] text-white text-[10px] uppercase font-bold">
                            Modo: Nova Adesão (Reingresso)
                          </Badge>
                        </div>
                        <p className="leading-relaxed">
                          Seus dados foram recuperados para agilizar o preenchimento, mas por se
                          tratar de reingresso, esta solicitação é processada como{' '}
                          <strong>Nova Adesão</strong>, sujeita à aprovação da diretoria e com{' '}
                          <strong>aplicação da regra do seguro de vida (limite de 70 anos)</strong>.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong className="text-sm text-emerald-950">
                            CPF válido e liberado para cadastro!
                          </strong>
                          <Badge className="bg-[#0F3A4D] text-white text-[10px] uppercase font-bold">
                            Modo: Nova Adesão
                          </Badge>
                        </div>
                        <p className="leading-relaxed">
                          Nenhum cadastro anterior ativo foi encontrado para este CPF. Prossiga
                          preenchendo a ficha completa abaixo para submeter sua proposta de adesão à
                          associação.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}
            </form>
          </CardContent>
        </Card>

        {/* Etapa 2: Formulário Completo (Exibido após validação do CPF) */}
        {cpfChecked && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Banner de Identificação do Modo */}
            <div className="flex items-center justify-between rounded-lg bg-white border border-slate-200 p-4 shadow-sm">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-full text-white ${
                    modo === 'recadastramento' ? 'bg-teal-600' : 'bg-[#E07B39]'
                  }`}
                >
                  <UserCheck className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-800">
                      {modo === 'recadastramento'
                        ? 'Ficha de Atualização Cadastral de Associado'
                        : origemCadastro === 'excluidos'
                          ? 'Ficha de Nova Adesão (Reingresso de Associado Anterior)'
                          : 'Ficha de Adesão de Novo Associado'}
                    </span>
                    <Badge
                      className={
                        modo === 'recadastramento'
                          ? 'bg-teal-100 text-teal-800 border-teal-300'
                          : 'bg-amber-100 text-amber-800 border-amber-300'
                      }
                    >
                      {modo === 'recadastramento'
                        ? 'Atualização Cadastral'
                        : origemCadastro === 'excluidos'
                          ? 'Nova Adesão (Ex-associado)'
                          : 'Nova Adesão'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    CPF Verificado: <strong>{formatCpf(cpfInput)}</strong> &bull; Data de
                    preenchimento: <strong>{currentDateString}</strong>
                  </p>
                </div>
              </div>
            </div>

            {/* Seção 1: Dados Pessoais */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                  <UserCheck className="h-5 w-5 text-teal-600" />
                  Dados Pessoais do Titular
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Preencha os dados pessoais complementares (o CPF do titular já foi validado e
                  fixado no topo).
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {/* CPF do Titular (espelhado e fixado da busca inicial) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        CPF do Titular
                        <Lock className="h-3 w-3 text-slate-400" />
                      </Label>
                      <span className="text-[10px] text-teal-700 font-semibold">
                        Validado no topo
                      </span>
                    </div>
                    <Input
                      type="text"
                      value={formatCpf(cpfInput)}
                      disabled
                      readOnly
                      className="h-9 text-xs font-semibold bg-slate-100 text-slate-800 cursor-not-allowed border-slate-200"
                    />
                  </div>

                  {/* Nome Completo */}
                  <div className="sm:col-span-2 space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Nome Completo <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="text"
                      placeholder="Nome completo sem abreviações"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      className="h-9 text-xs"
                      required
                    />
                  </div>

                  {/* Data de Nascimento */}
                  <div className="space-y-1">
                    <Label
                      className={`text-xs font-semibold ${
                        birthDateError ? 'text-red-600' : 'text-slate-700'
                      }`}
                    >
                      Data de Nascimento <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      value={dtanasc}
                      onChange={(e) => handleDtanascChange(e.target.value)}
                      className={`h-9 text-xs ${
                        birthDateError
                          ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/40'
                          : ''
                      }`}
                      required
                    />
                    {birthDateError && (
                      <span className="text-[11px] text-red-600 font-medium block">
                        {birthDateError}
                      </span>
                    )}
                    {idadeCalculada !== null && (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        <Badge
                          variant="outline"
                          className={`text-[11px] font-semibold py-0.5 px-2 ${
                            idadeCalculada >= 70
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-teal-50 text-teal-800 border-teal-300'
                          }`}
                        >
                          Idade: {idadeCalculada} anos completos
                        </Badge>
                      </div>
                    )}
                  </div>

                  {/* Campo Direito ao Seguro:
                      - Em Nova Adesão (incluindo excluídos): bloqueado, fixado conforme regra de 70 anos.
                      - Em Atualização Cadastral: preserva o valor já gravado no associado (direito adquirido), sem recálculo por idade e sem modal de ciência. */}
                  {modo === 'adesao' ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                          Direito ao Seguro
                          <Lock className="h-3 w-3 text-slate-400" />
                        </Label>
                        <span className="text-[10px] text-slate-400 font-medium">
                          Regra 70 anos
                        </span>
                      </div>
                      <div
                        className={`h-9 px-3 rounded-md border flex items-center justify-between select-none ${
                          direitoSeguroAdesao === 'N'
                            ? 'bg-amber-50/60 border-amber-300 text-amber-900'
                            : 'bg-slate-100/90 border-slate-200 text-slate-800'
                        }`}
                        title="Campo determinado automaticamente pela idade do titular (idade < 70: Sim, idade >= 70: Não)."
                      >
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          {direitoSeguroAdesao === 'S' ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Sim (Habilitado)
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                              Não (Sem direito - 70+ anos)
                            </>
                          )}
                        </span>
                        <Badge
                          className={`text-[10px] font-bold ${
                            direitoSeguroAdesao === 'S'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-600 text-white'
                          }`}
                        >
                          {direitoSeguroAdesao === 'S' ? 'SIM' : 'NÃO'}
                        </Badge>
                      </div>
                      <span className="text-[10px] text-slate-500 block leading-tight">
                        {dtanasc
                          ? idadeCalculada !== null && idadeCalculada >= 70
                            ? 'Associados com 70 anos ou mais na adesão não possuem direito ao seguro.'
                            : 'Candidato com menos de 70 anos possui direito ao seguro de vida.'
                          : 'Preencha a data de nascimento para calcular a idade e definir a opção.'}
                      </span>
                    </div>
                  ) : (
                    /* Modo Atualização Cadastral: Direito adquirido preservado */
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                          Direito ao Seguro
                          <Lock className="h-3 w-3 text-slate-400" />
                        </Label>
                        <span className="text-[10px] text-teal-700 font-medium">
                          Direito Adquirido
                        </span>
                      </div>
                      <div
                        className="h-9 px-3 rounded-md border bg-teal-50/60 border-teal-200 text-teal-900 flex items-center justify-between select-none"
                        title="Direito adquirido mantido conforme registro do associado, sem recálculo por idade."
                      >
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          {direitoSeguroGravado === 'N' ? (
                            <>
                              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                              Não registrado
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Sim (Mantido do Cadastro)
                            </>
                          )}
                        </span>
                        <Badge
                          className={`text-[10px] font-bold ${
                            direitoSeguroGravado === 'N'
                              ? 'bg-amber-600 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {direitoSeguroGravado === 'N' ? 'NÃO' : 'SIM'}
                        </Badge>
                      </div>
                      <span className="text-[10px] text-slate-500 block leading-tight">
                        Na Atualização Cadastral, o direito ao seguro gravado é mantido sem teste de
                        idade.
                      </span>
                    </div>
                  )}

                  {/* Telefone / WhatsApp */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Telefone / Celular (WhatsApp) <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="text"
                      placeholder="(11) 99999-9999"
                      value={telefone}
                      onChange={(e) => setTelefone(e.target.value)}
                      className="h-9 text-xs"
                      required
                    />
                  </div>

                  {/* E-mail */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">E-mail</Label>
                    <Input
                      type="email"
                      placeholder="exemplo@email.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>

                  {/* Categoria Oficial */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Categoria Oficial <span className="text-red-500">*</span>
                    </Label>
                    <Select
                      value={String(categoria)}
                      onValueChange={(val) => setCategoria(Number(val))}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORIAS_OFICIAIS.map((cat) => (
                          <SelectItem
                            key={cat.numero}
                            value={String(cat.numero)}
                            className="text-xs"
                          >
                            {cat.numero} - {cat.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {/* Sub-seção: Endereço Residencial iniciando pelo CEP */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Endereço Residencial
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Digite o CEP para preencher o endereço automaticamente
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {/* CEP no topo */}
                    <div className="sm:col-span-1 space-y-1">
                      <Label
                        className={`text-xs font-semibold flex items-center justify-between ${
                          addressErrors.cep ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        <span>
                          CEP <span className="text-red-500">*</span>
                        </span>
                        {loadingCep && (
                          <span className="text-[10px] text-teal-600 flex items-center gap-1 font-normal">
                            <Loader2 className="h-3 w-3 animate-spin" /> Buscando...
                          </span>
                        )}
                      </Label>
                      <Input
                        type="text"
                        placeholder="00000-000"
                        maxLength={9}
                        value={cep}
                        onChange={(e) => handleCepChange(e.target.value)}
                        required
                        className={`h-8 text-xs bg-white font-medium ${
                          addressErrors.cep
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : normalizeCep(cep).length === 8
                              ? 'border-teal-500'
                              : ''
                        }`}
                      />
                      {addressErrors.cep ? (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.cep}
                        </span>
                      ) : cepError ? (
                        <span className="text-[11px] text-amber-700 font-medium block">
                          {cepError}
                        </span>
                      ) : null}
                    </div>

                    {/* Logradouro (Rua, Av.) */}
                    <div className="sm:col-span-2 space-y-1">
                      <Label
                        className={`text-xs font-semibold ${
                          addressErrors.endereco ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        Logradouro (Rua, Av.) <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="Ex: Av. Paulista"
                        value={endereco}
                        onChange={(e) => {
                          setEndereco(e.target.value)
                          clearAddressError('endereco')
                        }}
                        required
                        className={`h-8 text-xs bg-white ${
                          addressErrors.endereco
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : ''
                        }`}
                      />
                      {addressErrors.endereco && (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.endereco}
                        </span>
                      )}
                    </div>

                    {/* Número */}
                    <div className="space-y-1">
                      <Label
                        className={`text-xs font-semibold ${
                          addressErrors.numero ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        Número <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="123 ou S/N"
                        value={numero}
                        onChange={(e) => {
                          setNumero(e.target.value)
                          clearAddressError('numero')
                        }}
                        required
                        className={`h-8 text-xs bg-white ${
                          addressErrors.numero
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : ''
                        }`}
                      />
                      {addressErrors.numero && (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.numero}
                        </span>
                      )}
                    </div>

                    {/* Complemento */}
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-600">
                        Complemento <span className="text-[10px] text-slate-400">(opcional)</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="Apto 42, Bloco B"
                        value={compl}
                        onChange={(e) => setCompl(e.target.value)}
                        className="h-8 text-xs bg-white"
                      />
                    </div>

                    {/* Bairro */}
                    <div className="space-y-1">
                      <Label
                        className={`text-xs font-semibold ${
                          addressErrors.bairro ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        Bairro <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="Bairro"
                        value={bairro}
                        onChange={(e) => {
                          setBairro(e.target.value)
                          clearAddressError('bairro')
                        }}
                        required
                        className={`h-8 text-xs bg-white ${
                          addressErrors.bairro
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : ''
                        }`}
                      />
                      {addressErrors.bairro && (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.bairro}
                        </span>
                      )}
                    </div>

                    {/* Cidade */}
                    <div className="space-y-1">
                      <Label
                        className={`text-xs font-semibold ${
                          addressErrors.cidade ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        Cidade <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="São Paulo"
                        value={cidade}
                        onChange={(e) => {
                          setCidade(e.target.value)
                          clearAddressError('cidade')
                        }}
                        required
                        className={`h-8 text-xs bg-white ${
                          addressErrors.cidade
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : ''
                        }`}
                      />
                      {addressErrors.cidade && (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.cidade}
                        </span>
                      )}
                    </div>

                    {/* Estado */}
                    <div className="space-y-1">
                      <Label
                        className={`text-xs font-semibold ${
                          addressErrors.estado ? 'text-red-600' : 'text-slate-700'
                        }`}
                      >
                        Estado (UF) <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        type="text"
                        placeholder="SP"
                        maxLength={2}
                        value={estado}
                        onChange={(e) => {
                          setEstado(e.target.value.toUpperCase())
                          clearAddressError('estado')
                        }}
                        required
                        className={`h-8 text-xs bg-white font-mono uppercase ${
                          addressErrors.estado
                            ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/30'
                            : ''
                        }`}
                      />
                      {addressErrors.estado && (
                        <span className="text-[11px] text-red-600 font-medium block">
                          {addressErrors.estado}
                        </span>
                      )}
                    </div>
                  </div>
                </div>{' '}
              </CardContent>
            </Card>

            {/* Seção 2: Forma de Pagamento e Dados Bancários Condicionais */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-teal-600" />
                  Forma de Pagamento da Mensalidade
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Selecione a modalidade de pagamento desejada. Os dados bancários são exigidos
                  apenas para Débito em Conta.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {FORMAS_DESCONTO.map((fd) => {
                    const isSelected = formadesconto === fd.codigo
                    return (
                      <div
                        key={fd.codigo}
                        onClick={() => setFormadesconto(fd.codigo)}
                        className={`cursor-pointer rounded-lg border p-4 transition-all ${
                          isSelected
                            ? 'border-teal-600 bg-teal-50/50 ring-2 ring-teal-500/20'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold text-slate-800">
                            {fd.codigo} - {fd.label}
                          </span>
                          <div
                            className={`h-4 w-4 rounded-full border flex items-center justify-center ${
                              isSelected
                                ? 'border-teal-600 bg-teal-600 text-white'
                                : 'border-slate-300'
                            }`}
                          >
                            {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-white" />}
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500">{fd.descricao}</p>
                      </div>
                    )
                  })}
                </div>

                {/* Aviso Regra de Cobrança / Boleta */}
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3.5 flex items-start gap-3 text-xs shadow-sm">
                  <Info className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-teal-950">
                    <span className="font-bold block text-teal-900">
                      Regra de emissão da primeira cobrança:
                    </span>
                    <p className="leading-relaxed text-teal-900/90">
                      Adesão até dia 15: será emitido boleto do mês. Após dia 15: o pagamento será
                      no mês subsequente.
                    </p>
                  </div>
                </div>

                {/* Seção Bancária CONDICIONAL: Somente se formadesconto === 2 (Débito em CC) */}
                {formadesconto === 2 ? (
                  <div className="rounded-lg border border-teal-200 bg-teal-50/30 p-4 space-y-3 animate-fade-in">
                    <div className="flex items-center gap-2 text-xs font-bold text-teal-900">
                      <Building className="h-4 w-4 text-teal-700" />
                      Dados Bancários para Débito em Conta Corrente (Obrigatórios)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="col-span-2 sm:col-span-1 space-y-1">
                        <Label className="text-xs text-slate-700">Banco / Cód.</Label>
                        <Input
                          type="text"
                          placeholder="Ex: 033 Santander"
                          value={banco}
                          onChange={(e) => setBanco(e.target.value)}
                          className="h-8 text-xs bg-white"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-700">Agência</Label>
                        <Input
                          type="text"
                          placeholder="0000"
                          value={agencia}
                          onChange={(e) => setAgencia(e.target.value)}
                          className="h-8 text-xs bg-white"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-700">Dígito Ag.</Label>
                        <Input
                          type="text"
                          placeholder="0"
                          maxLength={2}
                          value={dgagen}
                          onChange={(e) => setDgagen(e.target.value)}
                          className="h-8 text-xs bg-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-700">Conta Corrente</Label>
                        <Input
                          type="text"
                          placeholder="00000000"
                          value={conta}
                          onChange={(e) => setConta(e.target.value)}
                          className="h-8 text-xs bg-white"
                          required
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-xs text-slate-700">Dígito Conta</Label>
                        <Input
                          type="text"
                          placeholder="0"
                          maxLength={2}
                          value={dgconta}
                          onChange={(e) => setDgconta(e.target.value)}
                          className="h-8 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 p-2.5 rounded border border-slate-200">
                    <Info className="h-4 w-4 text-slate-400 shrink-0" />
                    <span>
                      Para a opção escolhida ({formadesconto === 1 ? 'Holerite' : 'Boleto'}), os
                      dados bancários não são necessários.
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Seção 3: Dependentes / Beneficiários Ilimitados */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardContent className="pt-5">
                <DependentListManager
                  dependents={dependents}
                  onChange={setDependents}
                  disabled={isSubmitting}
                />
              </CardContent>
            </Card>

            {/* Seção 4: Declarações e Termos Obrigatórios (antes das assinaturas) */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-teal-600" />
                  4. Declarações e Termos Obrigatórios
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Leia atentamente e confirme as declarações abaixo antes de assinar e anexar seus
                  documentos.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                {/* Declaração de Ciência para maiores de 70 anos (Somente em Nova Adesão) */}
                {modo === 'adesao' && isMaiorDe70 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-4 transition-all">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        id="declara_70"
                        checked={declaraMaior70}
                        onCheckedChange={(c) => setDeclaraMaior70(Boolean(c))}
                        className="mt-0.5 border-amber-600 data-[state=checked]:bg-amber-600 data-[state=checked]:text-white"
                      />
                      <div className="space-y-1">
                        <label
                          htmlFor="declara_70"
                          className="text-xs sm:text-sm font-bold text-amber-950 cursor-pointer block leading-snug"
                        >
                          Declaro ciência de que não há direito ao seguro de vida para associados
                          com 70 anos ou mais (Idade atual calculada: {idadeCalculada} anos).
                        </label>
                        <p className="text-xs text-amber-900/90 leading-relaxed">
                          Conforme deliberação institucional e contrato de seguro coletivo da
                          associação SACCAMPEC, associados com 70 anos completos ou mais no momento
                          da adesão não possuem cobertura securitária. O campo &quot;Direito ao
                          Seguro&quot; foi automaticamente fixado como <strong>NÃO</strong>.
                        </p>
                        <div className="pt-2 flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setOpenModalCiencia70(true)}
                            className="h-7 text-xs border-amber-400 text-amber-900 bg-white hover:bg-amber-100"
                          >
                            Reabrir Termo de Ciência Detalhado
                          </Button>
                          {declaraMaior70 && (
                            <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Ciência
                              confirmada!
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Aviso para menores de 70 anos em Nova Adesão */}
                {modo === 'adesao' && !isMaiorDe70 && idadeCalculada !== null && (
                  <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 text-xs">
                      <span className="font-bold text-teal-950 block">
                        Direito ao Seguro Coletivo Habilitado (Idade: {idadeCalculada} anos)
                      </span>
                      <p className="text-teal-900/90 leading-relaxed">
                        Por possuir menos de 70 anos na data de adesão, seu cadastro será registrado
                        com <strong>Direito ao Seguro: SIM</strong>.
                      </p>
                    </div>
                  </div>
                )}

                {/* Checkbox 2: Estatuto Social e Regimento Interno */}
                <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="declara_estatuto"
                      checked={declaraEstatuto}
                      onCheckedChange={(c) => setDeclaraEstatuto(Boolean(c))}
                      className="mt-0.5"
                    />
                    <div className="space-y-1">
                      <label
                        htmlFor="declara_estatuto"
                        className="text-xs sm:text-sm font-bold text-slate-800 cursor-pointer block leading-snug"
                      >
                        Declaro ter conhecimento do Estatuto Social e Regimento Interno acatando
                        todos os itens.
                      </label>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Comprometo-me a cumprir os deveres de associado, respeitar as decisões da
                        assembleia geral e honrar as contribuições associativas estipuladas.
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Seção 5: Validação de Identidade e Assinatura Virtual */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                  <FileCheck2 className="h-5 w-5 text-teal-600" />
                  5. Validação de Identidade e Assinatura
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Para segurança do seu cadastro e conferência da associação, anexe as imagens
                  solicitadas e desenhe sua assinatura virtual.
                </CardDescription>
                <div className="mt-2 rounded-md bg-teal-50 border border-teal-200 p-2.5 text-xs text-teal-900 flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-bold block">Proteção contra uso indevido de fotos:</span>
                    <p className="text-[11px] text-teal-800 leading-relaxed">
                      Todas as fotos enviadas têm uma marca d&apos;água institucional translúcida
                      queimada automaticamente em diagonal pela imagem inteira (&ldquo;Uso exclusivo
                      SACCAMPEC · Cadastro de associados · {currentDateString}&rdquo;), cobrindo
                      inclusive o rosto para impedir qualquer reaproveitamento indevido fora deste
                      cadastro.
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-4 space-y-5">
                {/* Guia Visual de Captura com Exemplos Lado a Lado (Correto vs Incorreto) */}
                <PhotoCaptureGuide currentDateString={currentDateString} />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Foto do Documento */}
                  <DocumentPhotoUpload
                    label="1. Foto do Documento Oficial (RG ou CNH)"
                    description="Posicione o documento (frente ou verso aberto) em local iluminado e tire a foto com a câmera."
                    file={documentoFoto}
                    onChange={setDocumentoFoto}
                    disabled={isSubmitting}
                    required
                    facingMode="environment"
                    filePrefix="documento_oficial"
                  />

                  {/* Selfie Segurando o Documento */}
                  <DocumentPhotoUpload
                    label="2. Foto do Candidato Segurando o Documento"
                    description="Selfie nítida segurando seu documento ao lado do rosto para validação biométrica."
                    file={selfieDocumento}
                    onChange={setSelfieDocumento}
                    disabled={isSubmitting}
                    required
                    facingMode="user"
                    filePrefix="selfie_com_documento"
                  />
                </div>

                {/* Assinatura Virtual com Canvas */}
                <div className="border-t border-slate-100 pt-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-semibold text-slate-700">
                      3. Assinatura Virtual do Candidato <span className="text-red-500">*</span>
                    </Label>
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Data: {currentDateString}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Desenhe sua assinatura no quadro abaixo. Ela será vinculada digitalmente à sua
                    ficha.
                  </p>
                  <SignatureCanvas
                    onSaveSignature={(blob) => setAssinaturaBlob(blob)}
                    disabled={isSubmitting}
                  />
                </div>
              </CardContent>
            </Card>

            {generalError && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-xs text-red-700 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                <span>{generalError}</span>
              </div>
            )}

            {/* Botão de Envio para a Fila de Aprovação */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-lg bg-[#0F3A4D] text-white p-6 shadow-md">
              <div className="space-y-1">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <Send className="h-4 w-4 text-[#2E9E6B]" />
                  Pronto para enviar sua Solicitação?
                </h4>
                <p className="text-xs text-teal-200/80">
                  Ao clicar em enviar, sua ficha será submetida à diretoria para o processo formal
                  de aprovação.
                </p>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto h-11 bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold px-8 shadow gap-2 text-sm"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Enviando ficha para aprovação...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    ENVIAR PARA APROVAÇÃO
                  </>
                )}
              </Button>
            </div>
          </form>
        )}
      </main>

      {/* Diálogo / Modal de Ciência Obrigatório para Candidatos com 70 anos ou mais */}
      <Dialog open={openModalCiencia70} onOpenChange={setOpenModalCiencia70}>
        <DialogContent className="max-w-md border-amber-200 shadow-2xl">
          <DialogHeader>
            <div className="flex items-center gap-2 text-amber-600 mb-1">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <DialogTitle className="text-base sm:text-lg font-bold text-slate-900">
                Ciência Obrigatória: Limite de Idade do Seguro
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-slate-600 text-left space-y-3 pt-2">
              <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-amber-950 font-medium">
                Idade calculada do titular: <strong>{idadeCalculada ?? '--'} anos</strong> (nascido
                em {dtanasc ? formatarDataNascimento(dtanasc) : '--'}).
              </div>

              <p className="leading-relaxed text-slate-700 font-medium text-xs">
                &quot;Declaro ciência de que não há direito ao seguro de vida para associados com 70
                anos ou mais.&quot;
              </p>

              <p className="leading-relaxed text-slate-600 text-[11px]">
                Conforme as regras institucionais e a apólice da associação SACCAMPEC, o campo{' '}
                <strong>Direito ao Seguro</strong> fica fixado em <strong>NÃO</strong> e não pode
                ser alterado.
              </p>

              <p className="leading-relaxed text-slate-500 text-[11px] border-t border-slate-100 pt-2">
                <em>
                  Nota: Para associados já existentes o direito é preservado integralmente, mas para
                  novas adesões de interessados a partir de 70 anos a cobertura não é concedida.
                </em>
              </p>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeclaraMaior70(false)
                setOpenModalCiencia70(false)
              }}
              className="text-xs"
            >
              Cancelar / Não Aceitar
            </Button>
            <Button
              type="button"
              onClick={() => {
                setDeclaraMaior70(true)
                setOpenModalCiencia70(false)
                setGeneralError(null)
              }}
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" />
              Declaro Ciência e Concordo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Footer simples público com links úteis */}
      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500 mt-12">
        <div className="flex items-center justify-center gap-2 mb-2">
          <img
            src="/logo-campec.png"
            alt="Logo CAMPEC"
            className="h-6 w-auto object-contain inline-block"
            onError={(e) => {
              e.currentTarget.style.display = 'none'
            }}
          />
          <span className="font-semibold text-slate-700">
            CAMPEC - Associação dos Policiais Militares
          </span>
        </div>
        <p className="space-x-3 mb-1">
          <span>Sistema Integrado de Gestão</span>
          <span>&bull;</span>
          <a
            href="/pagamento"
            className="text-teal-700 hover:text-teal-900 font-semibold underline underline-offset-2"
          >
            Pagamento de Mensalidades (Pix / Boleto)
          </a>
        </p>
        <p className="text-slate-400 text-[11px]">
          Adesões, Atualização Cadastral &bull; SACCAMPEC
        </p>
      </footer>
    </div>
  )
}
