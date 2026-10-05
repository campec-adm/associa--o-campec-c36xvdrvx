import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  User,
  Users2,
  Phone,
  Mail,
  Calendar,
  CreditCard,
  Building,
  UserCheck,
  FileEdit,
  CalendarDays,
  HeartHandshake,
  Baby,
  Cross,
  RefreshCw,
  Loader2,
  ArrowRight,
  ShieldCheck,
  ExternalLink,
  ChevronRight,
  Info,
  Clock,
  Sparkles,
} from 'lucide-react'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import pb from '@/lib/pocketbase/client'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import {
  getGrauParentescoLabel,
  getSituacaoLabel,
  getSituacaoBadgeClass,
} from '@/lib/constants/dependents'
import { checkMemberAdimplencia } from '@/services/services'
import { Member, Dependent, BenefitRequestTipo } from '@/types/association'
import { BenefitRequestModal } from '@/components/BenefitRequestModal'

interface ComingSoonAuxilio {
  title: string
  subtitle: string
  description: string
  icon: React.ComponentType<{ className?: string }>
  badgeText: string
}

const AUXILIOS_CONFIG: Record<string, ComingSoonAuxilio> = {
  funeral_titular: {
    title: 'Solicitação de Auxílio Funeral do Titular',
    subtitle: 'Benefício Assistencial Funeral para Associado Titular (Icatu Seguros)',
    description:
      'O formulário oficial do Auxílio Funeral do Titular é fornecido pela seguradora Icatu Seguros. O sistema pré-preencherá os dados do associado assim que os campos finais da apólice forem integrados. Permanece em breve.',
    icon: Cross,
    badgeText: 'Auxílio Funeral Titular',
  },
}

export default function MemberAreaPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const [cpfInput, setCpfInput] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const [member, setMember] = useState<Member | null>(null)
  const [dependents, setDependents] = useState<Dependent[]>([])
  const [adimplencia, setAdimplencia] = useState<{
    isAdimplente: boolean
    atrasadosCount: number
    pendentesCount: number
  } | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)

  // Modal para o auxílio funeral do titular (permanece 'Em breve' - Icatu)
  const [selectedAuxilioKey, setSelectedAuxilioKey] = useState<string | null>(null)

  // Modal para os 3 auxílios funcionais com Requerimento Oficial
  const [benefitModalOpen, setBenefitModalOpen] = useState(false)
  const [activeBenefitTipo, setActiveBenefitTipo] = useState<BenefitRequestTipo>('funeral_conjuge')

  const lastCheckedCpfRef = useRef<string>('')
  const searchRequestIdRef = useRef<number>(0)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Função central de busca do associado por CPF
  const handleSearchCpf = useCallback(
    async (rawCpf: string, force = false) => {
      const clean = normalizeCpf(rawCpf)
      if (!clean) {
        setSearchError('Informe o CPF do associado.')
        return
      }

      if (clean.length < 11) {
        setSearchError('Informe os 11 dígitos do CPF para realizar a busca.')
        return
      }

      if (!isValidCpf(clean)) {
        setSearchError('CPF inválido. Verifique os dígitos informados.')
        return
      }

      if (!force && lastCheckedCpfRef.current === clean && member) {
        return
      }

      const currentReqId = ++searchRequestIdRef.current
      setSearchError(null)
      setSearching(true)
      setLoadingDetails(true)
      lastCheckedCpfRef.current = clean

      try {
        const formatted = formatCpf(clean)

        // 1. Tentar busca direta em members:
        // Primeiro por igualdade exata (cpf limpo ou formatado)
        let foundMember: Member | null = null
        try {
          const resExact = await pb.collection('members').getList<Member>(1, 1, {
            filter: `cpf = '${clean}' || cpf = '${formatted}'`,
          })
          if (resExact.items.length > 0) {
            foundMember = resExact.items[0]
          }
        } catch (exactErr) {
          console.warn('Falha na busca exata em members:', exactErr)
        }

        // Se não achou exato, tenta por contenção (~)
        if (!foundMember) {
          try {
            const resLike = await pb.collection('members').getList<Member>(1, 1, {
              filter: `cpf ~ '${clean}'`,
            })
            if (resLike.items.length > 0) {
              foundMember = resLike.items[0]
            }
          } catch (likeErr) {
            console.warn('Falha no fallback like em members:', likeErr)
          }
        }

        // Se ainda não achou na collection members, verificar endpoint /backend/v1/checkout/consultar
        // que roda no servidor com privilégios internos e checa tanto members quanto excluidos
        let isExcluidoFromEndpoint = false
        let excluidoNomeFromEndpoint = ''
        if (!foundMember) {
          try {
            const srvRes = await pb.send<{
              success: boolean
              excluido?: boolean
              member?: Member
            }>('/backend/v1/checkout/consultar', {
              method: 'GET',
              query: { cpf: clean },
            })
            if (srvRes && srvRes.success && srvRes.member) {
              if (srvRes.excluido) {
                isExcluidoFromEndpoint = true
                excluidoNomeFromEndpoint = srvRes.member.nome || ''
              } else {
                foundMember = srvRes.member
              }
            }
          } catch (srvErr) {
            console.warn('Endpoint /backend/v1/checkout/consultar indisponível ou 404:', srvErr)
          }
        }

        // Se for descartado por requisição posterior mais recente
        if (currentReqId !== searchRequestIdRef.current) {
          return
        }

        // 2. Se não encontrou em members ativos, verificar base de excluídos
        if (!foundMember) {
          if (isExcluidoFromEndpoint) {
            setMember(null)
            setDependents([])
            setAdimplencia(null)
            setSearchError(
              `Associado localizado na base de EXCLUÍDOS / INATIVOS (${excluidoNomeFromEndpoint || 'Associado'}). Para reativar, consulte a tela de Excluídos ou a Adesão Cadastral.`,
            )
            return
          }

          try {
            const excluidoList = await pb.collection('excluidos').getList(1, 1, {
              filter: `cpf = '${clean}' || cpf = '${formatted}' || cpf ~ '${clean}'`,
            })
            if (excluidoList.items.length > 0) {
              const exc = excluidoList.items[0]
              setMember(null)
              setDependents([])
              setAdimplencia(null)
              setSearchError(
                `Associado localizado na base de EXCLUÍDOS / INATIVOS (${exc.nome || 'Associado'}). Para reativar, consulte a tela de Excluídos ou a Adesão Cadastral.`,
              )
              return
            }
          } catch (excErr) {
            console.warn('Verificação de excluídos falhou:', excErr)
          }

          setMember(null)
          setDependents([])
          setAdimplencia(null)
          setSearchError('Associado não encontrado com este CPF.')
          return
        }

        setMember(foundMember)

        // Sincroniza query param na URL sem recarregar a tela
        setSearchParams(
          (prev) => {
            if (prev.get('cpf') === clean) return prev
            const next = new URLSearchParams(prev)
            next.set('cpf', clean)
            return next
          },
          { replace: true },
        )

        // Carrega adimplência e dependentes de forma isolada para não quebrar o fluxo do associado
        let adimpResult = { isAdimplente: true, atrasadosCount: 0, pendentesCount: 0 }
        try {
          if (foundMember.id) {
            adimpResult = await checkMemberAdimplencia(foundMember.id)
          }
        } catch (adimpErr) {
          console.warn('Erro ao checar adimplência do associado:', adimpErr)
        }

        let depList: Dependent[] = []
        try {
          // Busca dependentes pelo cpf_titular (limpo ou formatado)
          const depRes = await pb.collection('dependents').getList<Dependent>(1, 100, {
            filter: `cpf_titular = '${clean}' || cpf_titular = '${formatted}' || cpf_titular ~ '${clean}'`,
            sort: 'nome',
          })
          depList = depRes.items
        } catch (depErr) {
          console.warn('Erro ao carregar dependentes do titular:', depErr)
        }

        if (currentReqId === searchRequestIdRef.current) {
          setAdimplencia(adimpResult)
          setDependents(depList)
        }
      } catch (err: unknown) {
        console.error('Erro ao consultar associado na Área do Associado:', err)
        if (currentReqId === searchRequestIdRef.current) {
          setMember(null)
          setDependents([])
          setAdimplencia(null)
          setSearchError('Falha ao consultar a base de dados. Tente novamente.')
        }
      } finally {
        if (currentReqId === searchRequestIdRef.current) {
          setSearching(false)
          setLoadingDetails(false)
        }
      }
    },
    [member, setSearchParams],
  )

  // Ao digitar CPF no input, com debounce suave para evitar chamadas concorrentes enquanto digita
  const handleInputChange = (value: string) => {
    const clean = normalizeCpf(value)
    const trimmed = clean.slice(0, 11)
    setCpfInput(trimmed)
    if (searchError) setSearchError(null)

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }

    if (trimmed.length === 11) {
      if (isValidCpf(trimmed)) {
        debounceTimerRef.current = setTimeout(() => {
          handleSearchCpf(trimmed)
        }, 250)
      } else {
        setSearchError('CPF inválido. Verifique os dígitos informados.')
      }
    }
  }

  // Limpa timer no unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  // Inicializa caso venha com query param ?cpf=...
  useEffect(() => {
    const paramCpf = searchParams.get('cpf')
    if (paramCpf) {
      const clean = normalizeCpf(paramCpf)
      if (clean && clean.length === 11 && isValidCpf(clean)) {
        if (clean !== lastCheckedCpfRef.current || !member) {
          setCpfInput(clean)
          handleSearchCpf(clean, true)
        }
      }
    }
  }, [searchParams, handleSearchCpf, member])

  // Limpar busca e consultar outro CPF
  const handleResetSearch = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    setMember(null)
    setDependents([])
    setAdimplencia(null)
    setCpfInput('')
    setSearchError(null)
    lastCheckedCpfRef.current = ''
    setSearchParams({}, { replace: true })
  }

  // Navegações dos cards funcionais
  const handleGoToAdhesion = () => {
    if (!member) return
    const clean = normalizeCpf(member.cpf)
    navigate(`/adesao?cpf=${clean}`)
  }

  const handleGoToAgenda = () => {
    if (!member) return
    const clean = normalizeCpf(member.cpf)
    navigate(`/agenda?cpf=${clean}`)
  }

  const currentAuxilio = selectedAuxilioKey ? AUXILIOS_CONFIG[selectedAuxilioKey] : null
  const AuxilioIcon = currentAuxilio?.icon || Cross

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-800 text-white shadow-sm">
              <User className="h-5 w-5" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Área do Associado</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Atendimento unificado ao associado por CPF: consulta cadastral, adimplência, dependentes
            e acesso rápido a serviços e auxílios.
          </p>
        </div>

        {member && (
          <Button
            variant="outline"
            onClick={handleResetSearch}
            className="flex items-center gap-2 border-slate-300 bg-white shadow-sm hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4 text-slate-600" />
            <span>Consultar Outro CPF</span>
          </Button>
        )}
      </div>

      {/* ETAPA 1: ENTRADA - CPF OBRIGATÓRIO E CHECADO */}
      {!member && (
        <Card className="border-teal-100 bg-gradient-to-br from-white to-teal-50/30 shadow-md">
          <CardHeader className="border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-800 text-white shadow">
                <Search className="h-6 w-6" />
              </div>
              <div>
                <CardTitle className="text-lg font-bold text-slate-900">
                  Identificação do Associado
                </CardTitle>
                <CardDescription className="text-slate-600">
                  Informe o CPF do titular para carregar a ficha completa e acessar as solicitações.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (debounceTimerRef.current) {
                  clearTimeout(debounceTimerRef.current)
                  debounceTimerRef.current = null
                }
                handleSearchCpf(cpfInput, true)
              }}
              className="space-y-4"
            >
              <div className="max-w-xl">
                <label
                  htmlFor="cpf-search-input"
                  className="mb-1.5 block text-sm font-semibold text-slate-800"
                >
                  CPF do Titular <span className="text-red-500">*</span>
                </label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <div className="relative flex-1">
                    <Input
                      id="cpf-search-input"
                      type="text"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      value={formatCpf(cpfInput)}
                      onChange={(e) => handleInputChange(e.target.value)}
                      onBlur={() => {
                        const clean = normalizeCpf(cpfInput)
                        if (clean.length === 11 && isValidCpf(clean) && !member && !searching) {
                          handleSearchCpf(clean, false)
                        }
                      }}
                      maxLength={14}
                      autoFocus
                      disabled={searching}
                      className="h-12 text-base font-semibold tracking-wider text-slate-900 placeholder:text-slate-400 focus-visible:ring-teal-700"
                    />
                    {searching && (
                      <Loader2 className="absolute right-3.5 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-teal-700" />
                    )}
                  </div>

                  <Button
                    type="submit"
                    disabled={searching || normalizeCpf(cpfInput).length === 0}
                    className="h-12 bg-teal-800 px-6 font-semibold text-white shadow hover:bg-teal-900"
                  >
                    {searching ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Verificando...
                      </>
                    ) : (
                      <>
                        <Search className="mr-2 h-4 w-4" />
                        Localizar Associado
                      </>
                    )}
                  </Button>
                </div>

                {searchError ? (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                    <span>{searchError}</span>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">
                    O CPF é obrigatório e validado conforme os dígitos verificadores. A busca
                    acontece automaticamente ao preencher os 11 dígitos.
                  </p>
                )}
              </div>

              {/* Dica de busca com CPF de exemplo */}
              <div className="rounded-lg border border-teal-200/70 bg-teal-50/60 p-4 text-xs text-teal-900">
                <div className="flex items-center gap-2 font-semibold">
                  <Sparkles className="h-4 w-4 text-teal-700" />
                  <span>Dica de consulta rápida</span>
                </div>
                <p className="mt-1 text-teal-800">
                  Para teste rápido, você pode consultar o titular de exemplo:{' '}
                  <button
                    type="button"
                    onClick={() => {
                      if (debounceTimerRef.current) {
                        clearTimeout(debounceTimerRef.current)
                        debounceTimerRef.current = null
                      }
                      setCpfInput('65042204849')
                      handleSearchCpf('65042204849', true)
                    }}
                    className="font-mono font-bold underline hover:text-teal-950"
                  >
                    650.422.048-49
                  </button>{' '}
                  (GILBERTO ANTONIO VILLAS BOAS).
                </p>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* ETAPA 2: RESUMO DO ASSOCIADO ENCONTRADO */}
      {member && (
        <>
          {/* Barra superior de status do associado */}
          <Card className="overflow-hidden border-teal-200/80 bg-white shadow-md">
            {/* Faixa decorativa superior com gradiente institucional */}
            <div className="h-2 bg-gradient-to-r from-teal-800 via-teal-700 to-[#2E9E6B]" />

            <CardContent className="p-5 sm:p-6">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                {/* Lado Esquerdo: Identificação principal */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow">
                      <UserCheck className="h-7 w-7" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                          {member.nome}
                        </h2>

                        {/* Semáforo de Adimplência Oficial */}
                        {loadingDetails ? (
                          <Badge variant="outline" className="animate-pulse bg-slate-100 text-xs">
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            Checando mensalidades...
                          </Badge>
                        ) : adimplencia?.isAdimplente ? (
                          <div
                            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 shadow-sm"
                            title="Sem mensalidades em atraso na base"
                          >
                            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-sm" />🟢
                            Adimplente
                          </div>
                        ) : (
                          <div
                            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 shadow-sm"
                            title="Possui mensalidade em atraso"
                          >
                            <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-sm" />🟡
                            Inadimplente ({adimplencia?.atrasadosCount || 1} pend.)
                          </div>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>
                          CPF:{' '}
                          <strong className="font-mono text-slate-800">
                            {formatCpf(member.cpf)}
                          </strong>
                        </span>
                        {member.controle && (
                          <span>
                            Cód. Controle:{' '}
                            <strong className="font-mono text-slate-800">{member.controle}</strong>
                          </span>
                        )}
                        <span>
                          Vínculo:{' '}
                          <span className="font-semibold capitalize text-teal-800">
                            {member.vinculo || 'Associado'}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Grid de Contatos e Dados Cadastrais */}
                  <div className="grid grid-cols-1 gap-2 pt-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    {/* Telefone */}
                    <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                      <Phone className="h-4 w-4 shrink-0 text-teal-700" />
                      <div className="truncate">
                        <p className="text-[11px] font-medium uppercase text-slate-400">Telefone</p>
                        <p className="truncate font-semibold text-slate-800">
                          {member.telefone || 'Não informado'}
                        </p>
                      </div>
                    </div>

                    {/* E-mail */}
                    <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                      <Mail className="h-4 w-4 shrink-0 text-teal-700" />
                      <div className="truncate">
                        <p className="text-[11px] font-medium uppercase text-slate-400">E-mail</p>
                        <p
                          className="truncate font-semibold text-slate-800"
                          title={member.email || ''}
                        >
                          {member.email || 'Não informado'}
                        </p>
                      </div>
                    </div>

                    {/* Categoria */}
                    <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                      <Building className="h-4 w-4 shrink-0 text-teal-700" />
                      <div className="truncate">
                        <p className="text-[11px] font-medium uppercase text-slate-400">
                          Categoria
                        </p>
                        <p className="truncate font-semibold text-slate-800">
                          {getCategoriaLabel(member.categoria)}
                        </p>
                      </div>
                    </div>

                    {/* Data de Adesão */}
                    <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                      <Calendar className="h-4 w-4 shrink-0 text-teal-700" />
                      <div className="truncate">
                        <p className="text-[11px] font-medium uppercase text-slate-400">
                          Data de Adesão
                        </p>
                        <p className="truncate font-semibold text-slate-800">
                          {member.adesao
                            ? new Date(member.adesao).toLocaleDateString('pt-BR')
                            : 'Não informada'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Lado Direito: Ações rápidas de troca de associado */}
                <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:min-w-[220px]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Ações de Atendimento
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleResetSearch}
                    className="w-full justify-start text-xs font-semibold text-slate-700 hover:bg-white"
                  >
                    <RefreshCw className="mr-2 h-3.5 w-3.5 text-teal-700" />
                    Trocar Associado (Novo CPF)
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate(`/associados/${member.id}`)}
                    className="w-full justify-start text-xs font-semibold text-teal-800 hover:bg-teal-50"
                  >
                    <ExternalLink className="mr-2 h-3.5 w-3.5" />
                    Abrir Ficha Cadastral Completa
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SESSÃO: DEPENDENTES E BENEFICIÁRIOS VINCULADOS */}
          <Card className="border-slate-200 bg-white shadow-sm">
            <CardHeader className="border-b border-slate-100 py-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users2 className="h-5 w-5 text-teal-800" />
                  <CardTitle className="text-base font-bold text-slate-900">
                    Dependentes e Beneficiários
                  </CardTitle>
                  <Badge variant="secondary" className="ml-1 bg-teal-100 text-teal-900">
                    {dependents.length}
                  </Badge>
                </div>
                <span className="text-xs text-slate-500">
                  Registros vinculados ao CPF {formatCpf(member.cpf)}
                </span>
              </div>
            </CardHeader>

            <CardContent className="p-4 sm:p-5">
              {loadingDetails ? (
                <div className="flex items-center justify-center py-6 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-teal-700" />
                  Carregando dependentes e beneficiários...
                </div>
              ) : dependents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
                  <Users2 className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-700">
                    Nenhum dependente ou beneficiário cadastrado
                  </p>
                  <p className="text-xs text-slate-500">
                    O associado titular não possui dependentes vinculados nesta base.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {dependents.map((dep) => (
                    <div
                      key={dep.id}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-gradient-to-b from-white to-slate-50/40 p-3.5 shadow-sm transition-all hover:border-teal-300"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-slate-900">{dep.nome}</p>
                          <Badge
                            variant="outline"
                            className={`shrink-0 text-[10px] font-semibold ${getSituacaoBadgeClass(dep.situacao)}`}
                          >
                            {getSituacaoLabel(dep.situacao)}
                          </Badge>
                        </div>

                        <div className="space-y-1 text-xs text-slate-600">
                          <p>
                            <span className="text-slate-400">Parentesco: </span>
                            <strong className="text-slate-800">
                              {getGrauParentescoLabel(dep.grau_parentesco)}
                            </strong>
                          </p>
                          {dep.cpf_dep && (
                            <p>
                              <span className="text-slate-400">CPF: </span>
                              <strong className="font-mono text-slate-800">
                                {formatCpf(dep.cpf_dep)}
                              </strong>
                            </p>
                          )}
                          {dep.telefone && (
                            <p className="truncate">
                              <span className="text-slate-400">Tel: </span>
                              <span>{dep.telefone}</span>
                            </p>
                          )}
                          {dep.email && (
                            <p className="truncate" title={dep.email}>
                              <span className="text-slate-400">E-mail: </span>
                              <span>{dep.email}</span>
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* SESSÃO: GRADE DOS 6 CARDS DE SERVIÇOS E AUXÍLIOS */}
          <div className="space-y-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Serviços e Solicitações</h3>
              <p className="text-xs text-slate-500">
                Selecione abaixo a opção desejada para navegação imediata ou consulta do benefício.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* CARD 1: Atualização de Dados (Leva a /adesao pré-carregando o CPF) */}
              <Card
                onClick={handleGoToAdhesion}
                className="group relative cursor-pointer border-slate-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-teal-50 p-2 text-teal-800 transition-colors group-hover:bg-teal-800 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                    <FileEdit className="h-6 w-6" />
                  </div>
                  <CardTitle className="pt-2 text-base font-bold text-slate-900">
                    Atualização de Dados
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Formulário de Adesão / Recadastramento Cadastral
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Acessa o formulário oficial de recadastramento com os dados do associado{' '}
                    <strong>{member.nome.split(' ')[0]}</strong> pré-carregados para conferência e
                    assinatura.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-teal-800">
                    <span>Acessar formulário</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 2: Agendamentos (Leva a /agenda pré-carregando o CPF) */}
              <Card
                onClick={handleGoToAgenda}
                className="group relative cursor-pointer border-slate-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-teal-50 p-2 text-teal-800 transition-colors group-hover:bg-teal-800 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                    <CalendarDays className="h-6 w-6" />
                  </div>
                  <CardTitle className="pt-2 text-base font-bold text-slate-900">
                    Agendamentos de Serviços
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Dpto Jurídico, Psicólogo e Fisioterapia
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Abre a Agenda Semanal com o titular já pré-selecionado, pronto para escolher o
                    profissional e horário de atendimento.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-teal-800">
                    <span>Ir para a Agenda</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 3: Solicitação de Auxílio Funeral do Titular */}
              <Card
                onClick={() => setSelectedAuxilioKey('funeral_titular')}
                className="group relative cursor-pointer border-slate-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-md"
              >
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-white shadow-sm">
                    <Cross className="h-6 w-6" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <CardTitle className="text-base font-bold text-slate-900">
                      Auxílio Funeral do Titular
                    </CardTitle>
                    <Badge
                      variant="outline"
                      className="border-amber-300 bg-amber-50 text-[10px] text-amber-800"
                    >
                      Em breve
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    Benefício assistencial aos herdeiros / dependentes
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Abertura e acompanhamento de solicitação de cobertura de auxílio funeral para o
                    associado titular.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-slate-700 group-hover:text-teal-800">
                    <span>Ver detalhes do serviço</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 4: Solicitação de Auxílio Funeral do Cônjuge (FORMULÁRIO ATIVO) */}
              <Card
                onClick={() => {
                  setActiveBenefitTipo('funeral_conjuge')
                  setBenefitModalOpen(true)
                }}
                className="group relative cursor-pointer border-teal-100 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-teal-50 p-2 text-teal-800 transition-colors group-hover:bg-teal-800 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                    <Cross className="h-6 w-6" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <CardTitle className="text-base font-bold text-slate-900">
                      Auxílio Funeral do Cônjuge
                    </CardTitle>
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]">
                      Requerimento Aberto
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    Benefício para cônjuge / companheiro(a)
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Abertura da solicitação para o cônjuge cadastrado, validação de carência (180d)
                    e envio obrigatório de fotos dos documentos com marca d&apos;água.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-teal-800">
                    <span>Preencher Requerimento</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 5: Solicitação de Auxílio Natalidade (FORMULÁRIO ATIVO) */}
              <Card
                onClick={() => {
                  setActiveBenefitTipo('natalidade')
                  setBenefitModalOpen(true)
                }}
                className="group relative cursor-pointer border-pink-100 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-pink-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-pink-50 p-2 text-pink-700 transition-colors group-hover:bg-pink-700 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-pink-700 text-white shadow-sm">
                    <Baby className="h-6 w-6" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <CardTitle className="text-base font-bold text-slate-900">
                      Auxílio Natalidade
                    </CardTitle>
                    <Badge className="bg-pink-100 text-pink-800 border-pink-300 text-[10px]">
                      Requerimento Aberto
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    Benefício de nascimento de filho(a)
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Solicitação do benefício mediante foto obrigatória da certidão de nascimento,
                    dados bancários/PIX e validação de prazos.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-pink-800">
                    <span>Preencher Requerimento</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 6: Solicitação de Auxílio Solidariedade (FORMULÁRIO ATIVO) */}
              <Card
                onClick={() => {
                  setActiveBenefitTipo('solidariedade')
                  setBenefitModalOpen(true)
                }}
                className="group relative cursor-pointer border-emerald-100 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-emerald-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-emerald-50 p-2 text-emerald-800 transition-colors group-hover:bg-emerald-800 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-800 text-white shadow-sm">
                    <HeartHandshake className="h-6 w-6" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <CardTitle className="text-base font-bold text-slate-900">
                      Auxílio Solidariedade
                    </CardTitle>
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]">
                      Requerimento Aberto
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    Amparo assistencial extraordinário (30 dias)
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Amparo solidário para casos excepcionais com foto obrigatória de B.O./Laudo,
                    prazo de prescrição de 30 dias e carência de 180 dias.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-emerald-800">
                    <span>Preencher Requerimento</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}

      {/* DIÁLOGO MODAL: ESTADO "SOLICITAÇÃO DISPONÍVEL EM BREVE" (EXCLUSIVO AUXÍLIO FUNERAL DO TITULAR - ICATU) */}
      <Dialog
        open={!!selectedAuxilioKey}
        onOpenChange={(open) => {
          if (!open) setSelectedAuxilioKey(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-800">
              <AuxilioIcon className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center text-lg font-bold text-slate-900">
              {currentAuxilio?.title}
            </DialogTitle>
            <DialogDescription className="text-center text-xs text-slate-500">
              {currentAuxilio?.subtitle}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold text-amber-800">
                <Clock className="h-4 w-4" />
                <span>Formulário Icatu Seguros &bull; Aguardando Modelo Oficial</span>
              </div>
              <p className="mt-1.5 leading-relaxed text-amber-950/80">
                O Auxílio Funeral do Titular é operado através da seguradora parceira{' '}
                <strong>Icatu Seguros</strong>. O formulário padrão da Icatu está em fase de
                homologação final. Os dados do associado <strong>{member?.nome}</strong> serão
                pré-preenchidos automaticamente assim que o modelo for liberado.
              </p>
            </div>

            <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Associado identificado:</p>
              <p>
                <strong>{member?.nome}</strong> &bull; CPF: {member ? formatCpf(member.cpf) : ''}
              </p>
              <p className="text-[11px] text-slate-500">{currentAuxilio?.description}</p>
            </div>
          </div>

          <DialogFooter className="sm:justify-center">
            <Button
              type="button"
              onClick={() => setSelectedAuxilioKey(null)}
              className="bg-slate-800 text-white hover:bg-slate-900"
            >
              Compreendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL DE REQUERIMENTO DE BENEFÍCIOS (FUNERAL CÔNJUGE, NATALIDADE, SOLIDARIEDADE) */}
      {member && (
        <BenefitRequestModal
          isOpen={benefitModalOpen}
          onClose={() => setBenefitModalOpen(false)}
          member={member}
          initialTipo={activeBenefitTipo}
        />
      )}
    </div>
  )
}
