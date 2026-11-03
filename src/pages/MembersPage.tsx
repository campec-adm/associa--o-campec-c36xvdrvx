import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Users,
  UserPlus,
  FileSpreadsheet,
  FolderArchive,
  Search,
  Eye,
  Edit2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Building,
  UserCheck,
  X,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { getMembers } from '@/services/members'
import { searchExcluidos } from '@/services/excluidos'
import { Member, Excluido } from '@/types/association'
import { CsvImportModal } from '@/components/CsvImportModal'
import { MemberModal } from '@/components/MemberModal'
import { DocumentBatchImportModal } from '@/components/DocumentBatchImportModal'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { normalizeCpf, formatCpf } from '@/lib/cpf'

export default function MembersPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { toast } = useToast()

  // Campo de busca
  const [search, setSearch] = useState(searchParams.get('q') || '')
  const [loading, setLoading] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  // Resultados
  const [membersMatch, setMembersMatch] = useState<Member[]>([])
  const [excluidosMatch, setExcluidosMatch] = useState<Excluido[]>([])

  // Modais de ação do topo
  const [csvModalOpen, setCsvModalOpen] = useState(false)
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [batchDocModalOpen, setBatchDocModalOpen] = useState(false)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)

  const searchInputRef = useRef<HTMLInputElement>(null)

  // Foco automático no campo de busca ao abrir a página
  useEffect(() => {
    searchInputRef.current?.focus()
  }, [])

  // Sincroniza se o parâmetro `q` mudar na URL
  useEffect(() => {
    const urlQ = searchParams.get('q')
    if (urlQ !== null && urlQ !== search) {
      setSearch(urlQ)
    }
  }, [searchParams])

  // Função principal de busca
  const executeSearch = useCallback(
    async (term: string, autoNavigateIfSingle = false) => {
      const trimmed = term.trim()
      if (!trimmed) {
        setHasSearched(false)
        setMembersMatch([])
        setExcluidosMatch([])
        setSearchParams({})
        return
      }

      try {
        setLoading(true)
        setHasSearched(true)
        setSearchParams({ q: trimmed })

        // 1. Busca associados ativos (busca flexível por nome, CPF ou e-mail)
        // Busca até 15 resultados relevantes
        const cleanCpf = normalizeCpf(trimmed)
        const res = await getMembers(1, 15, trimmed, undefined, undefined, 'nome')

        let activeItems = res.items

        // Se a busca parecer CPF limpo e não retornou nada com o texto cru, tenta com o CPF normalizado
        if (activeItems.length === 0 && cleanCpf && cleanCpf.length >= 8 && cleanCpf !== trimmed) {
          const resCpf = await getMembers(1, 15, cleanCpf, undefined, undefined, 'nome')
          activeItems = resCpf.items
        }

        setMembersMatch(activeItems)

        // 2. Se não encontrou ativos ou para termos com mais de 2 caracteres, checa se está na base de excluídos
        let excluidosFound: Excluido[] = []
        if (activeItems.length === 0 && trimmed.length >= 2) {
          excluidosFound = await searchExcluidos(trimmed, 5)
        }
        setExcluidosMatch(excluidosFound)

        // 3. Se solicitado auto-redirecionamento quando houver correspondência exata/única
        if (autoNavigateIfSingle) {
          if (activeItems.length === 1 && excluidosFound.length === 0) {
            navigate(`/associados/${activeItems[0].id}`)
            return
          }
          if (activeItems.length === 0 && excluidosFound.length === 1) {
            navigate(`/associados/${excluidosFound[0].id}?excluido=true`)
            return
          }
        }
      } catch (err: unknown) {
        console.error('Erro na busca de associados:', err)
        toast({
          title: 'Erro na busca',
          description: 'Não foi possível consultar os associados no momento.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    },
    [navigate, setSearchParams, toast],
  )

  // Submissão manual (Enter ou clique no botão Buscar) -> direciona direto se for único
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!search.trim()) return
    executeSearch(search, true)
  }

  // Limpar busca
  const handleClearSearch = () => {
    setSearch('')
    setHasSearched(false)
    setMembersMatch([])
    setExcluidosMatch([])
    setSearchParams({})
    searchInputRef.current?.focus()
  }

  // Se a tela abriu com ?q=... na URL, executa a busca
  useEffect(() => {
    const initialQ = searchParams.get('q')
    if (initialQ && initialQ.trim()) {
      executeSearch(initialQ, false)
    }
  }, []) // executa uma vez na montagem se tiver query param

  const getVinculoBadge = (v?: string) => {
    if (v === 'funcionario') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#2E9E6B] border border-[#2E9E6B]/30">
          ● Funcionário (Isento)
        </span>
      )
    }
    if (v === 'diretoria') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[#E6F7EF] text-[#0F3A4D] border border-teal-600/30">
          ● Diretoria (Isento)
        </span>
      )
    }
    if (v === 'isencao_adm') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-300/40">
          ● Isenção Adm (Isento)
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">
        Associado
      </span>
    )
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top Banner and Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Users className="h-7 w-7 text-[#2E9E6B]" />
            Localizar Associado
          </h2>
          <p className="text-sm text-slate-500">
            Digite o nome ou CPF para acessar a ficha cadastral e financeira do associado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => setBatchDocModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
          >
            <FolderArchive className="h-4 w-4 text-[#2E9E6B]" />
            Importar Documentos em Lote
          </Button>

          <Button
            onClick={() => setCsvModalOpen(true)}
            variant="outline"
            className="border-teal-700/30 text-[#0F3A4D] hover:bg-teal-50 gap-2 h-10 shadow-sm text-xs"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#2E9E6B]" />
            Importar CSV
          </Button>

          <Button
            onClick={() => navigate('/adesao')}
            className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm text-xs"
            title="Cadastrar novo associado pela ficha oficial de adesão"
          >
            <UserPlus className="h-4 w-4" />
            Novo Associado
          </Button>
        </div>
      </div>

      {/* Hero Search Box */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <form onSubmit={handleSearchSubmit} className="space-y-3">
          <label
            htmlFor="member-search-input"
            className="block text-xs font-bold uppercase tracking-wider text-slate-600"
          >
            Buscar por Nome ou CPF
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <Input
                id="member-search-input"
                ref={searchInputRef}
                placeholder="Ex.: Carlos Silva ou 123.456.789-00..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-11 pr-10 h-12 text-sm sm:text-base bg-slate-50/70 border-slate-300 focus:bg-white focus:border-[#2E9E6B]"
              />
              {search && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-200"
                  title="Limpar busca"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Button
              type="submit"
              disabled={loading || !search.trim()}
              className="bg-[#2E9E6B] hover:bg-[#258257] text-white h-12 px-6 font-semibold shadow-sm text-sm shrink-0 gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Buscando...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Localizar
                </>
              )}
            </Button>
          </div>
          <p className="text-xs text-slate-400">
            Dica: Se houver apenas uma correspondência, você será direcionado imediatamente aos
            detalhes.
          </p>
        </form>
      </div>

      {/* Resultados da Busca (Aparece SOMENTE após buscar) */}
      {hasSearched && (
        <div className="space-y-4 animate-fade-in">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-500 shadow-sm flex flex-col items-center justify-center gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-[#2E9E6B]" />
              <span className="text-sm">Consultando base de associados...</span>
            </div>
          ) : membersMatch.length === 0 && excluidosMatch.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3 shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <Search className="h-6 w-6" />
              </div>
              <h3 className="text-base font-bold text-slate-800">Nenhum associado encontrado</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Não encontramos nenhum associado ativo ou excluído com o termo{' '}
                <strong className="text-slate-700">"{search}"</strong>. Verifique se o nome ou CPF
                foi digitado corretamente.
              </p>
              <div className="pt-2">
                <Button
                  onClick={() => navigate('/adesao')}
                  className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] text-xs h-9 gap-1.5"
                >
                  <UserPlus className="h-4 w-4" />
                  Cadastrar Novo Associado
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Resultados encontrados ({membersMatch.length + excluidosMatch.length}):
                </span>
                <span className="text-xs text-slate-500">
                  Clique em um associado para abrir a ficha completa
                </span>
              </div>

              {/* Lista de Associados Ativos Encontrados */}
              {membersMatch.map((m) => (
                <div
                  key={m.id}
                  onClick={() => navigate(`/associados/${m.id}`)}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-[#2E9E6B] hover:bg-teal-50/40 cursor-pointer transition-all duration-150 group"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate(`/associados/${m.id}`)
                    }
                  }}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#0F3A4D] text-base group-hover:text-[#2E9E6B] transition-colors">
                          {m.nome}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                          ● Ativo
                        </span>
                        {getVinculoBadge(m.vinculo)}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          <strong>CPF:</strong>{' '}
                          <span className="font-mono">
                            {m.cpf ? formatCpf(m.cpf) : 'Não informado'}
                          </span>
                        </span>
                        {m.telefone && (
                          <span>
                            <strong>Tel:</strong> {m.telefone}
                          </span>
                        )}
                        {m.cidade && (
                          <span>
                            <strong>Cidade:</strong> {m.cidade}/{m.estado || 'SP'}
                          </span>
                        )}
                        {m.categoria && (
                          <span>
                            <strong>Cat:</strong> {getCategoriaLabel(m.categoria, true)}
                          </span>
                        )}
                        <span>
                          <strong>Mensalidade:</strong>{' '}
                          {m.vinculo === 'funcionario' ||
                          m.vinculo === 'diretoria' ||
                          m.vinculo === 'isencao_adm'
                            ? 'Isento'
                            : `R$ ${(m.valormensal || 0).toFixed(2)}`}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedMember(m)
                          setMemberModalOpen(true)
                        }}
                        className="h-9 text-xs text-slate-700 hover:bg-slate-100 gap-1"
                        title="Editar Cadastro"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                        Editar
                      </Button>

                      <Button
                        size="sm"
                        onClick={() => navigate(`/associados/${m.id}`)}
                        className="h-9 text-xs bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-1.5 shadow-sm"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Ver Detalhes
                        <ArrowRight className="h-3.5 w-3.5 ml-0.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Registros encontrados na base de excluídos */}
              {excluidosMatch.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-xs font-semibold text-rose-800 uppercase tracking-wider flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-rose-600" />
                    Registros encontrados na Base de Excluídos:
                  </div>

                  {excluidosMatch.map((exc) => {
                    const dataFmt = exc.data_exclusao
                      ? new Date(exc.data_exclusao).toLocaleDateString('pt-BR')
                      : 'Data não informada'
                    const motFmt = exc.motivo || 'motivo não informado'

                    return (
                      <div
                        key={exc.id}
                        onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                        className="rounded-xl border-2 border-rose-300 bg-rose-50/90 p-4 shadow-sm hover:bg-rose-100/80 cursor-pointer transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-rose-950 text-sm sm:text-base">
                                {exc.nome}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-200 text-rose-900 border border-rose-400">
                                ● Associado Excluído
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-rose-800">
                              Excluído por {motFmt} em {dataFmt}
                              {exc.operador ? ` (Operador: ${exc.operador})` : ''}
                            </p>
                            <p className="text-[11px] text-rose-700 font-mono">
                              CPF: {exc.cpf ? formatCpf(exc.cpf) : 'Não informado'} | Controle:{' '}
                              {exc.controle || '-'}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/associados/${exc.id}?excluido=true`)}
                            className="border-rose-300 text-rose-900 hover:bg-rose-200 text-xs h-9 shrink-0 gap-1.5 self-end sm:self-center"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Ver Ficha Histórica
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal Importar CSV */}
      <CsvImportModal
        open={csvModalOpen}
        onOpenChange={setCsvModalOpen}
        onSuccess={() => {
          if (search.trim()) executeSearch(search, false)
        }}
      />

      {/* Modal Importador de Documentos em Lote */}
      <DocumentBatchImportModal
        open={batchDocModalOpen}
        onOpenChange={setBatchDocModalOpen}
        onSuccess={() => {
          if (search.trim()) executeSearch(search, false)
        }}
      />

      {/* Modal Editar Associado (se o usuário clicar no botão editar do resultado) */}
      <MemberModal
        open={memberModalOpen && !!selectedMember}
        onOpenChange={(open) => {
          setMemberModalOpen(open)
          if (!open) setSelectedMember(null)
        }}
        memberToEdit={selectedMember}
        onSuccess={() => {
          if (search.trim()) executeSearch(search, false)
        }}
      />
    </div>
  )
}
