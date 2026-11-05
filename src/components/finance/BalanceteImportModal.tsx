import { useState, useEffect, useMemo } from 'react'
import {
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Loader2,
  ArrowRight,
  ArrowLeft,
  Building2,
  Tags,
  Layers,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from '@/hooks/use-toast'
import { Account, FinanceCategory, FinanceSubcategory } from '@/types/association'
import {
  parseBalanceteCsv,
  normalizeAccountNameKey,
  ParsedBalanceteResult,
  buildBalanceteFingerprint,
} from '@/services/balanceteParser'
import {
  getFinanceCategories,
  getFinanceSubcategories,
  executarImportacaoBalancete,
  ExecutarBalanceteResponse,
} from '@/services/financeService'
import { AccountMappingStep } from './AccountMappingStep'
import { CategoryMappingStep, CategoryMappingItem } from './CategoryMappingStep'
import { BalancetePreviewSummaryStep } from './BalancetePreviewSummaryStep'
import { QuickCreateAccountModal } from './QuickCreateAccountModal'

export interface BalanceteImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: Account[]
  onSuccess: () => void
  onAccountCreated?: (newAccount: Account) => void
}

type Step = 'upload' | 'account_mapping' | 'category_mapping' | 'preview_summary' | 'result'

const STORAGE_KEY_ACCOUNT_MAPPING = 'saccampec_balancete_account_mapping_v1'
const STORAGE_KEY_CAT_MAPPING = 'saccampec_balancete_category_mapping_v1'

export function BalanceteImportModal({
  open,
  onOpenChange,
  accounts: externalAccounts,
  onSuccess,
  onAccountCreated,
}: BalanceteImportModalProps) {
  const [step, setStep] = useState<Step>('upload')
  const [internalAccounts, setInternalAccounts] = useState<Account[]>(externalAccounts)

  // Sincronizar quando a lista externa mudar
  useEffect(() => {
    setInternalAccounts(externalAccounts)
  }, [externalAccounts])
  const [file, setFile] = useState<File | null>(null)
  const [dataCorte, setDataCorte] = useState<string>('')
  const [parsing, setParsing] = useState(false)
  const [confirming, setConfirming] = useState(false)

  // Dados parseados
  const [parsedData, setParsedData] = useState<ParsedBalanceteResult | null>(null)

  // Categorias e subcategorias do sistema
  const [categories, setCategories] = useState<FinanceCategory[]>([])
  const [subcategories, setSubcategories] = useState<FinanceSubcategory[]>([])

  // Mapeamento de contas: nomeNoArquivo -> accountId
  const [accountMapping, setAccountMapping] = useState<Record<string, string>>({})

  // Mapeamento de categorias
  const [categoryMappings, setCategoryMappings] = useState<CategoryMappingItem[]>([])

  // Modal de criação rápida de conta
  const [createAccountModalOpen, setCreateAccountModalOpen] = useState(false)
  const [accountToCreateName, setAccountToCreateName] = useState('')

  // Resultado
  const [resultData, setResultData] = useState<ExecutarBalanceteResponse | null>(null)

  // Carregar categorias ao abrir
  useEffect(() => {
    if (open) {
      setStep('upload')
      setFile(null)
      setParsedData(null)
      setResultData(null)
      loadCategoriesData()
      loadSavedAccountMapping()
    }
  }, [open])

  const loadCategoriesData = async () => {
    try {
      const [cats, subs] = await Promise.all([getFinanceCategories(), getFinanceSubcategories()])
      setCategories(cats)
      setSubcategories(subs)
    } catch {
      /* ignore */
    }
  }

  const loadSavedAccountMapping = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACCOUNT_MAPPING)
      if (saved) {
        setAccountMapping(JSON.parse(saved))
      }
    } catch {
      /* ignore */
    }
  }

  const saveAccountMappingToStorage = (newMap: Record<string, string>) => {
    try {
      localStorage.setItem(STORAGE_KEY_ACCOUNT_MAPPING, JSON.stringify(newMap))
    } catch {
      /* ignore */
    }
  }

  // Sugerir mapeamento inteligente de conta ao fazer parse
  const autoMapAccounts = (contasNoArquivo: string[], existingMap: Record<string, string>) => {
    const updated = { ...existingMap }

    for (const cNome of contasNoArquivo) {
      if (updated[cNome]) continue

      const normArquivo = normalizeAccountNameKey(cNome)
      // Procurar conta cadastrada com apelido que bata
      const match = internalAccounts.find((acc) => {
        const normAcc = normalizeAccountNameKey(acc.apelido)
        return (
          normArquivo === normAcc ||
          normArquivo.includes(normAcc) ||
          normAcc.includes(normArquivo) ||
          // Casos específicos comuns
          (cNome.toLowerCase().includes('caix') && acc.tipo === 'caixa') ||
          (cNome.includes('100.184') && acc.apelido.includes('100.184')) ||
          (cNome.includes('2.414') && acc.apelido.includes('2.414')) ||
          (cNome.toLowerCase().includes('santander') &&
            acc.apelido.toLowerCase().includes('santander'))
        )
      })

      if (match) {
        updated[cNome] = match.id
      }
    }

    setAccountMapping(updated)
    saveAccountMappingToStorage(updated)
  }

  // Sugerir mapeamento inicial de categorias
  const buildInitialCategoryMappings = (
    rows: ParsedBalanceteResult['rows'],
    cats: FinanceCategory[],
    subs: FinanceSubcategory[],
  ): CategoryMappingItem[] => {
    const uniqueCombos = new Map<string, { cat: string; sub: string }>()

    for (const r of rows) {
      if (r.isSpecialRow) continue
      const key = `${r.categoria}___${r.subcateg}`
      if (!uniqueCombos.has(key)) {
        uniqueCombos.set(key, { cat: r.categoria, sub: r.subcateg })
      }
    }

    // Tentar recuperar do localStorage
    let savedCatMap: Record<string, { catId: string; subId: string }> = {}
    try {
      const saved = localStorage.getItem(STORAGE_KEY_CAT_MAPPING)
      if (saved) savedCatMap = JSON.parse(saved)
    } catch {
      /* ignore */
    }

    const items: CategoryMappingItem[] = []

    uniqueCombos.forEach(({ cat, sub }) => {
      const key = `${cat}___${sub}`
      const saved = savedCatMap[key]

      const upperCat = cat.toUpperCase()
      const upperSub = sub.toUpperCase()

      const isMensalidade =
        upperCat.includes('MENSALIDADE') ||
        upperSub.includes('MENSALIDADE') ||
        upperCat.includes('SOCIO') ||
        upperCat.includes('SÓCIO') ||
        upperSub.includes('SOCIO') ||
        upperSub.includes('SÓCIO')

      let catRelId = saved?.catId || ''
      let subRelId = saved?.subId || ''

      if (!catRelId) {
        if (isMensalidade) {
          const recCat = cats.find((c) => c.tipo === 'receita' && c.nome.includes('Receitas'))
          if (recCat) {
            catRelId = recCat.id
            const mensSub = subs.find(
              (s) => s.categoria === recCat.id && s.nome.includes('Mensalidades'),
            )
            if (mensSub) subRelId = mensSub.id
          }
        } else if (upperCat.includes('RENDIMENTO') || upperCat.includes('APLICACAO')) {
          const recCat = cats.find((c) => c.tipo === 'receita')
          if (recCat) {
            catRelId = recCat.id
            const rendSub = subs.find(
              (s) => s.categoria === recCat.id && s.nome.includes('Rendimento'),
            )
            if (rendSub) subRelId = rendSub.id
          }
        } else if (upperCat.includes('BENEF')) {
          const benCat = cats.find((c) => c.nome.includes('Benefícios'))
          if (benCat) catRelId = benCat.id
        } else if (upperCat.includes('TRANSF') || upperCat.includes('SUPRIMENTO')) {
          const transCat = cats.find((c) => c.tipo === 'transferencia')
          if (transCat) catRelId = transCat.id
        } else {
          // Despesas Administrativas por padrão
          const desCat = cats.find(
            (c) => c.nome.includes('Administrativas') || c.tipo === 'despesa',
          )
          if (desCat) catRelId = desCat.id
        }
      }

      items.push({
        categoriaOriginal: cat,
        subcategoriaOriginal: sub,
        categoriaRelId: catRelId,
        subcategoriaRelId: subRelId,
        isMensalidade,
      })
    })

    return items
  }

  // Upload do arquivo
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (!selected) return

    setFile(selected)
    setParsing(true)

    try {
      // Ler arquivo como texto
      const text = await selected.text()
      const parsed = parseBalanceteCsv(text)

      if (parsed.errosCriticos.length > 0) {
        toast({
          title: 'Erro no arquivo CSV',
          description: parsed.errosCriticos[0],
          variant: 'destructive',
        })
        setParsing(false)
        return
      }

      setParsedData(parsed)
      autoMapAccounts(parsed.contasUnicas, accountMapping)

      const initialCatMappings = buildInitialCategoryMappings(
        parsed.rows,
        categories,
        subcategories,
      )
      setCategoryMappings(initialCatMappings)

      toast({
        title: 'Arquivo lido com sucesso',
        description: `${parsed.contasUnicas.length} contas e ${parsed.mesesUnicos.length} meses identificados (${parsed.totalTransacoes} lançamentos).`,
      })
    } catch (err: any) {
      toast({
        title: 'Falha ao processar arquivo',
        description: err?.message || 'Não foi possível ler o arquivo CSV.',
        variant: 'destructive',
      })
    } finally {
      setParsing(false)
    }
  }

  const handleUpdateAccountMapping = (contaNome: string, accountId: string) => {
    const updated = { ...accountMapping, [contaNome]: accountId }
    setAccountMapping(updated)
    saveAccountMappingToStorage(updated)
  }

  const handleUpdateCategoryMapping = (
    catOriginal: string,
    subOriginal: string,
    categoriaRelId: string,
    subcategoriaRelId: string,
  ) => {
    const updated = categoryMappings.map((item) => {
      if (item.categoriaOriginal === catOriginal && item.subcategoriaOriginal === subOriginal) {
        return { ...item, categoriaRelId, subcategoriaRelId }
      }
      return item
    })
    setCategoryMappings(updated)

    // Salvar no storage
    try {
      const savedMap: Record<string, { catId: string; subId: string }> = {}
      for (const it of updated) {
        savedMap[`${it.categoriaOriginal}___${it.subcategoriaOriginal}`] = {
          catId: it.categoriaRelId || '',
          subId: it.subcategoriaRelId || '',
        }
      }
      localStorage.setItem(STORAGE_KEY_CAT_MAPPING, JSON.stringify(savedMap))
    } catch {
      /* ignore */
    }
  }

  // Execução final da importação
  const handleConfirmImport = async () => {
    if (!parsedData) return

    setConfirming(true)
    try {
      // Montar lista de transações resolvidas para envio
      const catMapLookup = new Map<string, CategoryMappingItem>()
      for (const cm of categoryMappings) {
        catMapLookup.set(`${cm.categoriaOriginal}___${cm.subcategoriaOriginal}`, cm)
      }

      const txPayload = parsedData.rows
        .filter((r) => !r.isSpecialRow)
        .map((r) => {
          const contaId = accountMapping[r.conta] || ''
          const cm = catMapLookup.get(`${r.categoria}___${r.subcateg}`)
          const tipo: 'entrada' | 'saida' = r.pagamento > 0 ? 'saida' : 'entrada'
          const valor = r.pagamento > 0 ? r.pagamento : r.deposito
          const dataIso = r.dataPagto || `${new Date().toISOString().substring(0, 10)}`
          const descricao = r.favorecido || r.categoria || 'Lançamento balancete'
          const fp = buildBalanceteFingerprint(contaId, dataIso, valor, descricao)

          // Obter nome legível da categoria
          let catNome = r.categoria
          if (cm?.categoriaRelId) {
            const catObj = categories.find((c) => c.id === cm.categoriaRelId)
            if (catObj) catNome = catObj.nome
          }

          return {
            index: r.index,
            conta_id: contaId,
            conta_nome: r.conta,
            tipo,
            valor,
            data: dataIso,
            descricao,
            favorecido: r.favorecido,
            categoria_original: r.categoria,
            subcategoria_original: r.subcateg,
            categoria_nome: catNome,
            categoria_rel_id: cm?.categoriaRelId,
            subcategoria_rel_id: cm?.subcategoriaRelId,
            mes_prod: r.mesProd,
            fingerprint: fp,
            is_mensalidade: cm?.isMensalidade,
          }
        })

      const res = await executarImportacaoBalancete({
        transacoes: txPayload,
        transfer_pairs: parsedData.transferPairs,
        data_corte: dataCorte || undefined,
      })

      setResultData(res)
      setStep('result')
      onSuccess()
      toast({
        title: 'Importação Concluída!',
        description: res.message,
      })
    } catch (err: any) {
      toast({
        title: 'Erro na importação',
        description: err?.message || 'Falha ao gravar lançamentos do balancete.',
        variant: 'destructive',
      })
    } finally {
      setConfirming(false)
    }
  }

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-6 overflow-hidden">
          <DialogHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-primary" />
                <DialogTitle>Importar Balancete do Sistema Antigo</DialogTitle>
              </div>
              <Badge variant="outline" className="text-xs">
                Etapa{' '}
                {step === 'upload'
                  ? '1'
                  : step === 'account_mapping'
                    ? '2'
                    : step === 'category_mapping'
                      ? '3'
                      : step === 'preview_summary'
                        ? '4'
                        : '5'}{' '}
                de 5
              </Badge>
            </div>
            <DialogDescription>
              Importação multi-contas e multi-meses com validação rigorosa da cadeia de saldos,
              roteamento automático e baixas de mensalidades.
            </DialogDescription>
          </DialogHeader>

          {/* Stepper Header */}
          <div className="flex items-center justify-between border-b pb-3 text-xs font-medium text-muted-foreground">
            <div
              className={`flex items-center gap-1.5 ${step === 'upload' ? 'text-primary font-semibold' : ''}`}
            >
              <UploadCloud className="w-4 h-4" />
              <span>1. Arquivo & Corte</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <div
              className={`flex items-center gap-1.5 ${step === 'account_mapping' ? 'text-primary font-semibold' : ''}`}
            >
              <Building2 className="w-4 h-4" />
              <span>2. Roteamento de Contas</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <div
              className={`flex items-center gap-1.5 ${step === 'category_mapping' ? 'text-primary font-semibold' : ''}`}
            >
              <Tags className="w-4 h-4" />
              <span>3. Categorias</span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <div
              className={`flex items-center gap-1.5 ${step === 'preview_summary' ? 'text-primary font-semibold' : ''}`}
            >
              <Layers className="w-4 h-4" />
              <span>4. Validação da Cadeia</span>
            </div>
          </div>

          {/* Conteúdo das Etapas */}
          <div className="flex-1 overflow-y-auto py-3">
            {/* ETAPA 1: UPLOAD E DATA DE CORTE */}
            {step === 'upload' && (
              <div className="space-y-6">
                <div className="border-2 border-dashed rounded-xl p-8 text-center bg-slate-50/50 dark:bg-slate-900/20 hover:bg-slate-50 transition-colors">
                  <FileSpreadsheet className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
                  <h3 className="font-semibold text-base mb-1">
                    Selecione o arquivo CSV do Balancete
                  </h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto mb-4">
                    Suporta arquivos com as colunas MES_PROD, VENCIMENTO, DATA_PAGTO, CONTA,
                    CATEGORIA, SUBCATEG, FAVORECIDO, PAGAMENTO, DEPOSITO e SALDO contendo múltiplos
                    meses e múltiplas contas.
                  </p>

                  <div className="inline-block">
                    <Label
                      htmlFor="balancete-csv-input"
                      className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground text-sm font-medium rounded-md hover:bg-primary/90 transition-colors shadow-sm"
                    >
                      <UploadCloud className="w-4 h-4" />
                      {file ? 'Trocar Arquivo CSV' : 'Escolher Arquivo CSV'}
                    </Label>
                    <Input
                      id="balancete-csv-input"
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </div>

                  {file && (
                    <div className="mt-4 p-3 bg-muted/60 rounded-lg inline-flex items-center gap-2 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="font-semibold">{file.name}</span>
                      <span className="text-muted-foreground">
                        ({(file.size / 1024).toFixed(1)} KB)
                      </span>
                    </div>
                  )}

                  {parsing && (
                    <div className="mt-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      <span>Processando e validando linhas do balancete...</span>
                    </div>
                  )}
                </div>

                {/* Opção de Data de Corte */}
                <div className="p-4 border rounded-lg bg-card space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Calendar className="w-4 h-4 text-primary" />
                    <span>Data de Corte (Opcional)</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Lançamentos anteriores à data de corte vêm 100% do arquivo antigo. Caso haja
                    lançamentos posteriores no balancete, o sistema alertará sobre possíveis
                    duplicidades com registros manuais recentes.
                  </p>
                  <div className="pt-1 max-w-xs">
                    <Input
                      type="date"
                      value={dataCorte}
                      onChange={(e) => setDataCorte(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ETAPA 2: MAPEAMENTO DE CONTAS */}
            {step === 'account_mapping' && parsedData && (
              <AccountMappingStep
                contasNoArquivo={parsedData.contasUnicas}
                mapping={accountMapping}
                accounts={internalAccounts}
                onUpdateMapping={handleUpdateAccountMapping}
                onRequestCreateAccount={(nomeOriginal) => {
                  setAccountToCreateName(nomeOriginal)
                  setCreateAccountModalOpen(true)
                }}
              />
            )}

            {/* ETAPA 3: MAPEAMENTO DE CATEGORIAS */}
            {step === 'category_mapping' && (
              <CategoryMappingStep
                mappings={categoryMappings}
                categories={categories}
                subcategories={subcategories}
                onUpdateCategoryMapping={handleUpdateCategoryMapping}
              />
            )}

            {/* ETAPA 4: RESUMO E VALIDAÇÃO DA CADEIA */}
            {step === 'preview_summary' && parsedData && (
              <BalancetePreviewSummaryStep
                contas={parsedData.contas}
                transferPairs={parsedData.transferPairs}
                avisosCadeia={parsedData.avisosCadeia}
                totalTransacoes={parsedData.totalTransacoes}
                mapping={accountMapping}
              />
            )}

            {/* ETAPA 5: RESULTADO */}
            {step === 'result' && resultData && (
              <div className="space-y-4 py-4 text-center">
                <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-950 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold">Importação Realizada com Sucesso!</h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  {resultData.message}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-w-xl mx-auto pt-2 text-left">
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">
                      Lançamentos Importados
                    </span>
                    <span className="text-lg font-bold text-emerald-600">
                      {resultData.stats.totalImportadas}
                    </span>
                  </div>
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">
                      Despesas Classificadas
                    </span>
                    <span className="text-lg font-bold">
                      {resultData.stats.totalDespesasClassificadas}
                    </span>
                  </div>
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">
                      Mensalidades Baixadas
                    </span>
                    <span className="text-lg font-bold text-blue-600">
                      {resultData.stats.totalMensalidadesBaixadas}
                    </span>
                  </div>
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">
                      Transferências Vinculadas
                    </span>
                    <span className="text-lg font-bold text-sky-600">
                      {resultData.stats.totalTransferencias}
                    </span>
                  </div>
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">Outras Receitas</span>
                    <span className="text-lg font-bold">
                      {resultData.stats.totalOutrasReceitas}
                    </span>
                  </div>
                  {typeof resultData.stats.totalMensalidadesSemCompetencia === 'number' && (
                    <div className="p-3 border rounded-lg bg-card">
                      <span className="text-[11px] text-muted-foreground block">
                        Receitas s/ Aberto
                      </span>
                      <span className="text-lg font-bold text-purple-600">
                        {resultData.stats.totalMensalidadesSemCompetencia}
                      </span>
                    </div>
                  )}
                  <div className="p-3 border rounded-lg bg-card">
                    <span className="text-[11px] text-muted-foreground block">
                      Duplicidades Ignoradas
                    </span>
                    <span className="text-lg font-bold text-amber-600">
                      {resultData.stats.totalDuplicadas}
                    </span>
                  </div>
                </div>

                {resultData.avisosDataCorte && resultData.avisosDataCorte.length > 0 && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 rounded-lg text-left text-xs max-w-xl mx-auto text-amber-900 dark:text-amber-200">
                    <span className="font-semibold block mb-1">
                      Avisos de Lançamentos Posteriores à Data de Corte (
                      {resultData.avisosDataCorte.length}):
                    </span>
                    <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                      {resultData.avisosDataCorte.slice(0, 5).map((av, idx) => (
                        <li key={idx}>{av}</li>
                      ))}
                      {resultData.avisosDataCorte.length > 5 && (
                        <li>e mais {resultData.avisosDataCorte.length - 5} lançamentos...</li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer de Navegação */}
          <DialogFooter className="border-t pt-3 flex items-center justify-between sm:justify-between">
            <div>
              {step !== 'upload' && step !== 'result' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (step === 'account_mapping') setStep('upload')
                    else if (step === 'category_mapping') setStep('account_mapping')
                    else if (step === 'preview_summary') setStep('category_mapping')
                  }}
                  className="gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Voltar
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step === 'upload' && (
                <Button
                  type="button"
                  disabled={!parsedData}
                  onClick={() => setStep('account_mapping')}
                  className="gap-1.5"
                >
                  Avançar para Roteamento
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              )}

              {step === 'account_mapping' && (
                <Button
                  type="button"
                  onClick={() => setStep('category_mapping')}
                  className="gap-1.5"
                >
                  Avançar para Categorias
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              )}

              {step === 'category_mapping' && (
                <Button
                  type="button"
                  onClick={() => setStep('preview_summary')}
                  className="gap-1.5"
                >
                  Visualizar Resumo da Cadeia
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              )}

              {step === 'preview_summary' && (
                <Button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={confirming}
                  className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {confirming ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  Confirmar e Importar Balancete
                </Button>
              )}

              {step === 'result' && (
                <Button type="button" onClick={() => onOpenChange(false)}>
                  Fechar
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Criação Rápida de Conta */}
      <QuickCreateAccountModal
        open={createAccountModalOpen}
        onOpenChange={setCreateAccountModalOpen}
        initialName={accountToCreateName}
        onAccountCreated={(newAcc) => {
          setInternalAccounts((prev) => {
            const exists = prev.some((a) => a.id === newAcc.id)
            if (exists) return prev.map((a) => (a.id === newAcc.id ? newAcc : a))
            return [...prev, newAcc]
          })
          if (onAccountCreated) onAccountCreated(newAcc)
          if (accountToCreateName) {
            handleUpdateAccountMapping(accountToCreateName, newAcc.id)
          }
        }}
      />
    </>
  )
}
