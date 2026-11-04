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
  HeartHandshake,
  Baby,
  Cross,
  FileText,
  RefreshCw,
  Loader2,
  ArrowRight,
  ShieldCheck,
  ExternalLink,
  ChevronRight,
  Info,
  Clock,
  Sparkles,
  FileCheck,
  XCircle,
  UserMinus,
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
  formatBirthDate,
  calculateAge,
} from '@/lib/constants/dependents'
import { checkMemberAdimplencia } from '@/services/services'
import { Member, Dependent, BenefitRequest, BenefitRequestTipo } from '@/types/association'
import { BenefitRequestModal } from '@/components/BenefitRequestModal'
import { IcatuFuneralTitularModal } from '@/components/IcatuFuneralTitularModal'
import { SendFuneralEmailModal } from '@/components/SendFuneralEmailModal'
import { PortalSolicitarExclusaoModal } from '@/components/portal/PortalSolicitarExclusaoModal'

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

  // Pedidos de benefício do associado (para acompanhamento do status das aprovações)
  const [benefitRequests, setBenefitRequests] = useState<BenefitRequest[]>([])
  const [loadingRequests, setLoadingRequests] = useState(false)

  // Modal oficial Icatu para Auxílio Funeral do Titular (Ativo)
  const [icatuModalOpen, setIcatuModalOpen] = useState(false)
  const [sendFuneralEmailModalOpen, setSendFuneralEmailModalOpen] = useState(false)

  // Modal para os outros 3 auxílios funcionais com Requerimento Oficial
  const [benefitModalOpen, setBenefitModalOpen] = useState(false)
  const [activeBenefitTipo, setActiveBenefitTipo] = useState<BenefitRequestTipo>('funeral_conjuge')

  // Modal para Solicitação de Exclusão do Quadro Associativo
  const [solicitarExclusaoModalOpen, setSolicitarExclusaoModalOpen] = useState(false)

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

        // Carrega histórico de pedidos de benefícios do associado
        let reqList: BenefitRequest[] = []
        try {
          const reqRes = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 50, {
            filter: `member_cpf = '${clean}' || member_cpf = '${formatted}'`,
            sort: '-created',
          })
          reqList = reqRes.items
        } catch (reqErr) {
          console.warn('Erro ao carregar pedidos de benefícios do associado:', reqErr)
        }

        if (currentReqId === searchRequestIdRef.current) {
          setAdimplencia(adimpResult)
          setDependents(depList)
          setBenefitRequests(reqList)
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
    setBenefitRequests([])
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

  // Recarrega os pedidos de benefício do membro após novo envio
  const reloadBenefitRequests = async (memberCpf: string) => {
    try {
      setLoadingRequests(true)
      const clean = normalizeCpf(memberCpf)
      const formatted = formatCpf(clean)
      const res = await pb.collection('benefit_requests').getList<BenefitRequest>(1, 50, {
        filter: `member_cpf = '${clean}' || member_cpf = '${formatted}'`,
        sort: '-created',
      })
      setBenefitRequests(res.items)
    } catch (err) {
      console.warn('Falha ao recarregar pedidos de benefícios:', err)
    } finally {
      setLoadingRequests(false)
    }
  }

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
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a
              href="/portal-associado"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-teal-800 hover:text-teal-950 font-medium bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-md transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Acessar Portal do Associado</span>
            </a>
            <a
              href="/auxilio-funeral"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-[#0F3A4D] hover:text-teal-950 font-medium bg-slate-100 hover:bg-slate-200 border border-slate-300 px-2.5 py-1 rounded-md transition-colors"
            >
              <FileText className="h-3.5 w-3.5 text-teal-800" />
              <span>Página Pública: Orientações Auxílio Funeral</span>
            </a>
          </div>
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
                          <span className="font-semibold text-teal-800">
                            {member.vinculo === 'funcionario'
                              ? 'Funcionário'
                              : member.vinculo === 'diretoria'
                                ? 'Diretoria'
                                : member.vinculo === 'isencao_adm'
                                  ? 'Isenção Adm'
                                  : member.vinculo
                                    ? member.vinculo
                                    : 'Associado'}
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
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <Users2 className="h-5 w-5 text-teal-800" />
                  <CardTitle className="text-base font-bold text-slate-900">
                    Dependentes e Beneficiários
                  </CardTitle>
                  <Badge variant="secondary" className="ml-1 bg-teal-100 text-teal-900">
                    {dependents.length}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>Registros vinculados ao CPF {formatCpf(member.cpf)}</span>
                  <span className="hidden sm:inline text-slate-300">•</span>
                  <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    <Info className="h-3 w-3 text-teal-700" />
                    Alterações exclusivamente via formulário de adesão/atualização
                  </span>
                </div>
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
                          <p>
                            <span className="text-slate-400">Data de Nasc.: </span>
                            {dep.data_nascimento ? (
                              <strong className="text-slate-800">
                                {formatBirthDate(dep.data_nascimento)}{' '}
                                {(() => {
                                  const age = calculateAge(dep.data_nascimento)
                                  return age !== null ? (
                                    <span className="text-slate-500 font-normal">
                                      ({age} {age === 1 ? 'ano' : 'anos'})
                                    </span>
                                  ) : null
                                })()}
                              </strong>
                            ) : (
                              <span className="text-amber-700 italic">Data pendente</span>
                            )}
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

                      {/* Rodapé discreto orientador: dependente gera direitos, alteração só via formulário */}
                      <div className="mt-3 border-t border-slate-100 pt-2 text-right">
                        <span
                          className="text-[11px] text-slate-400 hover:text-teal-700 cursor-pointer"
                          title="Como dependente gera direitos, alterações devem ser feitas exclusivamente pelo formulário de adesão/atualização."
                          onClick={handleGoToAdhesion}
                        >
                          Alterações pelo formulário de adesão &rarr;
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* SESSÃO: GRADE DE CARDS DE SERVIÇOS E AUXÍLIOS */}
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

              {/* CARD 2: Agendar Serviços (Leva a /agenda pré-carregando o CPF) */}
              <Card
                onClick={handleGoToAgenda}
                className="group relative cursor-pointer border-slate-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-teal-50 p-2 text-teal-800 transition-colors group-hover:bg-teal-800 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                    <Calendar className="h-6 w-6" />
                  </div>
                  <CardTitle className="pt-2 text-base font-bold text-slate-900">
                    Agendar Serviços
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Consultas jurídicas, massoterapia e atendimentos
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600">
                    Abre a agenda de serviços com o associado titular{' '}
                    <strong>{member.nome.split(' ')[0]}</strong> pré-identificado no fluxo de
                    agendamento.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-teal-800">
                    <span>Agendar horário</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>

              {/* CARD 3: Solicitação de Auxílio Funeral do Titular (FORMULÁRIO ICATU ATIVO) */}
              <Card className="relative border-teal-200 bg-white shadow-sm transition-all duration-150 hover:shadow-md flex flex-col justify-between">
                <div>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F3A4D] text-white shadow-sm">
                        <Cross className="h-6 w-6" />
                      </div>
                      <Badge className="bg-teal-100 text-teal-800 border-teal-300 text-[10px]">
                        Formulários & Exclusão
                      </Badge>
                    </div>
                    <div className="pt-2">
                      <CardTitle className="text-base font-bold text-slate-900">
                        Auxílio Funeral do Titular
                      </CardTitle>
                    </div>
                    <CardDescription className="text-xs text-slate-500">
                      Formulários Icatu pré-preenchidos e comunicado de falecimento
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0 space-y-3">
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Geração dos 3 formulários Icatu (Aviso de Sinistro, Declaração de Herdeiros e
                      Autorização de Pagamento) prontos para baixar e registro do falecimento para
                      exclusão do quadro.
                    </p>

                    {/* Botão Principal: Acessar Formulários */}
                    <Button
                      type="button"
                      onClick={() => setIcatuModalOpen(true)}
                      className="w-full bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 font-semibold justify-between shadow-xs"
                    >
                      <span className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5" />
                        <span>Acessar Formulários e Comunicar</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>

                    {/* Botão Secundário: Enviar link por e-mail (logo abaixo de Acessar Formulários) */}
                    <div className="pt-0.5 space-y-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setSendFuneralEmailModalOpen(true)}
                        className="w-full border-teal-600/40 text-teal-900 bg-teal-50 hover:bg-teal-100 hover:text-teal-950 text-xs h-8.5 font-semibold gap-1.5"
                      >
                        <Mail className="h-3.5 w-3.5 text-teal-700" />
                        <span>Enviar link por e-mail</span>
                      </Button>

                      <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
                        <a
                          href="/auxilio-funeral"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-teal-800 hover:underline hover:text-teal-950"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Ver página pública</span>
                        </a>
                        <span>Link p/ familiares</span>
                      </div>
                    </div>
                  </CardContent>
                </div>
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

              {/* CARD 7: Solicitar Exclusão do Quadro Associativo */}
              <Card
                onClick={() => setSolicitarExclusaoModalOpen(true)}
                className="group relative cursor-pointer border-red-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-red-600 hover:shadow-md"
              >
                <div className="absolute right-4 top-4 rounded-full bg-red-50 p-2 text-red-700 transition-colors group-hover:bg-red-700 group-hover:text-white">
                  <ArrowRight className="h-4 w-4" />
                </div>
                <CardHeader className="pb-2">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-700 text-white shadow-sm">
                    <UserMinus className="h-6 w-6" />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <CardTitle className="text-base font-bold text-slate-900">
                      Solicitar Exclusão
                    </CardTitle>
                    <Badge className="bg-red-100 text-red-800 border-red-300 text-[10px]">
                      Análise Diretoria
                    </Badge>
                  </div>
                  <CardDescription className="text-xs text-slate-500">
                    Pedido de desfiliação com verificações automáticas
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Inicie o pedido de desfiliação. O sistema verifica automaticamente mensalidades
                    em aberto e processos no jurídico, registrando a solicitação para conferência e
                    homologação da Diretoria.
                  </p>
                  <div className="mt-3 flex items-center text-xs font-semibold text-red-700">
                    <span>Solicitar Desfiliação</span>
                    <ChevronRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* PAINEL DE ACOMPANHAMENTO DOS PEDIDOS DE BENEFÍCIO */}
          {benefitRequests.length > 0 && (
            <Card className="border-teal-200 bg-white shadow-sm">
              <CardHeader className="border-b border-slate-100 pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <FileCheck className="h-5 w-5 text-teal-700" />
                      Meus Requerimentos de Benefícios e Etapas de Aprovação
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Acompanhe o andamento: Triagem &rarr; 1ª Aprovação (Diretoria) &rarr; 2ª
                      Aprovação (Diretoria).
                    </CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => member && reloadBenefitRequests(member.cpf)}
                    disabled={loadingRequests}
                    className="text-xs gap-1 text-teal-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingRequests ? 'animate-spin' : ''}`} />
                    <span>Atualizar</span>
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-4 divide-y divide-slate-100">
                {benefitRequests.map((req) => {
                  // Determina etapa exata
                  let etapaLabel = 'Em Triagem'
                  let etapaBadgeVariant: 'default' | 'secondary' | 'destructive' | 'outline' =
                    'secondary'
                  let etapaBadgeClass = 'bg-amber-100 text-amber-800 border-amber-300'
                  let motivoReprovacao: string | null = null

                  if (req.status === 'rejeitada') {
                    etapaLabel = 'Reprovado'
                    etapaBadgeVariant = 'destructive'
                    etapaBadgeClass = 'bg-red-100 text-red-800 border-red-300'
                    motivoReprovacao =
                      req.motivo_decisao ||
                      req.aprovacao2_observacao ||
                      req.aprovacao1_observacao ||
                      'Pedido não atendeu aos critérios estatutários.'
                  } else if (req.status === 'aprovada') {
                    etapaLabel = 'Aprovado (Concluído)'
                    etapaBadgeVariant = 'default'
                    etapaBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  } else if (req.triagem_status !== 'aprovada') {
                    etapaLabel = 'Em Triagem (Atendimento)'
                    etapaBadgeClass = 'bg-blue-100 text-blue-800 border-blue-300'
                  } else if (req.aprovacao1_status !== 'aprovada') {
                    etapaLabel = 'Aguardando 1ª Aprovação (Diretoria)'
                    etapaBadgeClass = 'bg-purple-100 text-purple-800 border-purple-300'
                  } else if (req.aprovacao2_status !== 'aprovada') {
                    etapaLabel = 'Aguardando 2ª Aprovação (Diretoria)'
                    etapaBadgeClass = 'bg-amber-100 text-amber-800 border-amber-300'
                  }

                  const tipoFormatado =
                    req.tipo === 'funeral_conjuge'
                      ? 'Auxílio Funeral do Cônjuge'
                      : req.tipo === 'natalidade'
                        ? 'Auxílio Natalidade'
                        : req.tipo === 'solidariedade'
                          ? 'Auxílio Solidariedade'
                          : 'Auxílio Funeral do Titular'

                  return (
                    <div key={req.id} className="py-3.5 first:pt-0 last:pb-0 text-xs space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{tipoFormatado}</span>
                          <span className="text-slate-400">&bull;</span>
                          <span className="text-slate-500">
                            Protocolado em {new Date(req.created).toLocaleDateString('pt-BR')}
                          </span>
                        </div>
                        <Badge className={`${etapaBadgeClass} text-[11px] font-semibold`}>
                          {etapaLabel}
                        </Badge>
                      </div>

                      {/* Timeline do fluxo de 2 aprovações */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded border border-slate-200">
                        {/* 1. Triagem */}
                        <div className="flex items-center gap-2">
                          {req.triagem_status === 'aprovada' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : req.triagem_status === 'reprovada' ? (
                            <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                          )}
                          <div>
                            <p className="font-semibold text-slate-700">1. Triagem</p>
                            <p className="text-[10px] text-slate-500">
                              {req.triagem_status === 'aprovada'
                                ? `Conferida em ${req.triagem_data ? new Date(req.triagem_data).toLocaleDateString('pt-BR') : '—'}`
                                : req.triagem_status === 'reprovada'
                                  ? 'Reprovada na triagem'
                                  : 'Aguardando conferência'}
                            </p>
                          </div>
                        </div>

                        {/* 2. 1ª Aprovação */}
                        <div className="flex items-center gap-2">
                          {req.aprovacao1_status === 'aprovada' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : req.aprovacao1_status === 'reprovada' ? (
                            <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <div>
                            <p className="font-semibold text-slate-700">2. 1ª Aprovação</p>
                            <p className="text-[10px] text-slate-500">
                              {req.aprovacao1_status === 'aprovada'
                                ? `Aprovada (${req.aprovacao1_diretor_nome || 'Diretor'})`
                                : req.aprovacao1_status === 'reprovada'
                                  ? 'Reprovada'
                                  : 'Aguardando 1º Diretor'}
                            </p>
                          </div>
                        </div>

                        {/* 3. 2ª Aprovação */}
                        <div className="flex items-center gap-2">
                          {req.aprovacao2_status === 'aprovada' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : req.aprovacao2_status === 'reprovada' ? (
                            <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                          <div>
                            <p className="font-semibold text-slate-700">3. 2ª Aprovação</p>
                            <p className="text-[10px] text-slate-500">
                              {req.aprovacao2_status === 'aprovada'
                                ? `Aprovada (${req.aprovacao2_diretor_nome || 'Diretor'})`
                                : req.aprovacao2_status === 'reprovada'
                                  ? 'Reprovada'
                                  : 'Aguardando 2º Diretor'}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Detalhes de valores */}
                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 pt-1">
                        {req.valor_aprovado !== undefined &&
                        req.valor_aprovado !== null &&
                        req.valor_aprovado > 0 ? (
                          <span className="text-emerald-700 font-medium">
                            Valor do Benefício:{' '}
                            <strong className="text-emerald-900 font-bold">
                              R${' '}
                              {Number(req.valor_aprovado).toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                              })}
                            </strong>{' '}
                            <span className="text-[10px] text-emerald-800">
                              (Definido na 1ª Aprovação)
                            </span>
                          </span>
                        ) : req.valor_solicitado !== undefined &&
                          req.valor_solicitado !== null &&
                          req.valor_solicitado > 0 ? (
                          <span>
                            Valor do Benefício:{' '}
                            <strong className="text-slate-800">
                              R${' '}
                              {Number(req.valor_solicitado).toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                              })}
                            </strong>{' '}
                            <span className="text-[10px] text-slate-500">
                              (Referência registrada)
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-600">
                            Valor do Benefício:{' '}
                            <span className="italic font-medium text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                              A ser definido pela Diretoria
                            </span>
                          </span>
                        )}
                        {req.assinatura_solicitante && (
                          <span className="text-teal-700 font-medium flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Assinatura do solicitante arquivada
                          </span>
                        )}
                      </div>

                      {/* Motivo em caso de reprovação */}
                      {motivoReprovacao && (
                        <div className="bg-red-50 border border-red-200 rounded p-2 text-[11px] text-red-800">
                          <span className="font-bold">Motivo da Reprovação: </span>
                          <span>{motivoReprovacao}</span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* MODAL DE REQUERIMENTO DE BENEFÍCIOS (FUNERAL CÔNJUGE, NATALIDADE, SOLIDARIEDADE) */}
      {member && (
        <BenefitRequestModal
          isOpen={benefitModalOpen}
          onClose={() => setBenefitModalOpen(false)}
          member={member}
          initialTipo={activeBenefitTipo}
          onSuccess={() => member && reloadBenefitRequests(member.cpf)}
        />
      )}

      {/* MODAL SOLICITAR EXCLUSÃO DO QUADRO ASSOCIATIVO */}
      {member && (
        <PortalSolicitarExclusaoModal
          open={solicitarExclusaoModalOpen}
          onOpenChange={setSolicitarExclusaoModalOpen}
          member={member}
        />
      )}

      {/* MODAL OFICIAL ICATU SEGUROS (AUXÍLIO FUNERAL DO TITULAR) */}
      {member && (
        <IcatuFuneralTitularModal
          isOpen={icatuModalOpen}
          onClose={() => setIcatuModalOpen(false)}
          member={member}
          dependents={dependents}
        />
      )}

      {/* MODAL DE ENVIO DO LINK PÚBLICO POR E-MAIL */}
      <SendFuneralEmailModal
        isOpen={sendFuneralEmailModalOpen}
        onClose={() => setSendFuneralEmailModalOpen(false)}
        member={member}
      />
    </div>
  )
}
