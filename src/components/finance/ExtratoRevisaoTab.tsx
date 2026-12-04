import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  HelpCircle,
  Check,
  Trash2,
  Receipt,
  UserCheck,
  Calendar,
  Building2,
  DollarSign,
  AlertCircle,
  Loader2,
  Search,
  Settings2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from '@/hooks/use-toast'
import {
  ExtratoRevisaoItem,
  Account,
  FinanceCategory,
  FinanceSubcategory,
  Member,
} from '@/types/association'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { resolverExtratoRevisao } from '@/services/financeService'
import { getAllMembersSimple } from '@/services/members'
import { GestaoCategoriasRapida } from '@/components/finance/GestaoCategoriasRapida'
import { getRecurringExpenses } from '@/services/recurringExpensesService'
import type { FinanceRecurringExpense } from '@/types/association'
import { Repeat } from 'lucide-react'

/** 0.0.384 — candidata sugerida gravada pelo importador em candidatos_json. */
interface RecorrenteSugerida {
  tipo: 'recorrente'
  id: string
  nome: string
}

const isRecorrenteSugerida = (c: unknown): c is RecorrenteSugerida =>
  !!c &&
  typeof c === 'object' &&
  (c as RecorrenteSugerida).tipo === 'recorrente' &&
  typeof (c as RecorrenteSugerida).id === 'string'

/** Candidato associado (tem cpf/motivo) — as sugestões de recorrente não são candidatos de baixa. */
type CandidatoMembro = Extract<
  NonNullable<ExtratoRevisaoItem['candidatos_json']>[number],
  { cpf: string }
>
const isCandidatoMembro = (c: unknown): c is CandidatoMembro =>
  isRecorrenteSugerida(c) === false &&
  typeof c === 'object' &&
  c !== null &&
  typeof (c as CandidatoMembro).cpf === 'string'

export interface ExtratoRevisaoTabProps {
  revisoes: ExtratoRevisaoItem[]
  accounts: Account[]
  categories: FinanceCategory[]
  subcategories: FinanceSubcategory[]
  onResolved: () => void
  /** Recarrega as listas de categorias/subcategorias no pai (após criar/renomear ali mesmo). */
  onRefreshListas?: () => void | Promise<unknown>
  /**
   * 0.0.416 — informa ao pai quando existe uma classificação (receita/despesa)
   * em andamento, para preservar o contexto ao ir para "Gerenciar Categorias".
   */
  onClassificacaoAtiva?: (ativa: { itemId: string; acao: 'receita' | 'despesa' } | null) => void
}

/** Descrição normalizada (sem acentos, pontuação ou maiúsculas) — mesma regra do backend. */
export const normalizarDescricaoLinha = (descricao: string) => {
  return descricao
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Chave de igualdade por descrição normalizada + valor em centavos + tipo. */
const chaveLinhaIgual = (r: Pick<ExtratoRevisaoItem, 'descricao' | 'valor' | 'tipo'>) => {
  return `${normalizarDescricaoLinha(r.descricao).substring(0, 40)}|${Math.round(
    Math.abs(r.valor) * 100,
  )}|${r.tipo}`
}

/** 0.0.388 — chave de igualdade por descrição normalizada (ignora o valor). */
const chaveLinhaMesmaDescricao = (r: Pick<ExtratoRevisaoItem, 'descricao' | 'tipo'>) => {
  return `${normalizarDescricaoLinha(r.descricao).substring(0, 40)}|${r.tipo}`
}

/** Conta as linhas pendentes "iguais" à linha selecionada, em duas formas:
 *  - por descrição + valor + tipo (chaveLinhaIgual);
 *  - por descrição + tipo, quando os valores agrupados diferem (Enel muda todo mês). */
const contarIguais = (
  selectedItem: ExtratoRevisaoItem,
  revisoes: ExtratoRevisaoItem[],
): { total: number; mesmaDescricao: boolean } => {
  const mesmasDesc = revisoes.filter(
    (r) =>
      r.id !== selectedItem.id &&
      chaveLinhaMesmaDescricao(r) === chaveLinhaMesmaDescricao(selectedItem),
  )
  if (mesmasDesc.length === 0) return { total: 0, mesmaDescricao: false }
  const mesmasDescMesmoValor = mesmasDesc.filter(
    (r) => chaveLinhaIgual(r) === chaveLinhaIgual(selectedItem),
  )
  if (mesmasDescMesmoValor.length === mesmasDesc.length) {
    return { total: mesmasDesc.length, mesmaDescricao: false }
  }
  return { total: mesmasDesc.length, mesmaDescricao: true }
}

export function ExtratoRevisaoTab({
  revisoes,
  accounts,
  categories,
  subcategories,
  onResolved,
  onRefreshListas,
  onClassificacaoAtiva,
}: ExtratoRevisaoTabProps) {
  const [selectedItem, setSelectedItem] = useState<ExtratoRevisaoItem | null>(null)
  const [modalAcao, setModalAcao] = useState<'baixar' | 'receita' | 'despesa' | 'descartar' | null>(
    null,
  )
  // 0.0.384 — bloco Despesa Recorrente (só SAÍDA)
  const [recorrentesAtivas, setRecorrentesAtivas] = useState<FinanceRecurringExpense[]>([])
  const [loadingRecorrentes, setLoadingRecorrentes] = useState(false)
  // 0.0.389 — terceira opção: despesa única (não recorrente)
  const [recorrenteModo, setRecorrenteModo] = useState<'nova' | 'existente' | 'unica'>('unica')
  const [recorrenteId, setRecorrenteId] = useState('')
  const [descricaoRecorrente, setDescricaoRecorrente] = useState('')
  const [favorecidoRecorrente, setFavorecidoRecorrente] = useState('')
  const [diaVencimento, setDiaVencimento] = useState('')
  const [tipoValor, setTipoValor] = useState<'fixo' | 'variavel'>('variavel')
  const [gestaoCategoriasOpen, setGestaoCategoriasOpen] = useState(false)
  const [aplicarTodas, setAplicarTodas] = useState(false)
  const [resumoLote, setResumoLote] = useState<string | null>(null)

  // Estados de resolução
  const [resolvendo, setResolvendo] = useState(false)
  const [membersList, setMembersList] = useState<Array<{ id: string; nome: string; cpf: string }>>(
    [],
  )
  const [loadingMembers, setLoadingMembers] = useState(false)
  const [selectedMemberId, setSelectedMemberId] = useState<string>('')
  const [memberSearch, setMemberSearch] = useState<string>('')

  // Para receita/despesa
  const [catId, setCatId] = useState('')
  const [subId, setSubId] = useState('')
  const [fornecedor, setFornecedor] = useState('')
  const [descricao, setDescricao] = useState('')
  const [observacao, setObservacao] = useState('')

  // 0.0.416 — restaura a classificação em andamento quando o usuário volta da
  // tela "Gerenciar Categorias" (/financeiro?tab=revisao&classificar=<id>&acao=<acao>),
  // com os dados preenchidos salvos na sessão ao sair.
  const location = useLocation()
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const classificarId = params.get('classificar')
    if (!classificarId) return
    const acaoParam = params.get('acao')
    const acaoValida = acaoParam === 'receita' || acaoParam === 'despesa' ? acaoParam : null
    const raw = sessionStorage.getItem(`classificacao_extrato_${classificarId}`)
    if (!raw || !acaoValida) return
    try {
      const salvo = JSON.parse(raw) as {
        descricao?: string
        observacao?: string
        fornecedor?: string
        catId?: string
        subId?: string
      }
      const item = revisoes.find((r) => r.id === classificarId)
      if (!item) return
      sessionStorage.removeItem(`classificacao_extrato_${classificarId}`)
      setSelectedItem(item)
      setModalAcao(acaoValida)
      setDescricao(salvo.descricao ?? item.descricao)
      setObservacao(salvo.observacao ?? '')
      setFornecedor(salvo.fornecedor ?? '')
      setCatId(salvo.catId ?? '')
      setSubId(salvo.subId ?? '')
    } catch {
      sessionStorage.removeItem(`classificacao_extrato_${classificarId}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search, revisoes])

  // 0.0.416 — enquanto a classificação (receita/despesa) está em andamento,
  // salva os dados preenchidos na sessão e informa o pai, para que o retorno
  // da tela "Gerenciar Categorias" reabra o modal exatamente como estava.
  useEffect(() => {
    if ((modalAcao === 'receita' || modalAcao === 'despesa') && selectedItem) {
      sessionStorage.setItem(
        `classificacao_extrato_${selectedItem.id}`,
        JSON.stringify({ descricao, observacao, fornecedor, catId, subId }),
      )
      onClassificacaoAtiva?.({ itemId: selectedItem.id, acao: modalAcao })
    } else {
      if (selectedItem) {
        sessionStorage.removeItem(`classificacao_extrato_${selectedItem.id}`)
      }
      onClassificacaoAtiva?.(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalAcao, selectedItem, descricao, observacao, fornecedor, catId, subId])

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  const formatDate = (iso: string) => {
    if (!iso) return '-'
    const p = iso.substring(0, 10).split('-')
    if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}`
    return iso
  }

  const handleOpenModal = async (
    item: ExtratoRevisaoItem,
    acao: 'baixar' | 'receita' | 'despesa' | 'descartar',
  ) => {
    setSelectedItem(item)
    setModalAcao(acao)
    setDescricao(item.descricao)
    setObservacao('')
    setFornecedor('')
    setAplicarTodas(false)
    setResumoLote(null)

    if (acao === 'baixar') {
      setSelectedMemberId(item.candidatos_json?.[0]?.id || '')
      setMemberSearch('')
      if (membersList.length === 0) {
        try {
          setLoadingMembers(true)
          const allM = await getAllMembersSimple()
          setMembersList(allM.map((m) => ({ id: m.id, nome: m.nome, cpf: m.cpf })))
        } catch (_) {
          // ignore
        } finally {
          setLoadingMembers(false)
        }
      }
    } else if (acao === 'receita') {
      const defaultCat = categories.find((c) => c.tipo === 'receita')
      setCatId(defaultCat ? defaultCat.id : '')
      setSubId('')
    } else if (acao === 'despesa') {
      const defaultCat = categories.find((c) => c.tipo === 'despesa')
      setCatId(defaultCat ? defaultCat.id : '')
      setSubId('')

      // 0.0.384 — bloco Despesa Recorrente: reset + carrega recorrentes ativas
      // e aplica a sugestão do importador (motivo despesa_pendente com candidato
      // do tipo "recorrente") como pré-seleção da opção (b) "Já consta".
      setRecorrenteModo('nova')
      setRecorrenteId('')
      setDescricaoRecorrente(item.descricao)
      setFavorecidoRecorrente('')
      setDiaVencimento('')
      setTipoValor('variavel')
      setRecorrentesAtivas([])
      setLoadingRecorrentes(true)
      // 0.0.389 — pré-seleção: com sugestão válida de recorrente abre em "Já consta";
      // sem sugestão, abre em "Despesa única (não recorrente)".
      getRecurringExpenses('ativa = true')
        .then((lista) => {
          setRecorrentesAtivas(lista)
          const sugestao = item.candidatos_json?.find(isRecorrenteSugerida)
          const existeNaLista = sugestao
            ? lista.some((r) => r.id === sugestao.id && r.ativa)
            : false
          if (sugestao && existeNaLista) {
            setRecorrenteModo('existente')
            setRecorrenteId(sugestao.id)
          } else {
            setRecorrenteModo('unica')
            setRecorrenteId('')
          }
        })
        .catch(() => {
          setRecorrentesAtivas([])
          setRecorrenteModo('unica')
        })
        .finally(() => setLoadingRecorrentes(false))
    }
  }
  const handleConfirmarResolucao = async () => {
    if (!selectedItem || !modalAcao) return

    try {
      setResolvendo(true)

      const aplicarLote = aplicarTodas
      let res
      if (modalAcao === 'baixar') {
        if (!selectedMemberId) {
          toast({
            title: 'Associado obrigatório',
            description: 'Selecione o associado para baixar a mensalidade.',
            variant: 'destructive',
          })
          return
        }
        res = await resolverExtratoRevisao({
          revisao_id: selectedItem.id,
          acao: 'baixar_mensalidade',
          member_id: selectedMemberId,
          aplicar_todas_iguais: aplicarLote,
        })
      } else if (modalAcao === 'receita') {
        res = await resolverExtratoRevisao({
          revisao_id: selectedItem.id,
          acao: 'classificar_receita',
          categoria_id: catId || undefined,
          subcategoria_id: subId || undefined,
          descricao: descricao.trim() || undefined,
          observacao: observacao.trim() || undefined,
          aplicar_todas_iguais: aplicarLote,
        })
      } else if (modalAcao === 'despesa') {
        // 0.0.384 — SAÍDA pode seguir o caminho antigo (despesa simples) ou
        // o novo bloco "Despesa Recorrente" (nova recorrente / já consta).
        const isSaida = selectedItem.tipo === 'saida'
        // 0.0.389 — recorrenteModo 'unica' cai no else, que usa o caminho antigo
        // classificar_despesa (despesa comum, sem criar nem vincular recorrente).
        if (isSaida && recorrenteModo === 'nova') {
          const dia = parseInt(diaVencimento, 10)
          if (!descricaoRecorrente.trim() || !(dia >= 1 && dia <= 31)) {
            toast({
              title: 'Dados incompletos',
              description: 'Informe a descrição da recorrente e um dia de vencimento entre 1 e 31.',
              variant: 'destructive',
            })
            return
          }
          res = await resolverExtratoRevisao({
            revisao_id: selectedItem.id,
            acao: 'recorrente_nova',
            categoria_id: catId || undefined,
            subcategoria_id: subId || undefined,
            fornecedor: fornecedor.trim() || undefined,
            descricao: descricao.trim() || undefined,
            observacao: observacao.trim() || undefined,
            recorrente_descricao: descricaoRecorrente.trim(),
            recorrente_favorecido: favorecidoRecorrente.trim() || undefined,
            recorrente_dia_vencimento: dia,
            recorrente_tipo_valor: tipoValor,
            aplicar_todas_iguais: aplicarLote,
          })
        } else if (isSaida && recorrenteModo === 'existente') {
          if (!recorrenteId) {
            toast({
              title: 'Recorrente obrigatória',
              description: 'Escolha qual despesa recorrente já cadastrada esta linha pertence.',
              variant: 'destructive',
            })
            return
          }
          res = await resolverExtratoRevisao({
            revisao_id: selectedItem.id,
            acao: 'recorrente_existente',
            categoria_id: catId || undefined,
            subcategoria_id: subId || undefined,
            fornecedor: fornecedor.trim() || undefined,
            descricao: descricao.trim() || undefined,
            observacao: observacao.trim() || undefined,
            recorrente_id: recorrenteId,
            aplicar_todas_iguais: aplicarLote,
          })
        } else {
          res = await resolverExtratoRevisao({
            revisao_id: selectedItem.id,
            acao: 'classificar_despesa',
            categoria_id: catId || undefined,
            subcategoria_id: subId || undefined,
            fornecedor: fornecedor.trim() || undefined,
            descricao: descricao.trim() || undefined,
            observacao: observacao.trim() || undefined,
            aplicar_todas_iguais: aplicarLote,
          })
        }
      } else if (modalAcao === 'descartar') {
        res = await resolverExtratoRevisao({
          revisao_id: selectedItem.id,
          acao: 'descartar',
          motivo: observacao.trim() || 'Descartado pelo operador',
          aplicar_todas_iguais: aplicarLote,
        })
      }

      if (!res?.success) {
        throw new Error(res?.error || 'Erro ao resolver pendência')
      }

      if (res.lote) {
        // Resumo do lote aplicado (0.0.376) — modal mostra o que foi feito
        setResumoLote(res.message || 'Lote aplicado.')
      } else {
        toast({
          title: 'Pendência resolvida!',
          description: res.message,
        })
      }

      setSelectedItem(null)
      setModalAcao(null)
      onResolved()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao resolver'
      toast({
        title: 'Falha na resolução',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setResolvendo(false)
    }
  }

  const filteredMembers = membersList
    .filter((m) => {
      if (!memberSearch.trim()) return true
      const term = memberSearch.toLowerCase()
      return m.nome.toLowerCase().includes(term) || m.cpf.includes(term)
    })
    .slice(0, 30)

  // 0.0.376/0.0.388 — outras linhas pendentes com a mesma descrição (ou descrição
  // + valor, quando todos os valores batem) à linha aberta no modal
  const contagemIguais = selectedItem ? contarIguais(selectedItem, revisoes) : null
  const iguaisCount = contagemIguais ? contagemIguais.total : 0
  const iguaisValoresDiferem = contagemIguais ? contagemIguais.mesmaDescricao : false

  const catSubcategories = subcategories.filter((s) => s.categoria === catId)

  return (
    <Card className="border-slate-200 shadow-sm">
      <CardHeader className="py-4 px-6 border-b border-slate-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-amber-600" />
              Linhas de Extrato Pendentes de Revisão
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Lançamentos bancários não identificados ou com múltiplos candidatos possíveis
            </CardDescription>
          </div>
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50 text-amber-800 font-semibold self-start sm:self-auto"
          >
            {revisoes.length} pendente(s)
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {/* 0.0.376 — resumo do lote aplicado */}
        {resumoLote && (
          <div className="mx-6 mt-4 flex items-start justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
            <div className="flex items-start gap-2">
              <Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-600" />
              <p className="font-medium">{resumoLote}</p>
            </div>
            <button
              type="button"
              className="text-emerald-700 hover:text-emerald-900 shrink-0"
              aria-label="Fechar resumo do lote"
              onClick={() => setResumoLote(null)}
            >
              ✕
            </button>
          </div>
        )}
        {revisoes.length === 0 ? (
          <div className="p-10 text-center text-slate-500 text-sm">
            Nenhuma linha pendente de revisão. Todos os extratos estão 100% conciliados!
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50">
                <TableHead className="w-[100px]">Data</TableHead>
                <TableHead>Conta</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Descrição / Histórico</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead className="text-right w-[240px]">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {revisoes.map((rev) => (
                <TableRow key={rev.id} className="hover:bg-amber-50/30">
                  <TableCell className="text-xs font-medium text-slate-700">
                    {formatDate(rev.data)}
                  </TableCell>
                  <TableCell className="text-xs text-slate-800 font-medium">
                    {rev.expand?.conta?.apelido || 'Conta'}
                  </TableCell>
                  <TableCell className="text-xs">
                    <Badge
                      variant="outline"
                      className={
                        rev.tipo === 'entrada'
                          ? 'border-emerald-300 text-emerald-800 bg-emerald-50'
                          : 'border-rose-300 text-rose-800 bg-rose-50'
                      }
                    >
                      {rev.tipo === 'entrada' ? 'Crédito' : 'Débito'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-slate-800">
                    <p className="font-semibold">{rev.descricao}</p>
                    {rev.candidatos_json && rev.candidatos_json.length > 0 && (
                      <p className="text-[11px] text-amber-700 mt-0.5">
                        Candidatos: {rev.candidatos_json.map((c) => c.nome).join(', ')}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-slate-500">
                    {rev.motivo_revisao === 'incerta'
                      ? 'Candidatos múltiplos'
                      : rev.motivo_revisao === 'despesa_pendente'
                        ? 'Despesa a classificar'
                        : 'Sem correspondência'}
                  </TableCell>
                  <TableCell
                    className={`text-xs text-right font-bold ${
                      rev.tipo === 'entrada' ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {rev.tipo === 'entrada' ? '+' : '-'} {formatCurrency(rev.valor)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      {rev.tipo === 'entrada' ? (
                        <>
                          <Button
                            size="sm"
                            className="h-7 text-xs bg-emerald-700 hover:bg-emerald-800 text-white gap-1"
                            onClick={() => handleOpenModal(rev, 'baixar')}
                          >
                            <UserCheck className="h-3 w-3" />
                            Baixar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs border-slate-300 text-slate-700"
                            onClick={() => handleOpenModal(rev, 'receita')}
                          >
                            Outra Receita
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          className="h-7 text-xs bg-rose-700 hover:bg-rose-800 text-white gap-1"
                          onClick={() => handleOpenModal(rev, 'despesa')}
                        >
                          <Receipt className="h-3 w-3" />
                          Classificar
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                        title="Descartar"
                        onClick={() => handleOpenModal(rev, 'descartar')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* Modal de Ação de Resolução */}
      <Dialog open={!!modalAcao} onOpenChange={(o) => !o && setModalAcao(null)}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>
              {modalAcao === 'baixar' && 'Baixar Mensalidade de Associado'}
              {modalAcao === 'receita' && 'Classificar como Outra Receita'}
              {modalAcao === 'despesa' && 'Classificar como Despesa'}
              {modalAcao === 'descartar' && 'Descartar Linha de Extrato'}
            </DialogTitle>
            <DialogDescription>
              {selectedItem && (
                <span>
                  Lançamento de{' '}
                  <strong
                    className={
                      selectedItem.tipo === 'entrada' ? 'text-emerald-700' : 'text-rose-700'
                    }
                  >
                    {formatCurrency(selectedItem.valor)}
                  </strong>{' '}
                  em {formatDate(selectedItem.data)} ({selectedItem.descricao})
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {/* 0.0.376 — aviso de linhas idênticas pendentes + opção de aplicar em lote */}
          {selectedItem && iguaisCount > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600" />
                <div>
                  <p className="font-semibold">
                    {iguaisValoresDiferem
                      ? iguaisCount === 1
                        ? 'Mais 1 linha com a mesma descrição'
                        : `Mais ${iguaisCount} linhas com a mesma descrição`
                      : iguaisCount === 1
                        ? 'Mais 1 linha idêntica'
                        : `Mais ${iguaisCount} linhas idênticas`}
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    {iguaisValoresDiferem
                      ? iguaisCount === 1
                        ? 'Há outra linha pendente na fila com a mesma descrição (valores podem diferir).'
                        : `Há outras ${iguaisCount} linhas pendentes na fila com a mesma descrição (valores podem diferir).`
                      : iguaisCount === 1
                        ? 'Há outra linha pendente na fila com a mesma descrição, valor e tipo.'
                        : `Há outras ${iguaisCount} linhas pendentes na fila com a mesma descrição, valor e tipo.`}
                  </p>
                  <label className="flex items-center gap-2 mt-1.5 cursor-pointer select-none">
                    <Checkbox
                      checked={aplicarTodas}
                      onCheckedChange={(v) => setAplicarTodas(v === true)}
                      aria-label="Aplicar esta classificação a todas as linhas idênticas"
                    />
                    <span className="font-medium">Aplicar a todas</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          <div className="py-4 space-y-4">
            {modalAcao === 'baixar' && (
              <div className="space-y-3">
                {selectedItem?.candidatos_json && selectedItem.candidatos_json.length > 0 && (
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">
                      Candidatos Sugeridos pelo Sistema:
                    </Label>
                    <div className="grid gap-1.5 mt-1.5">
                      {selectedItem.candidatos_json.filter(isCandidatoMembro).map((c) => (
                        <div
                          key={c.id}
                          onClick={() => setSelectedMemberId(c.id)}
                          className={`p-2.5 rounded-md border text-xs cursor-pointer transition-colors flex items-center justify-between ${
                            selectedMemberId === c.id
                              ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-900'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <p>{c.nome}</p>
                            <p className="text-[11px] text-slate-500">
                              CPF: {c.cpf} • {c.motivo}
                            </p>
                          </div>
                          {selectedMemberId === c.id && (
                            <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100">
                  <Label className="text-xs font-semibold text-slate-700">
                    Ou selecione outro associado da base:
                  </Label>
                  <div className="mt-1.5 relative">
                    <Input
                      placeholder="Buscar por nome ou CPF..."
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      className="text-xs h-8"
                    />
                  </div>

                  <div className="mt-2 max-h-[160px] overflow-y-auto border border-slate-200 rounded-md p-1 space-y-1">
                    {loadingMembers ? (
                      <p className="text-xs text-slate-400 p-2 text-center">
                        Carregando associados...
                      </p>
                    ) : filteredMembers.length === 0 ? (
                      <p className="text-xs text-slate-400 p-2 text-center">
                        Nenhum associado encontrado.
                      </p>
                    ) : (
                      filteredMembers.map((m) => (
                        <div
                          key={m.id}
                          onClick={() => setSelectedMemberId(m.id)}
                          className={`p-1.5 px-2 rounded text-xs cursor-pointer flex justify-between items-center ${
                            selectedMemberId === m.id
                              ? 'bg-emerald-100 text-emerald-900 font-semibold'
                              : 'hover:bg-slate-100'
                          }`}
                        >
                          <span>{m.nome}</span>
                          <span className="text-slate-400 text-[11px]">{m.cpf}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {(modalAcao === 'receita' || modalAcao === 'despesa') && (
              <div className="space-y-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs">Descrição do Lançamento *</Label>
                  <Input
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                    className="text-xs h-9"
                  />
                </div>

                {modalAcao === 'despesa' && (
                  <div className="grid gap-1.5">
                    <Label className="text-xs">Fornecedor / Beneficiário</Label>
                    <Input
                      value={fornecedor}
                      onChange={(e) => setFornecedor(e.target.value)}
                      placeholder="Ex: Celesc, Mercado, Posto..."
                      className="text-xs h-9"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <Label className="text-xs">Categoria *</Label>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 hover:text-teal-900 hover:underline"
                        aria-label="Gerenciar categorias (criar ou renomear)"
                        title="Criar ou renomear categoria"
                        onClick={() => setGestaoCategoriasOpen(true)}
                      >
                        <Settings2 className="h-3 w-3" />
                        Gerenciar
                      </button>
                    </div>
                    <Select value={catId} onValueChange={setCatId}>
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {categories
                          .filter(
                            (c) => c.tipo === (modalAcao === 'receita' ? 'receita' : 'despesa'),
                          )
                          .map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.nome}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <Label className="text-xs">Subcategoria</Label>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 hover:text-teal-900 hover:underline"
                        aria-label="Gerenciar subcategorias (criar ou renomear)"
                        title="Criar ou renomear subcategoria"
                        onClick={() => setGestaoCategoriasOpen(true)}
                      >
                        <Settings2 className="h-3 w-3" />
                        Gerenciar
                      </button>
                    </div>
                    <Select
                      value={subId}
                      onValueChange={setSubId}
                      disabled={!catId || catSubcategories.length === 0}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue placeholder="Opcional" />
                      </SelectTrigger>
                      <SelectContent>
                        {catSubcategories.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {/* 0.0.384 — Bloco Despesa Recorrente (só SAÍDA) */}
            {modalAcao === 'despesa' && selectedItem?.tipo === 'saida' && (
              <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/50 p-3">
                <div className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-teal-700" />
                  <span className="text-xs font-semibold text-teal-900">Despesa Recorrente</span>
                </div>
                <RadioGroup
                  value={recorrenteModo}
                  onValueChange={(v) => setRecorrenteModo(v as 'nova' | 'existente' | 'unica')}
                  className="gap-2"
                >
                  <div className="flex items-start gap-2">
                    <RadioGroupItem value="nova" id="rec-modo-nova" className="mt-0.5" />
                    <Label
                      htmlFor="rec-modo-nova"
                      className="text-xs font-normal cursor-pointer leading-snug"
                    >
                      Registrar como nova recorrente
                    </Label>
                  </div>
                  {recorrenteModo === 'nova' && (
                    <div className="space-y-2 pl-6">
                      <div className="grid gap-1.5">
                        <Label className="text-xs">Descrição da Recorrente *</Label>
                        <Input
                          value={descricaoRecorrente}
                          onChange={(e) => setDescricaoRecorrente(e.target.value)}
                          placeholder="Ex: Energia elétrica Enel"
                          className="text-xs h-9"
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label className="text-xs">Favorecido</Label>
                        <Input
                          value={favorecidoRecorrente}
                          onChange={(e) => setFavorecidoRecorrente(e.target.value)}
                          placeholder="Ex: Enel Distribuição"
                          className="text-xs h-9"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="grid gap-1.5">
                          <Label className="text-xs">Dia de Vencimento *</Label>
                          <Input
                            type="number"
                            min={1}
                            max={31}
                            inputMode="numeric"
                            value={diaVencimento}
                            onChange={(e) => setDiaVencimento(e.target.value)}
                            placeholder="Ex: 10"
                            className="text-xs h-9"
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label className="text-xs">Tipo de Valor</Label>
                          <Select
                            value={tipoValor}
                            onValueChange={(v) => setTipoValor(v as 'fixo' | 'variavel')}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="variavel">Variável</SelectItem>
                              <SelectItem value="fixo">Fixo</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="flex items-start gap-2">
                    <RadioGroupItem value="existente" id="rec-modo-existente" className="mt-0.5" />
                    <Label
                      htmlFor="rec-modo-existente"
                      className="text-xs font-normal cursor-pointer leading-snug"
                    >
                      Já consta no cadastro
                    </Label>
                  </div>
                  {/* 0.0.389 — terceira opção: despesa única (não recorrente) */}
                  <div className="flex items-start gap-2">
                    <RadioGroupItem value="unica" id="rec-modo-unica" className="mt-0.5" />
                    <Label
                      htmlFor="rec-modo-unica"
                      className="text-xs font-normal cursor-pointer leading-snug"
                    >
                      Despesa única (não recorrente)
                    </Label>
                  </div>
                  {recorrenteModo === 'existente' && (
                    <div className="space-y-1.5 pl-6">
                      {loadingRecorrentes ? (
                        <p className="text-xs text-slate-500">Carregando recorrentes…</p>
                      ) : recorrentesAtivas.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Nenhuma despesa recorrente ativa cadastrada.
                        </p>
                      ) : (
                        <Select value={recorrenteId} onValueChange={setRecorrenteId}>
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue placeholder="Selecione a recorrente" />
                          </SelectTrigger>
                          <SelectContent>
                            {recorrentesAtivas.map((r) => (
                              <SelectItem key={r.id} value={r.id}>
                                {r.descricao}
                                {r.favorecido ? ` — ${r.favorecido}` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  )}
                </RadioGroup>
              </div>
            )}
            {modalAcao === 'descartar' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">
                  Ao descartar, a linha será marcada como descartada e não gerará lançamentos
                  financeiros nem baixas de mensalidade.
                </p>
                <div className="grid gap-1.5">
                  <Label className="text-xs">Motivo do Descarte</Label>
                  <Input
                    placeholder="Ex: Lançamento estornado / Duplicidade externa..."
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    className="text-xs h-9"
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalAcao(null)}
              disabled={resolvendo}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className={
                modalAcao === 'descartar'
                  ? 'bg-rose-700 hover:bg-rose-800 text-white'
                  : 'bg-[#0F3A4D] hover:bg-[#154d66] text-white'
              }
              onClick={handleConfirmarResolucao}
              disabled={resolvendo}
            >
              {resolvendo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                  Salvando...
                </>
              ) : (
                'Confirmar Resolução'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Gestão rápida de categorias/subcategorias (criar/renomear sem sair do fluxo).
          0.0.416 — ao fechar, o modal de classificação permanece aberto (modalAcao
          não é alterado) e o item recém-criado é pré-selecionado nos selects. */}
      <GestaoCategoriasRapida
        open={gestaoCategoriasOpen}
        onOpenChange={setGestaoCategoriasOpen}
        categories={categories}
        subcategories={subcategories}
        onListasAtualizadas={() => onRefreshListas?.()}
        onItemCriado={(item) => {
          if (item.tipo === 'categoria') {
            setCatId(item.id)
            setSubId('')
          } else {
            setSubId(item.id)
          }
        }}
      />
    </Card>
  )
}
export default ExtratoRevisaoTab
