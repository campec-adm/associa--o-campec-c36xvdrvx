import React, { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { EmbeddedCameraCapture } from '@/components/EmbeddedCameraCapture'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'

import {
  DoorOpen,
  Search,
  UserPlus,
  Camera,
  Upload,
  LogIn,
  LogOut,
  Building2,
  Clock,
  Loader2,
  User,
} from 'lucide-react'
import {
  AccessCandidate,
  AccessDestination,
  AccessLog,
  SOCIO_LABEL,
  anexarFotoAcesso,
  getAccessLogFileUrl,
  getLastDestinoByCpf,
  listAccessDestinations,
  listAccessHistory,
  listOpenAccessLogs,
  registrarEntrada,
  registrarSaida,
  searchAccessCandidates,
} from '@/services/accessControl'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import { useToast } from '@/hooks/use-toast'
import { normalizeText, searchNameSuggestions, type NameSuggestion } from '@/services/accessSearch'

type PainelTab = 'dentro' | 'historico'

const todayYmd = () => {
  const n = new Date()
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(
    n.getDate(),
  ).padStart(2, '0')}`
}

/** Iniciais do nome para o placeholder da foto (ex.: "Maria Silva" → "MS"). */
const iniciaisNome = (nome?: string) => {
  const parts = (nome || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  const first = parts[0][0] || ''
  const last = parts.length > 1 ? parts[parts.length - 1][0] || '' : ''
  return `${first}${last}`.toUpperCase()
}

const AccessPage: React.FC = () => {
  const { user } = useAuth()
  const operadorLogado = user?.nome_completo || user?.name || user?.email || 'Operador'
  const { toast } = useToast()

  const [term, setTerm] = useState('')
  const [suggestions, setSuggestions] = useState<NameSuggestion[]>([])
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [candidates, setCandidates] = useState<AccessCandidate[]>([])
  const [selected, setSelected] = useState<AccessCandidate | null>(null)
  const [destinos, setDestinos] = useState<AccessDestination[]>([])
  const [destinoCodigo, setDestinoCodigo] = useState('')
  const [novoNome, setNovoNome] = useState('')
  const [novoCpf, setNovoCpf] = useState('')
  const [novoFotoFile, setNovoFotoFile] = useState<File | null>(null)
  const [novoFotoPreview, setNovoFotoPreview] = useState<string | null>(null)
  const [novoFotoCapturado, setNovoFotoCapturado] = useState<File | null>(null)
  const [selFotoCapturado, setSelFotoCapturado] = useState<File | null>(null)
  const [selFotoPreview, setSelFotoPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<PainelTab>('dentro')
  const [openLogs, setOpenLogs] = useState<AccessLog[]>([])
  const [historyLogs, setHistoryLogs] = useState<AccessLog[]>([])
  const [histData, setHistData] = useState('')
  const [histNome, setHistNome] = useState('')
  const [exitingLogId, setExitingLogId] = useState<string | null>(null)
  const [photoTargetLog, setPhotoTargetLog] = useState<AccessLog | null>(null)
  const [attachInputRef, setAttachInputRef] = useState<HTMLInputElement | null>(null)
  const [fileInputRef, setFileInputRef] = useState<HTMLInputElement | null>(null)

  const loadPainel = React.useCallback(async () => {
    const [open, hist] = await Promise.all([
      listOpenAccessLogs(),
      listAccessHistory({ dataEntradaDe: histData || undefined, nome: histNome || undefined }),
    ])
    setOpenLogs(open)
    setHistoryLogs(hist)
  }, [histData, histNome])

  useEffect(() => {
    listAccessDestinations().then(setDestinos)
  }, [])

  useEffect(() => {
    loadPainel()
  }, [loadPainel])

  // Sugestões de nomes ao digitar 3+ letras (debounce; ignora respostas antigas)
  useEffect(() => {
    const q = term.trim()
    if (/^\d+$/.test(q) || normalizeText(q).replace(/[^a-z]/g, '').length < 3) {
      setSuggestions([])
      return
    }
    let active = true
    const t = setTimeout(() => {
      searchNameSuggestions(q)
        .then((list) => {
          if (active) setSuggestions(list)
        })
        .catch(() => {
          if (active) setSuggestions([])
        })
    }, 250)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [term])

  const doSearch = async (override?: string) => {
    const q = (override ?? term).trim()
    if (!q) return
    setSuggestOpen(false)
    setSearching(true)
    setSelected(null)
    try {
      const found = await searchAccessCandidates(q)
      setCandidates(found.map(situacaoComDestino))
      setSearched(true)
      if (found.length === 1) {
        handleSelectCandidate(found[0])
      }
    } finally {
      setSearching(false)
    }
  }

  const handleSelectCandidate = (c: AccessCandidate) => {
    setSelected(c)
    setNovoNome(c.nome || '')
    setNovoCpf(c.cpf || '')
    // Pré-seleciona o Destino com o da última entrada da pessoa (se houver histórico
    // em access_logs). Sem histórico, o campo fica livre (primeira opção/vazio).
    // Continua editável: o operador pode trocar o destino antes de gravar.
    const cpfHistorico = normalizeCpf(c.cpf || novoCpf)
    if (!cpfHistorico) return
    getLastDestinoByCpf(cpfHistorico)
      .then((ultimo) => {
        if (ultimo) setDestinoCodigo(ultimo)
      })
      .catch(() => {
        /* sem preenchimento automático em caso de falha */
      })
  }

  const resetForm = () => {
    setSelected(null)
    setSearched(false)
    setCandidates([])
    setNovoNome('')
    setNovoCpf('')
    setNovoFotoFile(null)
    setNovoFotoPreview(null)
    setNovoFotoCapturado(null)
    setSelFotoCapturado(null)
    if (selFotoPreview) URL.revokeObjectURL(selFotoPreview)
    setSelFotoPreview(null)
    setDestinoCodigo('')
    setTerm('')
  }

  const onNovoFotoChange = (file: File | null) => {
    setNovoFotoFile(file)
    if (novoFotoPreview) URL.revokeObjectURL(novoFotoPreview)
    setNovoFotoPreview(file ? URL.createObjectURL(file) : null)
  }

  const handleRegistrarEntrada = async () => {
    if (!selected || !destinoCodigo) return
    setSaving(true)
    try {
      const socioFlag: '1' | '2' = selected.socio === '2' ? '2' : '1'
      await registrarEntrada({
        socio: socioFlag,
        cpf: normalizeCpf(selected.cpf || novoCpf),
        nome: selected.source === 'novo' ? novoNome : selected.nome,
        codigo: destinoCodigo,
        operador: operadorLogado,
        fotoFile: selected.source === 'novo' ? novoFotoFile || novoFotoCapturado : selFotoCapturado,
      })
      resetForm()
      setTerm('')
      setSearched(false)
      setNovoNome('')
      setNovoCpf('')
      setNovoFotoFile(null)
      setNovoFotoCapturado(null)
      setSelFotoCapturado(null)
      if (novoFotoPreview) URL.revokeObjectURL(novoFotoPreview)
      setNovoFotoPreview(null)
      await loadPainel()
      toast({
        title: 'Entrada registrada',
        description: `${selected.nome} — ${destinoCodigo}`,
      })
    } catch (err) {
      console.error('Erro ao registrar entrada:', err)
      toast({
        title: 'Erro ao registrar entrada',
        description: 'Não foi possível gravar o registro. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleRegistrarSaida = async (logId: string) => {
    setExitingLogId(logId)
    try {
      await registrarSaida(logId)
      await loadPainel()
      toast({ title: 'Saída registrada', description: `Registro ${logId.slice(0, 6)}… atualizado` })
    } catch (err) {
      console.error('Erro ao registrar saída:', err)
      toast({
        title: 'Erro ao registrar saída',
        description: 'Não foi possível gravar a saída. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setExitingLogId(null)
    }
  }

  const handleAnexarFotoHistorico = async (file: File) => {
    if (!photoTargetLog) return
    try {
      await anexarFotoAcesso(photoTargetLog.id, file)
      await loadPainel()
      toast({
        title: 'Foto vinculada',
        description: `Foto arquivada para o CPF ${
          photoTargetLog.cpf ? formatCpf(photoTargetLog.cpf) : '—'
        }`,
      })
    } catch (err) {
      console.error('Erro ao anexar foto:', err)
      toast({
        title: 'Erro ao anexar foto',
        description: 'Não foi possível gravar a foto. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setPhotoTargetLog(null)
    }
  }

  const destinosOptions = useMemo(
    () => destinos.map((d) => ({ value: d.codigo, label: `${d.codigo} — ${d.descricao}` })),
    [destinos],
  )

  /** "PILATES (2)" — denominação vinda de access_destinations, com o código entre parênteses. */
  const destinoDenominacao = React.useCallback(
    (codigo?: string) => {
      if (!codigo) return ''
      const desc = destinos.find((d) => d.codigo === codigo)?.descricao?.trim()
      return desc ? `${desc} (${codigo})` : `Destino ${codigo}`
    },
    [destinos],
  )

  /** Reescreve o texto de situação do candidato trocando o código puro pela denominação. */
  const situacaoComDestino = (c: AccessCandidate): AccessCandidate => {
    if (
      c.situacaoTipo === 'historico' &&
      c.destinoCodigo &&
      c.situacao.includes(`Destino: ${c.destinoCodigo}`)
    ) {
      return {
        ...c,
        situacao: c.situacao.replace(
          `Destino: ${c.destinoCodigo}`,
          `Destino: ${destinoDenominacao(c.destinoCodigo)}`,
        ),
      }
    }
    return c
  }

  /** Log de acesso a exibir no card do selecionado (aberto ou último histórico). */
  const selLog = selected?.openLog || selected?.lastLog || null

  const onAttachFotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f && photoTargetLog) handleAnexarFotoHistorico(f)
    e.target.value = ''
  }

  const getSelectedPhotoPreview = () => {
    if (selFotoPreview) return selFotoPreview
    if (selected?.photoUrl) return selected.photoUrl
    return null
  }

  const handleSelFotoChange = (f: File | null) => {
    if (selFotoPreview) URL.revokeObjectURL(selFotoPreview)
    setSelFotoCapturado(f)
    setSelFotoPreview(f ? URL.createObjectURL(f) : null)
  }

  /**
   * Foto EMBUTIDA no card do cadastro de novo visitante: vídeo ao vivo direto
   * no card (sem janela sobreposta), Capturar/Refazer e alternativa de Upload.
   */
  const renderPhotoPicker = () => (
    <EmbeddedCameraCapture
      label="Registro Fotográfico"
      fileNamePrefix="foto_visitante"
      previewUrl={novoFotoPreview}
      onPhotoChange={(f) => {
        setNovoFotoFile(f)
        setNovoFotoCapturado(f)
      }}
    />
  )

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3A4D] text-white">
          <DoorOpen className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Controle de Acesso ao Prédio</h1>
          <p className="text-xs text-slate-500">
            Registre entradas e saídas de sócios e visitantes. Pesquise por CPF (só números) ou por
            nome.
          </p>
        </div>
      </div>

      {/* Busca única */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-5">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={term}
                onChange={(e) => {
                  const v = e.target.value
                  setTerm(/^\d+$/.test(v.trim()) ? v.replace(/\D/g, '').slice(0, 11) : v)
                  setSuggestOpen(true)
                }}
                onBlur={() => setSuggestOpen(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') doSearch()
                  if (e.key === 'Escape') setSuggestOpen(false)
                }}
                placeholder="Digite o CPF (só números) ou o nome da pessoa..."
                className="pl-9"
                autoComplete="off"
              />
              {suggestOpen && suggestions.length > 0 && (
                <div
                  className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100"
                  onMouseDown={(e) => e.preventDefault()}
                >
                  {suggestions.map((s, i) => (
                    <button
                      key={`${s.nome}-${s.cpf}-${i}`}
                      type="button"
                      onClick={() => {
                        setTerm(s.nome)
                        doSearch(s.nome)
                      }}
                      className="w-full flex items-center justify-between gap-3 px-4 py-2 text-left hover:bg-slate-50"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900 truncate">
                          {s.nome}
                        </span>
                        <span className="block text-xs text-slate-500">{s.cpf || 'Sem CPF'}</span>
                      </span>
                      <span className="text-[10px] font-medium uppercase text-slate-400 shrink-0">
                        {s.origem}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Button
              onClick={() => doSearch()}
              disabled={searching || !term.trim()}
              className="gap-2"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Pesquisar
            </Button>
          </div>

          {/* Lista de correspondências */}
          {searched && candidates.length > 1 && !selected && (
            <div className="mt-4 rounded-xl border border-slate-200 divide-y divide-slate-100">
              {candidates.map((c, i) => (
                <button
                  key={`${c.source}-${i}`}
                  type="button"
                  onClick={() => handleSelectCandidate(c)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">{c.nome}</div>
                    <div className="text-xs text-slate-500">{c.cpf || 'Sem CPF'}</div>
                  </div>
                  <Badge
                    className={
                      c.situacaoTipo === 'dentro'
                        ? 'bg-amber-100 text-amber-800'
                        : c.situacaoTipo === 'historico'
                          ? 'bg-sky-100 text-sky-800'
                          : c.situacaoTipo === 'socio'
                            ? 'bg-teal-100 text-teal-800'
                            : c.situacaoTipo === 'excluido'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700'
                    }
                  >
                    {c.situacao}
                  </Badge>
                </button>
              ))}
            </div>
          )}

          {/* Formulário de novo cadastro (nada encontrado) */}
          {searched && candidates.length === 0 && (
            <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <UserPlus className="h-4 w-4 text-[#0F3A4D]" />
                Nenhum registro encontrado — novo cadastro (visitante)
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Card esquerdo: dados do visitante */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-slate-700">Nome</Label>
                      <Input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-slate-700">CPF</Label>
                      <Input
                        value={novoCpf ? formatCpf(novoCpf) : ''}
                        onChange={(e) => setNovoCpf(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        placeholder="Somente números"
                        inputMode="numeric"
                      />
                    </div>
                  </div>
                </div>
                {/* Card direito: foto */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  {renderPhotoPicker()}
                </div>
              </div>
              <Button
                type="button"
                onClick={() =>
                  handleSelectCandidate({
                    source: 'novo',
                    socio: '2',
                    cpf: novoCpf,
                    nome: novoNome,
                    situacao: 'Novo visitante',
                    situacaoTipo: 'visitante',
                  })
                }
                disabled={!novoNome.trim()}
                className="gap-2"
              >
                Continuar
              </Button>
            </div>
          )}

          {/* Card da pessoa selecionada — dados à esquerda, foto à direita */}
          {selected && (
            <div className="mt-4 rounded-xl border border-[#0F3A4D]/30 bg-[#F0F7F5] p-4 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Card esquerdo: dados do visitante */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900">{selected.nome}</span>
                    <Badge
                      className={
                        selected.socio === '2'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-teal-100 text-teal-800'
                      }
                    >
                      {SOCIO_LABEL[selected.socio] || 'Sócio'}
                    </Badge>
                    {selected.situacaoTipo === 'dentro' && (
                      <Badge className="bg-amber-100 text-amber-800">Entrada aberta</Badge>
                    )}
                    {selected.situacaoTipo === 'historico' && (
                      <Badge className="bg-sky-100 text-sky-800">Registro histórico</Badge>
                    )}
                  </div>
                  <div className="text-sm text-slate-600">
                    CPF: {selected.cpf ? formatCpf(normalizeCpf(selected.cpf)) : '—'}
                  </div>
                  <div className="text-xs text-slate-500">{selected.situacao}</div>
                  {(selected.openLog || selected.lastLog) && (
                    <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600">
                      <div>
                        <span className="font-semibold">Destino:</span>{' '}
                        {destinoDenominacao(selLog.codigo) || '—'}
                      </div>
                      <div>
                        <span className="font-semibold">Entrada:</span> {selLog.horaEntrada || '—'}{' '}
                        {selLog.dataEntrada?.slice(0, 10) || ''}
                      </div>
                      {selLog.dataSaida && (
                        <div>
                          <span className="font-semibold">Saída:</span> {selLog.horaSaida || '—'}{' '}
                          {selLog.dataSaida.slice(0, 10)}
                        </div>
                      )}
                      {selLog.operador && (
                        <div>
                          <span className="font-semibold">Operador:</span> {selLog.operador}
                        </div>
                      )}
                    </div>
                  )}
                  {selected.situacaoTipo === 'historico' && (
                    <div className="text-xs text-sky-700">
                      Registrar entrada cria um registro NOVO — o histórico permanece intacto.
                    </div>
                  )}
                </div>

                {/* Card direito: foto — existente (histórico), nova captura ou upload */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col items-center justify-center gap-2">
                  <EmbeddedCameraCapture
                    label="Foto"
                    fileNamePrefix="foto_entrada"
                    previewUrl={getSelectedPhotoPreview()}
                    onPhotoChange={handleSelFotoChange}
                    hint={
                      selected.source === 'novo' || selected.situacaoTipo === 'dentro'
                        ? 'A foto é gravada junto com a entrada, arquivada pelo CPF.'
                        : 'A foto ficará vinculada à NOVA entrada, arquivada pelo CPF.'
                    }
                  />
                </div>
              </div>

              {selected.situacaoTipo === 'dentro' && selected.openLog ? (
                <Button
                  onClick={() => handleRegistrarSaida(selected.openLog!.id)}
                  disabled={saving}
                  className="gap-2 bg-amber-600 hover:bg-amber-700"
                >
                  <LogOut className="h-4 w-4" />
                  SAÍDA
                </Button>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-slate-700">Destino no prédio</Label>
                    <Select value={destinoCodigo} onValueChange={setDestinoCodigo}>
                      <SelectTrigger className="w-full sm:w-80">
                        <SelectValue placeholder="Selecione o destino..." />
                      </SelectTrigger>
                      <SelectContent>
                        {destinosOptions.map((d) => (
                          <SelectItem key={d.value} value={d.value}>
                            {d.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    onClick={handleRegistrarEntrada}
                    disabled={saving || !destinoCodigo}
                    className="gap-2 bg-[#2E9E6B] hover:bg-[#27875d]"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogIn className="h-4 w-4" />
                    )}
                    REGISTRAR ENTRADA
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Painel: Dentro do prédio x Histórico */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-bold text-slate-900">Painel de Acessos</CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Acompanhe quem está dentro do prédio e o histórico de registros.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={tab} onValueChange={(v) => setTab(v as PainelTab)}>
            <TabsList>
              <TabsTrigger value="dentro">Dentro do prédio agora</TabsTrigger>
              <TabsTrigger value="historico">Histórico</TabsTrigger>
            </TabsList>

            <TabsContent value="dentro" className="mt-3">
              {openLogs.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  Nenhuma entrada aberta neste momento.
                </p>
              ) : (
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {openLogs.map((log) => (
                    <div key={log.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {getAccessLogFileUrl(log) ? (
                          <img
                            src={getAccessLogFileUrl(log) as string}
                            alt={log.nome || ''}
                            className="h-10 w-10 rounded-full border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <Building2 className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {log.nome}{' '}
                            <span className="text-xs font-normal text-slate-400">
                              ({SOCIO_LABEL[String(log.socio)] || 'Sócio'})
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 flex items-center gap-2">
                            <Clock className="h-3 w-3" />
                            Entrada: {log.horaEntrada} • {log.dataEntrada?.slice(0, 10)}
                            {log.codigo && <span>• Destino: {destinoDenominacao(log.codigo)}</span>}
                          </div>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => handleRegistrarSaida(log.id)}
                        disabled={exitingLogId === log.id}
                        className="gap-1.5 bg-amber-600 hover:bg-amber-700 shrink-0"
                      >
                        {exitingLogId === log.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <LogOut className="h-3.5 w-3.5" />
                        )}
                        SAÍDA
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="historico" className="mt-3 space-y-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <Input
                  type="date"
                  value={histData}
                  onChange={(e) => setHistData(e.target.value)}
                  className="sm:w-44"
                />
                <Input
                  value={histNome}
                  onChange={(e) => setHistNome(e.target.value)}
                  placeholder="Filtrar por nome..."
                  className="flex-1"
                />
              </div>
              {historyLogs.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  Nenhum registro no histórico com os filtros atuais.
                </p>
              ) : (
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {historyLogs.map((log) => (
                    <div key={log.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {getAccessLogFileUrl(log) ? (
                          <img
                            src={getAccessLogFileUrl(log) as string}
                            alt={log.nome || ''}
                            className="h-10 w-10 rounded-full border border-slate-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <Building2 className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {log.nome}{' '}
                            <span className="text-xs font-normal text-slate-400">
                              ({SOCIO_LABEL[String(log.socio)] || '—'})
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            {log.cpf ? formatCpf(log.cpf) : 'Sem CPF'} • Entrada {log.horaEntrada}{' '}
                            {log.dataEntrada?.slice(0, 10)}
                            {log.codigo && <> • Destino: {destinoDenominacao(log.codigo)}</>}
                            {log.dataSaida
                              ? ` • Saída ${log.horaSaida} ${log.dataSaida.slice(0, 10)}`
                              : ' • Sem saída'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!getAccessLogFileUrl(log) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPhotoTargetLog(log)
                              setTimeout(() => attachInputRef?.click(), 0)
                            }}
                            className="gap-1.5"
                          >
                            <Upload className="h-3.5 w-3.5" /> Foto (upload)
                          </Button>
                        )}
                        {!log.dataSaida && (
                          <Button
                            size="sm"
                            onClick={() => handleRegistrarSaida(log.id)}
                            disabled={exitingLogId === log.id}
                            className="gap-1.5 bg-amber-600 hover:bg-amber-700"
                          >
                            <LogOut className="h-3.5 w-3.5" /> SAÍDA
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {photoTargetLog && (
        <input
          type="file"
          accept="image/*"
          className="hidden"
          ref={(el) => setAttachInputRef(el)}
          onChange={onAttachFotoChange}
        />
      )}
    </div>
  )
}

export default AccessPage
