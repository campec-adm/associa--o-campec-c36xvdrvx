import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Scale,
  Plus,
  Search,
  Download,
  ShieldAlert,
  Loader2,
  Calendar,
  Mail,
  UserCheck,
  FileText,
  AlertCircle,
  Clock,
  ChevronRight,
  Filter,
  FileSpreadsheet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { LegalCase, LegalCaseStatus, LegalCaseTipo, Member } from '@/types/association'
import {
  getLegalCases,
  exportLegalCasesToCsv,
  exportLegalCasesToXlsx,
  batchGetMemberAdimplencia,
  AdimplenciaStatus,
  findLegalCaseByCpf,
  findLegalCasesByCpf,
} from '@/services/legalCases'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { searchMembersAutocomplete } from '@/services/diretoria'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import AdimplenciaBadge from '@/components/legal/AdimplenciaBadge'
import NewLegalCaseModal from '@/components/legal/NewLegalCaseModal'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { isUserDiretoriaOrAdmin } from '@/services/notifications'
import LegalLegacyImportModal from '@/components/legal/LegalLegacyImportModal'
import { Upload } from 'lucide-react'

export default function LegalCasesPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { toast } = useToast()

  const [cases, setCases] = useState<LegalCase[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)

  // Filtros
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('todos')
  const [tipoFilter, setTipoFilter] = useState<string>('todos')

  // Cache de adimplência por ID/CPF do associado
  const [adimplenciaMap, setAdimplenciaMap] = useState<Record<string, AdimplenciaStatus>>({})

  // Modal Novo Caso e Permissão
  const { user, perfil } = useAuth()
  const isAdmin = perfil === 'admin'
  const isProfissional = perfil === 'profissional'
  const [isDiretoria, setIsDiretoria] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true
    if (user && perfil !== 'admin') {
      isUserDiretoriaOrAdmin(user.member_cpf, perfil)
        .then((res) => {
          if (active) setIsDiretoria(res)
        })
        .catch(() => {
          if (active) setIsDiretoria(false)
        })
    } else {
      setIsDiretoria(false)
    }
    return () => {
      active = false
    }
  }, [user, perfil])

  // Guarda adicional em nível de página com redirecionamento e toast
  useEffect(() => {
    // Admin e Profissional têm acesso direto garantido, não aguardam diretoria
    if (isAdmin || isProfissional) {
      return
    }

    if (isDiretoria === null) {
      return // Aguarda verificação da diretoria para outros perfis
    }

    const hasAccess = Boolean(isDiretoria)
    if (!hasAccess) {
      toast({
        title: 'Acesso restrito',
        description:
          'A consulta aos dados jurídicos é permitida exclusivamente à diretoria e ao profissional responsável.',
        variant: 'destructive',
      })
      navigate('/servicos', { replace: true })
    }
  }, [isAdmin, isProfissional, isDiretoria, navigate, toast])

  const [newCaseModalOpen, setNewCaseModalOpen] = useState(false)
  const [legacyImportModalOpen, setLegacyImportModalOpen] = useState(false)
  const [initialMemberForModal, setInitialMemberForModal] = useState<Member | null>(null)
  const [initialCpfForModal, setInitialCpfForModal] = useState<string>('')
  const [initialNomeForModal, setInitialNomeForModal] = useState<string>('')
  const [fromAgendaModal, setFromAgendaModal] = useState(false)

  // Modal de Seleção quando houver múltiplos casos para o mesmo CPF da Agenda
  const [multipleCasesModalOpen, setMultipleCasesModalOpen] = useState(false)
  const [candidateCases, setCandidateCases] = useState<LegalCase[]>([])
  const [candidateMemberName, setCandidateMemberName] = useState('')
  const [candidateCpf, setCandidateCpf] = useState('')

  // Carregar casos
  const fetchCases = useCallback(async () => {
    setLoading(true)
    let fetchedCases: LegalCase[] = []
    try {
      const res = await getLegalCases({
        search,
        status: statusFilter,
        tipo: tipoFilter,
        perPage: 100,
      })
      fetchedCases = res.items
      setCases(fetchedCases)
    } catch (err) {
      console.error('Erro ao buscar casos jurídicos:', err)
      toast({
        title: 'Erro ao carregar',
        description: 'Não foi possível carregar os casos jurídicos.',
        variant: 'destructive',
      })
      setLoading(false)
      return
    } finally {
      setLoading(false)
    }

    // Carregar adimplência em LOTE otimizado (sem rajada de chamadas ao backend)
    try {
      const targets = fetchedCases.map((c) => ({
        key: c.member || c.member_cpf || c.id,
        memberId: c.member || c.expand?.member?.id,
        memberObj: c.expand?.member,
      }))
      const map = await batchGetMemberAdimplencia(targets)
      setAdimplenciaMap((prev) => ({ ...prev, ...map }))
    } catch (err) {
      console.warn('Erro ao carregar adimplência da lista em lote:', err)
    }
  }, [search, statusFilter, tipoFilter, toast])

  useEffect(() => {
    fetchCases()
  }, [fetchCases])

  // Tratar parâmetro ?cpf= vindo da Gestão da Agenda (/servicos)
  useEffect(() => {
    const cpfParam = searchParams.get('cpf')
    if (!cpfParam) return

    const handleAgendaParam = async () => {
      const clean = normalizeCpf(cpfParam)
      if (!clean) return

      // 1. Verificar se já existem casos cadastrados para este CPF
      try {
        const matchingCases = await findLegalCasesByCpf(clean)

        if (matchingCases.length > 1) {
          // Mais de um caso: abrir modal de seleção com a lista de casos do associado
          const targetName =
            searchParams.get('nome') || matchingCases[0]?.member_nome || 'Associado'
          setCandidateCases(matchingCases)
          setCandidateMemberName(targetName)
          setCandidateCpf(clean)
          setMultipleCasesModalOpen(true)

          // Limpa query param para não reabrir em loop
          searchParams.delete('cpf')
          searchParams.delete('nome')
          setSearchParams(searchParams, { replace: true })
          return
        }

        if (matchingCases.length === 1) {
          // Exatamente um caso: manter comportamento atual de abrir direto
          const singleCase = matchingCases[0]
          toast({
            title: 'Caso localizado',
            description: `Abrindo caso jurídico de ${singleCase.member_nome}.`,
          })
          searchParams.delete('cpf')
          searchParams.delete('nome')
          setSearchParams(searchParams, { replace: true })
          navigate(`/juridico/${singleCase.id}`)
          return
        }

        // 2. Não existe caso: abrir direto o modal de novo caso pré-preenchido
        const nomeParam = searchParams.get('nome') || ''
        let foundMem: Member | null = null
        try {
          const suggestions = await searchMembersAutocomplete(clean)
          foundMem = suggestions.find((s) => normalizeCpf(s.cpf || '') === clean) || null
        } catch {
          // ignore
        }

        setInitialMemberForModal(foundMem)
        setInitialCpfForModal(formatCpf(clean))
        setInitialNomeForModal(nomeParam || foundMem?.nome || '')
        setFromAgendaModal(true)
        setNewCaseModalOpen(true)

        // Limpa query param
        searchParams.delete('cpf')
        searchParams.delete('nome')
        setSearchParams(searchParams, { replace: true })
      } catch (err) {
        console.warn('Erro ao processar redirecionamento da agenda:', err)
      }
    }

    handleAgendaParam()
  }, [searchParams, setSearchParams, navigate, toast])

  // Exportação CSV
  const handleExportCsv = async () => {
    setExporting(true)
    try {
      const { totalExported, fileName } = await exportLegalCasesToCsv(cases)
      toast({
        title: 'Exportação concluída',
        description: `${totalExported} caso(s) exportado(s) com sucesso no arquivo ${fileName}.`,
      })
    } catch (err: unknown) {
      console.error('Erro na exportação CSV:', err)
      toast({
        title: 'Falha na exportação',
        description: err instanceof Error ? err.message : 'Não foi possível gerar o arquivo CSV.',
        variant: 'destructive',
      })
    } finally {
      setExporting(false)
    }
  }

  // 0.0.442 — Exportação XLSX (mesmos dados/recortes do CSV)
  const handleExportXlsx = async () => {
    setExporting(true)
    try {
      const { totalExported, fileName } = await exportLegalCasesToXlsx(cases)
      toast({
        title: 'Exportação concluída',
        description: `${totalExported} caso(s) exportado(s) com sucesso no arquivo ${fileName}.`,
      })
    } catch (err: unknown) {
      console.error('Erro na exportação XLSX:', err)
      toast({
        title: 'Falha na exportação',
        description: err instanceof Error ? err.message : 'Não foi possível gerar o arquivo XLSX.',
        variant: 'destructive',
      })
    } finally {
      setExporting(false)
    }
  }

  // Estatísticas do cabeçalho
  const stats = useMemo(() => {
    const total = cases.length
    const abertos = cases.filter((c) => c.status === 'aberto').length
    const acompanhamento = cases.filter((c) => c.status === 'acompanhamento').length
    const concluidos = cases.filter((c) => c.status === 'concluido').length
    const consultas = cases.filter((c) => c.tipo === 'consulta').length
    const processos = cases.filter((c) => c.tipo === 'processo').length
    return { total, abertos, acompanhamento, concluidos, consultas, processos }
  }, [cases])

  const getStatusBadge = (status: LegalCaseStatus) => {
    switch (status) {
      case 'aberto':
        return (
          <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-semibold text-xs">
            Aberto
          </Badge>
        )
      case 'acompanhamento':
        return (
          <Badge className="bg-blue-100 text-blue-900 border-blue-300 font-semibold text-xs">
            Acompanhamento
          </Badge>
        )
      case 'concluido':
        return (
          <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 font-semibold text-xs">
            Concluído
          </Badge>
        )
      case 'arquivado':
        return (
          <Badge className="bg-slate-100 text-slate-700 border-slate-300 font-semibold text-xs">
            Arquivado
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-200">
              <Scale className="h-6 w-6 text-teal-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#0F3A4D]">
                Departamento Jurídico
              </h1>
              <p className="text-xs text-slate-500">
                Controle administrativo de atendimentos, consultas e processos dos associados.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLegacyImportModalOpen(true)}
              className="text-xs gap-1.5 border-teal-300 hover:bg-teal-50 text-teal-900 font-semibold"
            >
              <Upload className="h-3.5 w-3.5 text-teal-700" />
              Importar carga legada
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={exporting || cases.length === 0}
            className="text-xs gap-1.5 border-slate-300 hover:bg-slate-50 text-slate-700"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 text-slate-600" />
            )}
            Exportar CSV
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportXlsx}
            disabled={exporting || cases.length === 0}
            className="text-xs gap-1.5 border-emerald-300 hover:bg-emerald-50 text-emerald-800"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            )}
            Exportar XLS
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => {
              setInitialMemberForModal(null)
              setInitialCpfForModal('')
              setInitialNomeForModal('')
              setFromAgendaModal(false)
              setNewCaseModalOpen(true)
            }}
            className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 shadow-sm font-semibold"
          >
            <Plus className="h-4 w-4" />
            Novo Caso
          </Button>
        </div>
      </div>

      {/* Nota Obrigatória de Sigilo */}
      <div className="rounded-lg bg-amber-50/80 border border-amber-200/90 p-3.5 text-xs text-amber-950 flex items-start gap-3 shadow-xs">
        <ShieldAlert className="h-4.5 w-4.5 text-amber-700 shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <span className="font-bold uppercase tracking-wide text-amber-900 block mb-0.5 text-[11px]">
            Nota de Sigilo Profissional
          </span>
          <p>
            Controle administrativo — documentos e peças dos processos permanecem no sistema do
            Departamento Jurídico (sigilosos).
          </p>
        </div>
      </div>

      {/* Cards de Resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="shadow-xs border-slate-200">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-slate-500 uppercase block">
              Total Casos
            </span>
            <span className="text-xl font-bold text-[#0F3A4D] mt-0.5 block">{stats.total}</span>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-amber-200 bg-amber-50/30">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-amber-700 uppercase block">Abertos</span>
            <span className="text-xl font-bold text-amber-900 mt-0.5 block">{stats.abertos}</span>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-blue-200 bg-blue-50/30">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-blue-700 uppercase block">Em Acomp.</span>
            <span className="text-xl font-bold text-blue-900 mt-0.5 block">
              {stats.acompanhamento}
            </span>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-emerald-200 bg-emerald-50/30">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-emerald-700 uppercase block">
              Concluídos
            </span>
            <span className="text-xl font-bold text-emerald-900 mt-0.5 block">
              {stats.concluidos}
            </span>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-slate-200">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-slate-500 uppercase block">
              Consultas
            </span>
            <span className="text-xl font-bold text-slate-800 mt-0.5 block">{stats.consultas}</span>
          </CardContent>
        </Card>

        <Card className="shadow-xs border-slate-200">
          <CardContent className="p-3.5">
            <span className="text-[11px] font-medium text-slate-500 uppercase block">
              Processos
            </span>
            <span className="text-xl font-bold text-slate-800 mt-0.5 block">{stats.processos}</span>
          </CardContent>
        </Card>
      </div>

      {/* Barra de Filtros e Busca */}
      <Card className="shadow-xs border-slate-200">
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {/* Campo de Busca */}
            <div className="md:col-span-2 relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome do associado, CPF, processo ou assunto..."
                className="pl-9 text-xs bg-white h-9"
              />
            </div>

            {/* Filtro de Tipo */}
            <div>
              <Select value={tipoFilter} onValueChange={setTipoFilter}>
                <SelectTrigger className="text-xs h-9 bg-white">
                  <SelectValue placeholder="Tipo de demanda" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="consulta">Somente Consultas</SelectItem>
                  <SelectItem value="processo">Somente Processos</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Filtro de Status */}
            <div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="text-xs h-9 bg-white">
                  <SelectValue placeholder="Status do caso" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os status</SelectItem>
                  <SelectItem value="aberto">Abertos</SelectItem>
                  <SelectItem value="acompanhamento">Em Acompanhamento</SelectItem>
                  <SelectItem value="concluido">Concluídos</SelectItem>
                  <SelectItem value="arquivado">Arquivados</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Lista / Tabela de Casos */}
      <Card className="shadow-xs border-slate-200 overflow-hidden">
        <CardHeader className="bg-slate-50/70 border-b border-slate-200 py-3 px-4 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <FileText className="h-4 w-4 text-teal-700" />
            <span>Casos e Atendimentos Jurídicos ({cases.length})</span>
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={fetchCases}
            disabled={loading}
            className="h-7 text-xs text-slate-500 hover:text-slate-800"
          >
            {loading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
            Atualizar
          </Button>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 text-center text-slate-400 space-y-2">
              <Loader2 className="h-7 w-7 animate-spin mx-auto text-teal-600" />
              <p className="text-xs">Carregando casos jurídicos...</p>
            </div>
          ) : cases.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-2">
              <Scale className="h-8 w-8 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-600">
                Nenhum caso jurídico encontrado
              </p>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Não há registros com os filtros selecionados. Crie um novo caso ou limpe os campos
                de busca.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100/70 text-slate-600 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Associado / Requerente</th>
                    <th className="py-3 px-3">Adimplência</th>
                    <th className="py-3 px-3">Tipo</th>
                    <th className="py-3 px-3">Assunto</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Inclusão</th>
                    <th className="py-3 px-3">Último Evento</th>
                    <th className="py-3 px-3 text-center">Histórico</th>
                    <th className="py-3 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cases.map((c) => {
                    const key = c.member || c.member_cpf || c.id
                    const adimp = adimplenciaMap[key]

                    return (
                      <tr
                        key={c.id}
                        onClick={() => navigate(`/juridico/${c.id}`)}
                        className="hover:bg-teal-50/40 cursor-pointer transition-colors group"
                      >
                        {/* Associado (Nome + CPF) */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 group-hover:text-teal-900">
                            {c.member_nome}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {c.member_cpf ? formatCpf(c.member_cpf) : 'CPF não informado'}
                          </div>
                          {c.criado_a_partir_da_agenda && (
                            <span className="inline-block mt-1 text-[9px] font-bold uppercase tracking-wider text-teal-700 bg-teal-50 px-1.5 py-0.2 rounded border border-teal-200">
                              Origem: Agenda
                            </span>
                          )}
                        </td>

                        {/* Badge de Adimplência */}
                        <td className="py-3 px-3">
                          <AdimplenciaBadge statusInfo={adimp} />
                        </td>

                        {/* Tipo (Consulta ou Processo) */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {c.tipo === 'processo' ? (
                            <div>
                              <Badge className="bg-purple-50 text-purple-800 border-purple-200 font-semibold text-[11px]">
                                Processo
                              </Badge>
                              {c.numero_processo && (
                                <div className="text-[10px] text-slate-500 font-mono mt-0.5 line-clamp-1 max-w-[130px]">
                                  {c.numero_processo}
                                </div>
                              )}
                            </div>
                          ) : (
                            <Badge className="bg-slate-100 text-slate-700 border-slate-200 font-semibold text-[11px]">
                              Consulta
                            </Badge>
                          )}
                        </td>

                        {/* Assunto */}
                        <td className="py-3 px-3 max-w-[240px]">
                          <p className="line-clamp-2 text-slate-800 font-medium">{c.assunto}</p>
                        </td>

                        {/* Status */}
                        <td className="py-3 px-3 whitespace-nowrap">{getStatusBadge(c.status)}</td>

                        {/* Data de Inclusão */}
                        <td className="py-3 px-3 whitespace-nowrap text-slate-700 font-medium">
                          <div className="flex items-center gap-1 text-[11px]">
                            <Calendar className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>
                              {c.data_inclusao_original
                                ? new Date(c.data_inclusao_original).toLocaleDateString('pt-BR')
                                : c.created
                                  ? new Date(c.created).toLocaleDateString('pt-BR')
                                  : '—'}
                            </span>
                          </div>
                        </td>

                        {/* Último Evento */}
                        <td className="py-3 px-3 max-w-[190px]">
                          {c.ultimoEvento ? (
                            <div>
                              <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                                {c.ultimoEvento.tipo === 'email' ? (
                                  <Mail className="h-3 w-3 text-blue-600 shrink-0" />
                                ) : (
                                  <UserCheck className="h-3 w-3 text-emerald-600 shrink-0" />
                                )}
                                <span className="capitalize">{c.ultimoEvento.tipo}</span>
                                <span className="text-slate-400 font-normal">
                                  &bull; {new Date(c.ultimoEvento.data).toLocaleDateString('pt-BR')}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                                {c.ultimoEvento.descricao}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Sem eventos</span>
                          )}
                        </td>

                        {/* Contadores */}
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                            <span title="Atendimentos">{c.eventCount?.atendimentos ?? 0} at.</span>
                            &bull;
                            <span title="E-mails">{c.eventCount?.emails ?? 0} e-mails</span>
                          </span>
                        </td>

                        {/* Ação */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              navigate(`/juridico/${c.id}`)
                            }}
                            className="h-7 text-xs font-semibold text-teal-800 hover:text-teal-950 hover:bg-teal-100/60 gap-1 px-2"
                          >
                            <span>Abrir</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal de Seleção de Caso (quando houver múltiplos casos para o associado da Agenda) */}
      <Dialog open={multipleCasesModalOpen} onOpenChange={setMultipleCasesModalOpen}>
        <DialogContent className="max-w-[720px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="h-5 w-5 text-teal-700" />
                <span>Casos Jurídicos do Associado</span>
              </div>
              <Badge className="bg-teal-50 text-teal-900 border-teal-200 text-xs">
                {candidateCases.length} casos encontrados
              </Badge>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                  Associado / Agendado
                </span>
                <span className="font-bold text-slate-900 text-sm">{candidateMemberName}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                  CPF
                </span>
                <span className="font-mono text-slate-800 font-semibold">
                  {candidateCpf ? formatCpf(candidateCpf) : 'Não informado'}
                </span>
              </div>
            </div>

            <p className="text-slate-600">
              Foram localizados múltiplos registros de consulta ou processo para este associado.
              Selecione qual caso deseja visualizar:
            </p>

            <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {candidateCases.map((c, idx) => {
                const dataInclusao = c.data_inclusao_original
                  ? new Date(c.data_inclusao_original).toLocaleDateString('pt-BR')
                  : c.created
                    ? new Date(c.created).toLocaleDateString('pt-BR')
                    : '—'

                return (
                  <div
                    key={c.id}
                    onClick={() => {
                      setMultipleCasesModalOpen(false)
                      navigate(`/juridico/${c.id}`)
                    }}
                    className="p-3.5 hover:bg-teal-50/60 cursor-pointer transition-colors flex items-center justify-between gap-3 group"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {idx === 0 && (
                          <Badge className="bg-emerald-100 text-emerald-900 border-emerald-300 text-[10px] font-bold">
                            Mais recente
                          </Badge>
                        )}
                        <Badge
                          className={
                            c.tipo === 'processo'
                              ? 'bg-purple-50 text-purple-800 border-purple-200 text-[10px]'
                              : 'bg-teal-50 text-teal-800 border-teal-200 text-[10px]'
                          }
                        >
                          {c.tipo === 'processo' ? 'Processo' : 'Consulta'}
                        </Badge>
                        {getStatusBadge(c.status)}
                        {c.status_origem && (
                          <span className="text-[10px] text-slate-400 font-medium">
                            ({c.status_origem})
                          </span>
                        )}
                      </div>

                      <div className="font-semibold text-slate-900 group-hover:text-teal-900 text-xs">
                        {c.assunto}
                      </div>

                      <div className="flex items-center gap-4 text-[11px] text-slate-500">
                        <span>
                          Inclusão: <strong>{dataInclusao}</strong>
                        </span>
                        {c.registrado_por && (
                          <span>
                            Responsável: <strong>{c.registrado_por}</strong>
                          </span>
                        )}
                        {c.numero_processo && (
                          <span className="font-mono">
                            Proc: <strong>{c.numero_processo}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs font-semibold border-teal-300 text-teal-800 hover:bg-teal-100/70 shrink-0 gap-1"
                      onClick={(e) => {
                        e.stopPropagation()
                        setMultipleCasesModalOpen(false)
                        navigate(`/juridico/${c.id}`)
                      }}
                    >
                      <span>Abrir</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )
              })}
            </div>
          </div>

          <DialogFooter className="flex flex-row items-center justify-between sm:justify-between pt-2 border-t border-slate-100">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setMultipleCasesModalOpen(false)
                setInitialCpfForModal(formatCpf(candidateCpf))
                setInitialNomeForModal(candidateMemberName)
                setFromAgendaModal(true)
                setNewCaseModalOpen(true)
              }}
              className="text-xs text-teal-800 border-teal-300 hover:bg-teal-50 gap-1"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Criar Novo Caso</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMultipleCasesModalOpen(false)}
              className="text-xs text-slate-600"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Criar Novo Caso */}
      <NewLegalCaseModal
        open={newCaseModalOpen}
        onOpenChange={setNewCaseModalOpen}
        onSuccess={(caseId) => {
          fetchCases()
          navigate(`/juridico/${caseId}`)
        }}
        initialMember={initialMemberForModal}
        initialCpf={initialCpfForModal}
        initialNome={initialNomeForModal}
        fromAgenda={fromAgendaModal}
      />

      {/* Modal de Importação de Carga Legada */}
      {isAdmin && (
        <LegalLegacyImportModal
          open={legacyImportModalOpen}
          onOpenChange={setLegacyImportModalOpen}
          onImportComplete={() => {
            fetchCases()
          }}
        />
      )}
    </div>
  )
}
