import React, { useState, useEffect, useRef } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Member, LegalCaseTipo, LegalCaseStatus } from '@/types/association'
import { searchMembersAutocomplete } from '@/services/diretoria'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import { getMemberAdimplenciaFull, AdimplenciaStatus } from '@/services/legalCases'
import AdimplenciaBadge from '@/components/legal/AdimplenciaBadge'
import { Search, UserCheck, ShieldAlert, Scale, Loader2, Sparkles, Check } from 'lucide-react'

interface NewLegalCaseModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: (caseId: string) => void
  initialMember?: Member | null
  initialCpf?: string
  initialNome?: string
  fromAgenda?: boolean
}

export const NewLegalCaseModal: React.FC<NewLegalCaseModalProps> = ({
  open,
  onOpenChange,
  onSuccess,
  initialMember,
  initialCpf,
  initialNome,
  fromAgenda = false,
}) => {
  const [selectedMember, setSelectedMember] = useState<Member | null>(initialMember || null)
  const [memberNome, setMemberNome] = useState(initialNome || initialMember?.nome || '')
  const [memberCpf, setMemberCpf] = useState(initialCpf || initialMember?.cpf || '')
  const [adimplencia, setAdimplencia] = useState<AdimplenciaStatus | null>(null)
  const [loadingAdimplencia, setLoadingAdimplencia] = useState(false)

  // Campos de controle
  const [tipo, setTipo] = useState<LegalCaseTipo>('consulta')
  const [numeroProcesso, setNumeroProcesso] = useState('')
  const [assunto, setAssunto] = useState('')
  const [status, setStatus] = useState<LegalCaseStatus>('aberto')
  const [submitting, setSubmitting] = useState(false)

  // Busca de associado (autocomplete)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Member[]>([])
  const [searching, setSearching] = useState(false)
  const [showDropdown, setShowDropdown] = useState(false)
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Inicialização quando abre ou quando recebe dados pré-preenchidos da agenda
  useEffect(() => {
    if (open) {
      if (initialMember) {
        setSelectedMember(initialMember)
        setMemberNome(initialMember.nome)
        setMemberCpf(initialMember.cpf || '')
        loadAdimplencia(initialMember.id, initialMember)
      } else if (initialCpf || initialNome) {
        setMemberNome(initialNome || '')
        setMemberCpf(initialCpf || '')
      }
    } else {
      // Limpeza de campos
      setSelectedMember(null)
      setMemberNome('')
      setMemberCpf('')
      setAdimplencia(null)
      setTipo('consulta')
      setNumeroProcesso('')
      setAssunto('')
      setStatus('aberto')
      setSearchQuery('')
      setSearchResults([])
      setShowDropdown(false)
    }
  }, [open, initialMember, initialCpf, initialNome])

  const loadAdimplencia = async (mId?: string, mObj?: Member | null) => {
    if (!mId) {
      setAdimplencia(null)
      return
    }
    setLoadingAdimplencia(true)
    try {
      const res = await getMemberAdimplenciaFull(mId, mObj)
      setAdimplencia(res)
    } catch {
      setAdimplencia(null)
    } finally {
      setLoadingAdimplencia(false)
    }
  }

  // Autocomplete de associados
  const handleSearchChange = (val: string) => {
    setSearchQuery(val)
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current)

    if (!val.trim() || val.trim().length < 2) {
      setSearchResults([])
      setShowDropdown(false)
      return
    }

    setSearching(true)
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const results = await searchMembersAutocomplete(val)
        setSearchResults(results)
        setShowDropdown(true)
      } catch (err) {
        console.warn('Erro ao buscar associados:', err)
        setSearchResults([])
      } finally {
        setSearching(false)
      }
    }, 300)
  }

  const handleSelectMember = (mem: Member) => {
    setSelectedMember(mem)
    setMemberNome(mem.nome)
    setMemberCpf(mem.cpf ? formatCpf(mem.cpf) : '')
    setSearchQuery('')
    setShowDropdown(false)
    loadAdimplencia(mem.id, mem)
  }

  const handleClearSelectedMember = () => {
    setSelectedMember(null)
    setMemberNome('')
    setMemberCpf('')
    setAdimplencia(null)
    setSearchQuery('')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!memberNome.trim()) {
      alert('Informe o nome do associado ou interessado.')
      return
    }
    if (!assunto.trim()) {
      alert('Informe o resumo do assunto.')
      return
    }

    setSubmitting(true)
    try {
      const { createLegalCase } = await import('@/services/legalCases')
      const created = await createLegalCase({
        member: selectedMember?.id,
        member_cpf: memberCpf,
        member_nome: memberNome,
        tipo,
        numero_processo: tipo === 'processo' ? numeroProcesso : '',
        assunto,
        status,
        criado_a_partir_da_agenda: fromAgenda,
      })

      onSuccess(created.id)
      onOpenChange(false)
    } catch (err: unknown) {
      console.error('Erro ao criar caso jurídico:', err)
      alert(err instanceof Error ? err.message : 'Falha ao salvar caso jurídico.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-teal-50 text-[#0F3A4D] border border-teal-200">
              <Scale className="h-5 w-5 text-teal-700" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
                Novo Caso Jurídico
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Controle administrativo de atendimentos e processos do Departamento Jurídico.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Nota de Sigilo */}
        <div className="rounded-lg bg-amber-50/80 border border-amber-200 p-3 text-xs text-amber-950 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Controle administrativo</strong> — documentos e peças dos processos permanecem
            no sistema do Departamento Jurídico (sigilosos).
          </p>
        </div>

        {fromAgenda && (
          <div className="rounded-lg bg-teal-50 border border-teal-200 p-2.5 text-xs text-teal-900 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-700 shrink-0" />
            <span>Caso pré-preenchido a partir do agendamento na Gestão da Agenda.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {/* Seção 1: Identificação do Associado / Interessado */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                1. Associado / Solicitante
              </span>
              {selectedMember && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearSelectedMember}
                  className="h-6 text-[11px] text-slate-500 hover:text-slate-800"
                >
                  Trocar associado
                </Button>
              )}
            </div>

            {/* Busca rápida se ainda não selecionou */}
            {!selectedMember && (
              <div className="relative">
                <Label className="text-xs text-slate-600 mb-1 block">
                  Localizar associado por Nome ou CPF
                </Label>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="Digite pelo menos 2 letras do nome ou dígitos do CPF..."
                    className="pl-9 text-xs bg-white h-9"
                  />
                  {searching && (
                    <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-teal-600" />
                  )}
                </div>

                {/* Dropdown de sugestões */}
                {showDropdown && searchResults.length > 0 && (
                  <div className="absolute z-50 left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg text-xs divide-y divide-slate-100">
                    {searchResults.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectMember(m)}
                        className="w-full text-left p-2.5 hover:bg-teal-50 transition-colors flex items-center justify-between"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{m.nome}</p>
                          <p className="text-[11px] text-slate-500">
                            CPF: {m.cpf ? formatCpf(m.cpf) : 'Não informado'} &bull; Categoria:{' '}
                            {m.categoria || '-'}
                          </p>
                        </div>
                        <span className="text-[11px] font-medium text-teal-700 flex items-center gap-1">
                          <Check className="h-3 w-3" /> Selecionar
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Dados do Associado / Preenchimento Manual */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <Label className="text-xs font-medium text-slate-700">Nome Completo *</Label>
                <Input
                  required
                  value={memberNome}
                  onChange={(e) => setMemberNome(e.target.value)}
                  placeholder="Nome do associado ou requerente"
                  className="text-xs bg-white h-9 mt-1"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">CPF</Label>
                <Input
                  value={memberCpf}
                  onChange={(e) => setMemberCpf(e.target.value)}
                  onBlur={() => {
                    const clean = normalizeCpf(memberCpf)
                    if (clean) setMemberCpf(formatCpf(clean))
                  }}
                  placeholder="000.000.000-00"
                  className="text-xs bg-white h-9 mt-1"
                />
              </div>
            </div>

            {/* Badge de Adimplência se associado selecionado */}
            {selectedMember && (
              <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-teal-700" />
                  <span className="text-xs text-slate-600">Situação de Adimplência:</span>
                </div>
                <AdimplenciaBadge statusInfo={adimplencia} loading={loadingAdimplencia} />
              </div>
            )}

            {/* Aviso de Carência (180 dias da adesão) se associado selecionado */}
            {selectedMember &&
              (() => {
                if (!selectedMember.adesao) return null
                const [aAno, aMes, aDia] = selectedMember.adesao.split('-').map(Number)
                if (!aAno || !aMes || !aDia) return null
                const dataAdesao = new Date(aAno, aMes - 1, aDia, 0, 0, 0, 0)
                const hojeMid = new Date()
                hojeMid.setHours(0, 0, 0, 0)
                const diasDecorridos = Math.floor(
                  (hojeMid.getTime() - dataAdesao.getTime()) / (1000 * 60 * 60 * 24),
                )
                if (diasDecorridos < 0) return null
                const diasFaltam = 180 - diasDecorridos
                if (diasFaltam > 0) {
                  return (
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <UserCheck className="h-4 w-4 text-teal-700" />
                        <span className="text-xs text-slate-600">Carência (180 dias):</span>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[11px] font-medium text-amber-900">
                        ⚠️ Carência não cumprida — faltam {diasFaltam}{' '}
                        {diasFaltam === 1 ? 'dia' : 'dias'}
                      </span>
                    </div>
                  )
                }
                return (
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-teal-700" />
                      <span className="text-xs text-slate-600">Carência (180 dias):</span>
                    </div>
                    <span className="text-[11px] text-slate-400">Carência cumprida</span>
                  </div>
                )
              })()}
          </div>

          {/* Seção 2: Campos de Controle Administrativo */}
          <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
              2. Controle Administrativo
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-medium text-slate-700">Tipo de Demanda *</Label>
                <Select value={tipo} onValueChange={(v: LegalCaseTipo) => setTipo(v)}>
                  <SelectTrigger className="text-xs h-9 mt-1 bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="consulta">Consulta Administrativa</SelectItem>
                    <SelectItem value="processo">Processo Judicial</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-slate-700">Status do Caso *</Label>
                <Select value={status} onValueChange={(v: LegalCaseStatus) => setStatus(v)}>
                  <SelectTrigger className="text-xs h-9 mt-1 bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aberto">Aberto</SelectItem>
                    <SelectItem value="acompanhamento">Em Acompanhamento</SelectItem>
                    <SelectItem value="concluido">Concluído</SelectItem>
                    <SelectItem value="arquivado">Arquivado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {tipo === 'processo' && (
                <div className="col-span-1 sm:col-span-2">
                  <Label className="text-xs font-medium text-slate-700">
                    Número do Processo (Opcional)
                  </Label>
                  <Input
                    value={numeroProcesso}
                    onChange={(e) => setNumeroProcesso(e.target.value)}
                    placeholder="Ex: 0001234-56.2026.8.26.0001"
                    className="text-xs bg-white h-9 mt-1 font-mono"
                  />
                </div>
              )}

              <div className="col-span-1 sm:col-span-2">
                <Label className="text-xs font-medium text-slate-700">
                  Resumo do Assunto / Objeto da Demanda *
                </Label>
                <Textarea
                  required
                  rows={3}
                  value={assunto}
                  onChange={(e) => setAssunto(e.target.value)}
                  placeholder="Ex: Orientação jurídica sobre reintegração de benefício / revisão de promoção..."
                  className="text-xs bg-white mt-1 resize-none"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Salvando...
                </>
              ) : (
                'Criar Caso Jurídico'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default NewLegalCaseModal
