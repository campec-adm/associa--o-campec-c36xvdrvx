import React, { useEffect, useMemo, useRef, useState } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { Search, Loader2, X, FileText, Store } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import { submitBenefitRequest, BENEFIT_TYPE_LABELS } from '@/services/benefitRequests'
import type { Member } from '@/types/association'
import type { BenefitRequestTipo } from '@/types/association'

interface BalcaoBenefitRequestModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  registradorNome: string
  onCreated: (createdId?: string) => void
}

type FileSlot =
  | 'doc_solicitante'
  | 'doc_obito'
  | 'doc_casamento_uniao'
  | 'doc_nascimento'
  | 'doc_boletim_ocorrencia'

const FILE_SLOTS: { key: FileSlot; label: string; hint?: string }[] = [
  { key: 'doc_solicitante', label: 'Documento com foto do solicitante (RG/CPF) *' },
  { key: 'doc_obito', label: 'Certidão de Óbito *', hint: 'Somente Funeral do Cônjuge' },
  {
    key: 'doc_casamento_uniao',
    label: 'Certidão de Casamento / União Estável *',
    hint: 'Somente Funeral do Cônjuge',
  },
  { key: 'doc_nascimento', label: 'Certidão de Nascimento *', hint: 'Somente Natalidade' },
  {
    key: 'doc_boletim_ocorrencia',
    label: 'Boletim de Ocorrência / Laudo *',
    hint: 'Somente Solidariedade',
  },
]

const ACCEPT = 'image/jpeg,image/png,application/pdf'

/**
 * Modal de entrada MANUAL (balcão) de requerimento de benefício.
 * Cria o registro pelo MESMO caminho do portal (submitBenefitRequest),
 * com origem 'balcao' e o atendente logado como registrado_por.
 */
export const BalcaoBenefitRequestModal: React.FC<BalcaoBenefitRequestModalProps> = ({
  open,
  onOpenChange,
  registradorNome,
  onCreated,
}) => {
  const { toast } = useToast()

  // ---- Assocado (busca por CPF ou nome na base members) ----
  const [cpfBusca, setCpfBusca] = useState('')
  const [nomeBusca, setNomeBusca] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<Member[]>([])
  const [showResults, setShowResults] = useState(false)
  const [selectedMember, setSelectedMember] = useState<Member | null>(null)
  const searchBoxRef = useRef<HTMLDivElement | null>(null)

  // ---- Formulário ----
  const [tipo, setTipo] = useState<BenefitRequestTipo | ''>('')
  const [dataFato, setDataFato] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [docs, setDocs] = useState<Partial<Record<FileSlot, File | null>>>({})
  const [submitting, setSubmitting] = useState(false)

  const resetForm = () => {
    setCpfBusca('')
    setNomeBusca('')
    setResults([])
    setShowResults(false)
    setSelectedMember(null)
    setTipo('')
    setDataFato('')
    setObservacoes('')
    setDocs({})
  }

  useEffect(() => {
    if (!open) {
      resetForm()
    }
  }, [open])

  // Fecha a lista de resultados ao clicar fora
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowResults(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const runSearch = async () => {
    const cpfClean = normalizeCpf(cpfBusca)
    const term = nomeBusca.trim()
    if (!cpfClean && term.length < 3) {
      toast({
        title: 'Informe CPF completo ou nome (mín. 3 letras)',
        variant: 'destructive',
      })
      return
    }
    setSearching(true)
    try {
      const filters: string[] = []
      if (cpfClean) {
        filters.push(`cpf = '${cpfClean}'`)
      } else {
        filters.push(`nome ~ '${term.replace(/'/g, "\\'")}'`)
      }
      const list = await pb.collection('members').getList<Member>(1, 10, {
        filter: filters.join(' && '),
        sort: 'nome',
      })
      setResults(list.items)
      setShowResults(true)
      if (list.items.length === 0) {
        toast({
          title: 'Nenhum associado encontrado',
          description: 'Confira o CPF/nome digitado — não-sócio não pode requerer benefício.',
          variant: 'destructive',
        })
      }
    } catch (err) {
      console.error(err)
      toast({ title: 'Erro ao buscar associados', variant: 'destructive' })
    } finally {
      setSearching(false)
    }
  }

  const handleSelectMember = (m: Member) => {
    setSelectedMember(m)
    setCpfBusca(m.cpf ? formatCpf(m.cpf) : '')
    setNomeBusca(m.nome)
    setShowResults(false)
    setResults([])
  }

  const clearSelection = () => {
    setSelectedMember(null)
    setCpfBusca('')
    setNomeBusca('')
    setResults([])
    setShowResults(false)
  }

  const tipoConfig = useMemo(() => (tipo ? BENEFIT_TYPE_LABELS[tipo] : null), [tipo])

  const requiredSlots: FileSlot[] = useMemo(() => {
    if (tipo === 'funeral_conjuge') return ['doc_solicitante', 'doc_obito', 'doc_casamento_uniao']
    if (tipo === 'natalidade') return ['doc_solicitante', 'doc_nascimento']
    if (tipo === 'solidariedade') return ['doc_solicitante', 'doc_boletim_ocorrencia']
    return []
  }, [tipo])

  const missingDocs = requiredSlots.filter((slot) => !docs[slot])
  const canSubmit =
    !!selectedMember && !!tipo && !!dataFato && missingDocs.length === 0 && !submitting

  const setSlotFile = (slot: FileSlot, file: File | null) => {
    if (file) {
      const okType =
        file.type === 'image/jpeg' ||
        file.type === 'image/png' ||
        file.type === 'application/pdf' ||
        /\.(jpe?g|png|pdf)$/i.test(file.name)
      if (!okType) {
        toast({
          title: 'Formato não aceito',
          description: 'Aceitos apenas JPG, PNG (fotografia/scan) ou PDF.',
          variant: 'destructive',
        })
        return
      }
    }
    setDocs((prev) => ({ ...prev, [slot]: file }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedMember || !tipo || !dataFato) {
      toast({
        title: 'Preencha os campos obrigatórios',
        description: 'Associado, tipo de benefício e data do fato são obrigatórios.',
        variant: 'destructive',
      })
      return
    }
    if (missingDocs.length > 0) {
      toast({
        title: 'Documentos obrigatórios faltando',
        description: 'Anexe os documentos exigidos para o benefício selecionado (foto ou PDF).',
        variant: 'destructive',
      })
      return
    }

    setSubmitting(true)
    try {
      await submitBenefitRequest({
        tipo,
        memberId: selectedMember.id,
        member_cpf: selectedMember.cpf || '',
        member_nome: selectedMember.nome || '',
        member_adesao: selectedMember.adesao || undefined,
        member_rg: selectedMember.rg || undefined,
        member_telefone: selectedMember.telefone || undefined,
        member_email: selectedMember.email || undefined,
        member_endereco: selectedMember.endereco || undefined,
        member_categoria: selectedMember.categoria,
        data_fato: dataFato,
        descricao_fato: observacoes.trim() || undefined,
        origem: 'balcao',
        registrado_por: registradorNome,
        solicitado_por: `${registradorNome} (Balcão)`,
        doc_solicitante: docs.doc_solicitante || undefined,
        doc_obito: docs.doc_obito || undefined,
        doc_casamento_uniao: docs.doc_casamento_uniao || undefined,
        doc_nascimento: docs.doc_nascimento || undefined,
        doc_boletim_ocorrencia: docs.doc_boletim_ocorrencia || undefined,
      })

      toast({
        title: 'Requerimento registrado no balcão!',
        description: 'O pedido entrou na fila de Triagem com origem Balcão.',
      })
      resetForm()
      onOpenChange(false)
      onCreated()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao registrar requerimento',
        description: err instanceof Error ? err.message : 'Falha ao salvar o requerimento.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader className="border-b border-slate-200 pb-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F3A4D] text-white shrink-0">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900">
                Novo Requerimento (Balcão)
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Registro manual de formulário de PAPEL trazido pelo associado. Cai na mesma fila de
                Triagem dos pedidos do Portal.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-3 text-xs">
          {/* Associado */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
            <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
              1. Associado Solicitante *
            </p>
            {selectedMember ? (
              <div className="flex items-center justify-between rounded border border-emerald-200 bg-emerald-50 px-3 py-2">
                <div>
                  <strong className="text-slate-900 text-sm block">{selectedMember.nome}</strong>
                  <span className="font-mono text-[11px] text-slate-600">
                    CPF: {formatCpf(selectedMember.cpf)}
                  </span>
                  <Badge className="ml-2 bg-emerald-600 text-white text-[10px]">
                    Associado encontrado
                  </Badge>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={clearSelection}
                  className="h-7 w-7 text-red-600"
                  title="Trocar associado"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div ref={searchBoxRef} className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[11px] font-semibold text-slate-700">
                      CPF do associado
                    </Label>
                    <Input
                      value={cpfBusca}
                      onChange={(e) => setCpfBusca(e.target.value)}
                      placeholder="000.000.000-00"
                      className="h-9 text-xs mt-1"
                      inputMode="numeric"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold text-slate-700">
                      …ou nome do associado
                    </Label>
                    <Input
                      value={nomeBusca}
                      onChange={(e) => setNomeBusca(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void runSearch()
                        }
                      }}
                      placeholder="Digite e clique em Buscar"
                      className="h-9 text-xs mt-1"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void runSearch()}
                    disabled={searching}
                    className="h-8 gap-1.5"
                  >
                    {searching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    Buscar associado
                  </Button>
                </div>

                {showResults && (
                  <div className="rounded border border-slate-200 bg-white divide-y divide-slate-100 max-h-44 overflow-y-auto">
                    {results.length === 0 ? (
                      <p className="p-3 text-slate-500 italic">
                        Nenhum associado encontrado. Sócios ativos apenas.
                      </p>
                    ) : (
                      results.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectMember(m)}
                          className="w-full text-left px-3 py-2 hover:bg-teal-50/60 transition-colors"
                        >
                          <span className="block font-semibold text-slate-900 text-xs">
                            {m.nome}
                          </span>
                          <span className="text-[11px] font-mono text-slate-500">
                            CPF: {m.cpf ? formatCpf(m.cpf) : '—'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}

                <p className="text-[10px] text-slate-400">
                  Apenas associados sócios ativos da base — CPF inexistente ou não-sócio não permite
                  salvar.
                </p>
              </div>
            )}
          </div>

          {/* Benefício */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
            <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
              2. Benefício Requerido
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <Label className="text-[11px] font-semibold text-slate-700">
                  Tipo de benefício *
                </Label>
                <Select
                  value={tipo || undefined}
                  onValueChange={(val) => setTipo(val as BenefitRequestTipo)}
                >
                  <SelectTrigger className="h-9 text-xs mt-1 w-full">
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="funeral_conjuge">
                      {BENEFIT_TYPE_LABELS.funeral_conjuge.nomeCurto}
                    </SelectItem>
                    <SelectItem value="natalidade">
                      {BENEFIT_TYPE_LABELS.natalidade.nomeCurto}
                    </SelectItem>
                    <SelectItem value="solidariedade">
                      {BENEFIT_TYPE_LABELS.solidariedade.nomeCurto}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[11px] font-semibold text-slate-700">Data do fato *</Label>
                <Input
                  type="date"
                  value={dataFato}
                  onChange={(e) => setDataFato(e.target.value)}
                  max={new Date().toISOString().split('T')[0]}
                  className="h-9 text-xs mt-1"
                />
              </div>
            </div>
            {tipoConfig && (
              <p className="text-[11px] text-slate-500">
                {tipoConfig.descricao} — prescrição: {tipoConfig.prazoPrescricaoDesc}.
              </p>
            )}
          </div>

          {/* Documentos */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2">
            <p className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
              3. Documentos (fotografados ou digitalizados)
            </p>
            <p className="text-[11px] text-slate-500">
              Aceitos JPG, PNG ou PDF — os mesmos formatos do Portal. Os marcados com * são
              obrigatórios conforme o benefício.
            </p>
            <div className="space-y-2">
              {FILE_SLOTS.map((slot) => {
                const isRequired = requiredSlots.includes(slot.key)
                const file = docs[slot.key]
                return (
                  <div key={slot.key}>
                    <Label className="text-[11px] font-semibold text-slate-700">
                      {slot.label}
                      {isRequired && slot.label.endsWith('*') ? '' : ''}
                    </Label>
                    {slot.hint && (
                      <span className="text-[10px] text-slate-400 block">{slot.hint}</span>
                    )}
                    <div className="flex items-center gap-2 mt-1">
                      <Input
                        type="file"
                        accept={ACCEPT}
                        onChange={(e) => setSlotFile(slot.key, e.target.files?.[0] || null)}
                        className="h-9 text-xs"
                      />
                      {file && (
                        <>
                          <span className="text-[10px] text-emerald-700 font-semibold truncate max-w-[140px]">
                            <FileText className="h-3 w-3 inline mr-0.5" />
                            {file.name}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setSlotFile(slot.key, null)}
                            className="h-7 w-7 text-red-600 shrink-0"
                            title="Remover arquivo"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Observações */}
          <div>
            <Label className="text-[11px] font-semibold text-slate-700">
              Observações do solicitante (opcional)
            </Label>
            <Textarea
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Ex: Formulário entregue no balcão em 05/03/2026; documentos conferidos na presença do associado..."
              className="text-xs mt-1"
            />
          </div>

          <DialogFooter className="border-t border-slate-200 pt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span className="text-[10px] text-slate-400">
              Registrado por: <strong>{registradorNome}</strong> (origem Balcão)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit}
                className="bg-[#0F3A4D] hover:bg-[#0C2E3D] text-white font-semibold gap-1.5"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                <span>Salvar e Enviar p/ Triagem</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
