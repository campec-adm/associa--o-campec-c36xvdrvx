import { useState, useEffect } from 'react'
import {
  UploadCloud,
  FileText,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  Loader2,
  FileCheck2,
  Table as TableIcon,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from '@/hooks/use-toast'
import { Account } from '@/types/association'
import {
  parseOfxText,
  parseCsvRows,
  buildExtratoLinhasFromCsv,
  ParsedExtratoLinha,
  CsvPreview,
} from '@/services/extratoParser'
import {
  previewExtrato,
  confirmarExtrato,
  ExtratoPreviewItem,
  ExtratoPreviewResponse,
} from '@/services/financeService'

export interface ExtratoImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: Account[]
  onSuccess: () => void
}

type Step = 'upload' | 'mapping' | 'preview' | 'result'

export function ExtratoImportModal({
  open,
  onOpenChange,
  accounts,
  onSuccess,
}: ExtratoImportModalProps) {
  const [step, setStep] = useState<Step>('upload')
  const [selectedContaId, setSelectedContaId] = useState<string>('')
  const [file, setFile] = useState<File | null>(null)
  const [fileContent, setFileContent] = useState<string>('')
  const [fileType, setFileType] = useState<'ofx' | 'csv'>('ofx')

  // Mapeamento CSV
  const [csvPreview, setCsvPreview] = useState<CsvPreview>({ headers: [], rows: [] })
  const [csvDataCol, setCsvDataCol] = useState<number>(0)
  const [csvDescCol, setCsvDescCol] = useState<number>(1)
  const [csvValorCol, setCsvValorCol] = useState<number>(2)
  const [csvTipoCol, setCsvTipoCol] = useState<number>(-1)

  // Linhas parsed
  const [parsedLinhas, setParsedLinhas] = useState<ParsedExtratoLinha[]>([])

  // Preview do Backend
  const [previewData, setPreviewData] = useState<ExtratoPreviewResponse | null>(null)
  const [editableLinhas, setEditableLinhas] = useState<ExtratoPreviewItem[]>([])
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [confirming, setConfirming] = useState(false)

  // Resultado
  const [resultMessage, setResultMessage] = useState<{
    aplicadas: number
    mensalidades: number
    despesas: number
    revisoes: number
    duplicadas: number
    herdadas: number
  } | null>(null)

  useEffect(() => {
    if (open) {
      setStep('upload')
      setFile(null)
      setFileContent('')
      setPreviewData(null)
      setEditableLinhas([])
      setResultMessage(null)
      if (accounts.length > 0 && !selectedContaId) {
        setSelectedContaId(accounts[0].id)
      }
    }
  }, [open, accounts])

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  const formatDate = (iso: string) => {
    if (!iso) return '-'
    const p = iso.substring(0, 10).split('-')
    if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}`
    return iso
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    setFile(f)

    const isOfx = f.name.toLowerCase().endsWith('.ofx')
    setFileType(isOfx ? 'ofx' : 'csv')

    const reader = new FileReader()
    reader.onload = (event) => {
      const text = (event.target?.result as string) || ''
      setFileContent(text)
    }
    reader.readAsText(f)
  }

  const handleProcessFileToPreview = async () => {
    if (!selectedContaId) {
      toast({
        title: 'Selecione uma conta',
        description: 'É necessário informar em qual conta bancária os lançamentos entrarão.',
        variant: 'destructive',
      })
      return
    }

    if (!fileContent) {
      toast({
        title: 'Selecione um arquivo',
        description: 'Faça upload de um arquivo OFX ou CSV.',
        variant: 'destructive',
      })
      return
    }

    if (fileType === 'csv') {
      const parsedCsv = parseCsvRows(fileContent)
      if (parsedCsv.headers.length === 0 || parsedCsv.rows.length === 0) {
        toast({
          title: 'CSV inválido',
          description: 'O arquivo CSV não possui linhas ou cabeçalhos válidos.',
          variant: 'destructive',
        })
        return
      }
      setCsvPreview(parsedCsv)
      // Tentar auto-detecção básica de colunas
      const lower = parsedCsv.headers.map((h) => h.toLowerCase())
      const dtIdx = lower.findIndex(
        (h) => h.includes('data') || h.includes('dt') || h.includes('date'),
      )
      const descIdx = lower.findIndex(
        (h) => h.includes('desc') || h.includes('hist') || h.includes('memo'),
      )
      const valIdx = lower.findIndex(
        (h) => h.includes('val') || h.includes('montante') || h.includes('amount'),
      )
      const tipoIdx = lower.findIndex(
        (h) => h.includes('tipo') || h.includes('d/c') || h.includes('deb'),
      )

      if (dtIdx >= 0) setCsvDataCol(dtIdx)
      if (descIdx >= 0) setCsvDescCol(descIdx)
      if (valIdx >= 0) setCsvValorCol(valIdx)
      if (tipoIdx >= 0) setCsvTipoCol(tipoIdx)

      setStep('mapping')
      return
    }

    // Se for OFX, parse direto
    try {
      const linhasOfx = parseOfxText(fileContent)
      if (linhasOfx.length === 0) {
        toast({
          title: 'OFX sem lançamentos',
          description: 'Nenhum lançamento (STMTTRN) foi encontrado no arquivo OFX.',
          variant: 'destructive',
        })
        return
      }
      setParsedLinhas(linhasOfx)
      await fetchBackendPreview(selectedContaId, linhasOfx)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao processar OFX'
      toast({
        title: 'Erro ao ler arquivo',
        description: msg,
        variant: 'destructive',
      })
    }
  }

  const handleConfirmCsvMapping = async () => {
    try {
      const linhas = buildExtratoLinhasFromCsv(csvPreview.rows, {
        dataColIndex: csvDataCol,
        descricaoColIndex: csvDescCol,
        valorColIndex: csvValorCol,
        tipoColIndex: csvTipoCol >= 0 ? csvTipoCol : undefined,
      })

      if (linhas.length === 0) {
        toast({
          title: 'Nenhuma linha processada',
          description: 'Verifique se as colunas mapeadas contêm data e valor válidos.',
          variant: 'destructive',
        })
        return
      }

      setParsedLinhas(linhas)
      await fetchBackendPreview(selectedContaId, linhas)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao mapear CSV'
      toast({
        title: 'Erro no mapeamento',
        description: msg,
        variant: 'destructive',
      })
    }
  }

  const fetchBackendPreview = async (contaId: string, linhas: ParsedExtratoLinha[]) => {
    try {
      setLoadingPreview(true)
      const res = await previewExtrato(contaId, linhas)
      if (!res.success) {
        throw new Error(res.error || 'Falha ao processar pré-visualização')
      }
      setPreviewData(res)
      setEditableLinhas(res.linhas)
      setStep('preview')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao pré-visualizar'
      toast({
        title: 'Falha no cruzamento do extrato',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleSelectCandidato = (linhaId: string, candId: string) => {
    setEditableLinhas((prev) =>
      prev.map((item) => {
        if (item.id === linhaId) {
          return {
            ...item,
            candidatoEscolhidoId: candId,
            classificacao: candId ? 'casada' : 'nao_identificada',
          }
        }
        return item
      }),
    )
  }

  const handleConfirmarImportacao = async () => {
    if (!selectedContaId || editableLinhas.length === 0) return

    try {
      setConfirming(true)
      const res = await confirmarExtrato(selectedContaId, editableLinhas)
      if (!res.success) {
        throw new Error(res.error || 'Erro ao aplicar extrato')
      }

      setResultMessage({
        aplicadas: res.aplicadasCount,
        mensalidades: res.mensalidadesBaixadasCount,
        despesas: res.despesasPendentesCount,
        revisoes: res.revisoesCriadasCount,
        duplicadas: res.duplicadasPuladasCount,
        herdadas: res.herdadasCount || 0,
      })
      setStep('result')
      onSuccess()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao confirmar importação'
      toast({
        title: 'Erro ao aplicar extrato',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setConfirming(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="p-6 pb-3 border-b border-slate-100">
          <DialogTitle className="flex items-center gap-2 text-xl text-slate-800">
            <UploadCloud className="h-5 w-5 text-teal-600" />
            Importação de Extrato Bancário (OFX / CSV)
          </DialogTitle>
          <DialogDescription>
            {step === 'upload' &&
              'Selecione a conta bancária e faça o upload do extrato baixado do banco.'}
            {step === 'mapping' &&
              'Mapeie as colunas do seu arquivo CSV com os campos necessários.'}
            {step === 'preview' &&
              'Revise as linhas identificadas, casamentos com associados e deduplicações.'}
            {step === 'result' && 'Extrato importado e processado com sucesso!'}
          </DialogDescription>
        </DialogHeader>

        {/* Conteúdo dinâmico por etapa */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* ETAPA 1: UPLOAD */}
          {step === 'upload' && (
            <div className="space-y-5">
              <div className="grid gap-2">
                <Label htmlFor="extratoConta" className="font-semibold text-slate-700">
                  Conta Bancária de Destino *
                </Label>
                <Select value={selectedContaId} onValueChange={setSelectedContaId}>
                  <SelectTrigger id="extratoConta" className="h-11">
                    <SelectValue placeholder="Selecione a conta bancária" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.apelido} ({acc.tipo.toUpperCase()})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-slate-500">
                  Os créditos e débitos serão vinculados ao saldo desta conta.
                </p>
              </div>

              <div className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center hover:border-teal-500 transition-colors bg-slate-50/50">
                <FileText className="h-10 w-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-700 mb-1">
                  Arraste ou selecione o arquivo do seu Internet Banking
                </p>
                <p className="text-xs text-slate-500 mb-4">
                  Suporta arquivos <strong>.OFX</strong> (padrão bancos brasileiros) ou{' '}
                  <strong>.CSV</strong>
                </p>
                <input
                  type="file"
                  id="extratoFile"
                  accept=".ofx,.csv,.txt"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => document.getElementById('extratoFile')?.click()}
                  className="border-slate-300 text-slate-700"
                >
                  Selecionar Arquivo
                </Button>

                {file && (
                  <div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 bg-teal-50 border border-teal-200 rounded-md text-xs font-semibold text-teal-800">
                    <FileCheck2 className="h-4 w-4 text-teal-600" />
                    {file.name} ({(file.size / 1024).toFixed(1)} KB)
                  </div>
                )}
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded-md p-4 text-xs text-blue-800 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-blue-600" />
                  Deduplicação Inteligente:
                </p>
                <p>
                  Cada linha de extrato recebe uma impressão digital única (data + valor + descrição
                  + conta). Reimportar o mesmo arquivo não gera duplicidade de lançamentos nem
                  altera os saldos.
                </p>
              </div>
            </div>
          )}

          {/* ETAPA 2: MAPEAMENTO CSV */}
          {step === 'mapping' && (
            <div className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <h4 className="text-xs font-semibold text-slate-700 uppercase mb-3 flex items-center gap-1.5">
                  <TableIcon className="h-4 w-4 text-slate-500" />
                  Associação de Colunas do CSV
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">Coluna da Data *</Label>
                    <Select
                      value={String(csvDataCol)}
                      onValueChange={(v) => setCsvDataCol(Number(v))}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {csvPreview.headers.map((h, i) => (
                          <SelectItem key={i} value={String(i)}>
                            Coluna {i + 1}: {h || `(sem título)`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs">Coluna da Descrição/Histórico *</Label>
                    <Select
                      value={String(csvDescCol)}
                      onValueChange={(v) => setCsvDescCol(Number(v))}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {csvPreview.headers.map((h, i) => (
                          <SelectItem key={i} value={String(i)}>
                            Coluna {i + 1}: {h || `(sem título)`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs">Coluna do Valor *</Label>
                    <Select
                      value={String(csvValorCol)}
                      onValueChange={(v) => setCsvValorCol(Number(v))}
                    >
                      <SelectTrigger className="h-9 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {csvPreview.headers.map((h, i) => (
                          <SelectItem key={i} value={String(i)}>
                            Coluna {i + 1}: {h || `(sem título)`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Amostra das primeiras linhas */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <p className="text-xs font-semibold bg-slate-100 p-2.5 text-slate-700">
                  Prévia das primeiras 3 linhas do CSV:
                </p>
                <div className="overflow-x-auto">
                  <Table className="text-xs">
                    <TableHeader>
                      <TableRow>
                        {csvPreview.headers.map((h, i) => (
                          <TableHead key={i} className="text-slate-600 font-semibold">
                            {h || `Col ${i + 1}`}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {csvPreview.rows.slice(0, 3).map((row, ri) => (
                        <TableRow key={ri}>
                          {row.map((cell, ci) => (
                            <TableCell key={ci} className="text-slate-700">
                              {cell}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          )}

          {/* ETAPA 3: PREVIEW DO EXTRATO E CASAMENTO */}
          {step === 'preview' && previewData && (
            <div className="space-y-4">
              {/* Cards de Resumo */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-md">
                  <p className="text-slate-500">Total Linhas</p>
                  <p className="text-base font-bold text-slate-800">
                    {previewData.resumo.totalLinhas}
                  </p>
                </div>
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-md">
                  <p className="text-emerald-700">Entradas</p>
                  <p className="text-base font-bold text-emerald-800">
                    {previewData.resumo.totalEntradas}
                  </p>
                </div>
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-md">
                  <p className="text-rose-700">Saídas (Despesas)</p>
                  <p className="text-base font-bold text-rose-800">
                    {previewData.resumo.totalSaidas}
                  </p>
                </div>
                <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-md">
                  <p className="text-blue-700">Novas a Importar</p>
                  <p className="text-base font-bold text-blue-800">
                    {previewData.resumo.totalNovas}
                  </p>
                </div>
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-md">
                  <p className="text-amber-700">Duplicadas (Ignoradas)</p>
                  <p className="text-base font-bold text-amber-800">
                    {previewData.resumo.totalDuplicadas}
                  </p>
                </div>
              </div>

              {/* Tabela de Lançamentos */}
              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-[380px] overflow-y-auto">
                <Table className="text-xs">
                  <TableHeader className="bg-slate-50 sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="w-[85px]">Data</TableHead>
                      <TableHead>Histórico / Descrição</TableHead>
                      <TableHead className="text-right w-[100px]">Valor</TableHead>
                      <TableHead className="w-[120px]">Status</TableHead>
                      <TableHead>Ação / Casamento de Associado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {editableLinhas.map((linha) => {
                      return (
                        <TableRow
                          key={linha.id}
                          className={linha.isDuplicada ? 'bg-slate-50 opacity-60' : ''}
                        >
                          <TableCell className="font-medium text-slate-700">
                            {formatDate(linha.data)}
                          </TableCell>
                          <TableCell className="text-slate-800 font-medium">
                            {linha.descricao}
                          </TableCell>
                          <TableCell
                            className={`text-right font-bold ${
                              linha.tipo === 'entrada' ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {linha.tipo === 'entrada' ? '+' : '-'} {formatCurrency(linha.valor)}
                          </TableCell>
                          <TableCell>
                            {linha.isDuplicada ? (
                              <Badge
                                variant="outline"
                                className="bg-slate-100 text-slate-600 border-slate-300"
                              >
                                Já importada
                              </Badge>
                            ) : linha.classificacao === 'casada' ? (
                              <Badge className="bg-emerald-600 text-white">Casada</Badge>
                            ) : linha.classificacao === 'herdada' ? (
                              <Badge
                                variant="outline"
                                className="bg-teal-50 text-teal-700 border-teal-300"
                              >
                                Categoria herdada
                              </Badge>
                            ) : linha.classificacao === 'incerta' ? (
                              <Badge className="bg-amber-500 text-white">
                                Incerta ({linha.candidatos.length})
                              </Badge>
                            ) : linha.tipo === 'saida' ? (
                              <Badge
                                variant="outline"
                                className="bg-rose-50 text-rose-700 border-rose-300"
                              >
                                Despesa
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="bg-slate-100 text-slate-600">
                                Não identificada
                              </Badge>
                            )}
                          </TableCell>

                          <TableCell>
                            {linha.isDuplicada ? (
                              <span className="text-[11px] text-slate-400 italic">
                                Será ignorada (deduplicada)
                              </span>
                            ) : linha.tipo === 'saida' ? (
                              <span className="text-[11px] text-rose-700">
                                Vai para fila de Despesas para classificar
                              </span>
                            ) : linha.categoriaHerdada ? (
                              <span className="text-[11px] text-teal-700">
                                Categoria herdada de lançamento anterior — já entra classificada
                              </span>
                            ) : linha.candidatos.length > 0 ? (
                              <div className="space-y-1">
                                <Select
                                  value={linha.candidatoEscolhidoId || 'none'}
                                  onValueChange={(val) =>
                                    handleSelectCandidato(linha.id, val === 'none' ? '' : val)
                                  }
                                >
                                  <SelectTrigger className="h-7 text-xs bg-white">
                                    <SelectValue placeholder="Selecione o associado" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="none">
                                      -- Não casar agora (enviar p/ revisão) --
                                    </SelectItem>
                                    {linha.candidatos.map((c) => (
                                      <SelectItem key={c.id} value={c.id}>
                                        {c.nome} (CPF {c.cpf}) - {c.motivo}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                Vai para a fila de revisão (sem candidatos óbvios)
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {/* ETAPA 4: RESULTADO */}
          {step === 'result' && resultMessage && (
            <div className="py-6 text-center space-y-4">
              <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
              <h3 className="text-lg font-bold text-slate-800">
                Processamento Concluído com Sucesso!
              </h3>

              <div className="max-w-md mx-auto grid grid-cols-2 gap-3 text-left text-xs bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div className="flex justify-between border-b pb-1.5 col-span-2">
                  <span className="text-slate-600">Lançamentos aplicados na conta:</span>
                  <strong className="text-slate-800">{resultMessage.aplicadas}</strong>
                </div>
                <div className="flex justify-between border-b pb-1.5 col-span-2">
                  <span className="text-emerald-700">
                    Mensalidades baixadas automaticamente (FIFO):
                  </span>
                  <strong className="text-emerald-700">{resultMessage.mensalidades}</strong>
                </div>
                <div className="flex justify-between border-b pb-1.5 col-span-2">
                  <span className="text-rose-700">Despesas enviadas para classificação:</span>
                  <strong className="text-rose-700">{resultMessage.despesas}</strong>
                </div>
                <div className="flex justify-between border-b pb-1.5 col-span-2">
                  <span className="text-teal-700">
                    Entradas com categoria herdada (lançamentos anteriores):
                  </span>
                  <strong className="text-teal-700">{resultMessage.herdadas}</strong>
                </div>
                <div className="flex justify-between border-b pb-1.5 col-span-2">
                  <span className="text-amber-700">Linhas enviadas para fila de revisão:</span>
                  <strong className="text-amber-700">{resultMessage.revisoes}</strong>
                </div>
                <div className="flex justify-between col-span-2 text-slate-500">
                  <span>Linhas duplicadas puladas:</span>
                  <strong>{resultMessage.duplicadas}</strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé com botões de navegação */}
        <DialogFooter className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between sm:justify-between">
          {step === 'upload' && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button
                onClick={handleProcessFileToPreview}
                disabled={!fileContent || !selectedContaId}
                className="bg-[#0F3A4D] hover:bg-[#154d66] text-white gap-1.5"
              >
                Avançar para Cruzamento
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}

          {step === 'mapping' && (
            <>
              <Button variant="outline" onClick={() => setStep('upload')}>
                Voltar
              </Button>
              <Button
                onClick={handleConfirmCsvMapping}
                className="bg-[#0F3A4D] hover:bg-[#154d66] text-white gap-1.5"
              >
                Confirmar Mapeamento & Cruzar
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}

          {step === 'preview' && (
            <>
              <Button variant="outline" onClick={() => setStep('upload')}>
                Voltar
              </Button>
              <Button
                onClick={handleConfirmarImportacao}
                disabled={confirming}
                className="bg-emerald-700 hover:bg-emerald-800 text-white gap-1.5"
              >
                {confirming ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                    Aplicando Lançamentos...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Confirmar e Efetivar Extrato
                  </>
                )}
              </Button>
            </>
          )}

          {step === 'result' && (
            <div className="w-full flex justify-end">
              <Button
                onClick={() => onOpenChange(false)}
                className="bg-[#0F3A4D] hover:bg-[#154d66] text-white"
              >
                Fechar
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
export default ExtratoImportModal
