import React, { useState, useRef } from 'react'
import {
  Upload,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Database,
  Users,
  Calendar,
  Layers,
  HelpCircle,
  FileCheck,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import {
  analyzeLegacyFiles,
  executeLegacyImport,
  ParsedLegacyBatch,
  LegacyCounters,
  DiscardedLineDetail,
} from '@/services/legalLegacyImportService'

interface LegalLegacyImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImportComplete?: () => void
}

type Step = 'upload' | 'preview' | 'executing' | 'report'

export default function LegalLegacyImportModal({
  open,
  onOpenChange,
  onImportComplete,
}: LegalLegacyImportModalProps) {
  const { toast } = useToast()

  const [step, setStep] = useState<Step>('upload')
  const [acoesFile, setAcoesFile] = useState<File | null>(null)
  const [andamentosFile, setAndamentosFile] = useState<File | null>(null)
  const [consultasFile, setConsultasFile] = useState<File | null>(null)

  const [analyzing, setAnalyzing] = useState(false)
  const [parsedBatch, setParsedBatch] = useState<ParsedLegacyBatch | null>(null)

  // Progresso da execução
  const [executingProgress, setExecutingProgress] = useState<{
    phase: 'casos' | 'eventos' | 'concluido'
    current: number
    total: number
    percent: number
  }>({
    phase: 'casos',
    current: 0,
    total: 0,
    percent: 0,
  })

  // Relatório Final
  const [finalReport, setFinalReport] = useState<{
    counters: LegacyCounters
    acoesCounters: LegacyCounters
    andamentosCounters: LegacyCounters
    consultasCounters: LegacyCounters
    casosGravados: number
    eventosGravados: number
    erros: string[]
    descartadasDetalhes: DiscardedLineDetail[]
  } | null>(null)

  // Filtro de linhas puladas no relatório
  const [reportFilterOrigem, setReportFilterOrigem] = useState<
    'todos' | 'acoes' | 'andamentos' | 'consultas'
  >('todos')
  const [reportSearch, setReportSearch] = useState('')

  const acoesInputRef = useRef<HTMLInputElement>(null)
  const andamentosInputRef = useRef<HTMLInputElement>(null)
  const consultasInputRef = useRef<HTMLInputElement>(null)

  const hasAnyFile = !!acoesFile || !!andamentosFile || !!consultasFile

  // Resetar ao fechar
  const handleClose = () => {
    if (step === 'executing') {
      if (
        !confirm('A importação está em andamento. Deseja realmente interromper a visualização?')
      ) {
        return
      }
    }
    setStep('upload')
    setAcoesFile(null)
    setAndamentosFile(null)
    setConsultasFile(null)
    setParsedBatch(null)
    setFinalReport(null)
    onOpenChange(false)
  }

  // Avançar para Pré-Visualização
  const handleAnalyzeFiles = async () => {
    if (!hasAnyFile) {
      toast({
        title: 'Selecione ao menos um arquivo',
        description:
          'Selecione pelo menos um arquivo CSV (Ações, Andamentos ou Consultas) para prosseguir.',
        variant: 'destructive',
      })
      return
    }

    setAnalyzing(true)
    try {
      const batch = await analyzeLegacyFiles({
        acoesFile,
        andamentosFile,
        consultasFile,
      })
      setParsedBatch(batch)
      setStep('preview')
    } catch (err: unknown) {
      console.error('Erro na análise dos arquivos CSV:', err)
      toast({
        title: 'Erro ao analisar arquivos',
        description:
          err instanceof Error
            ? err.message
            : 'Ocorreu um erro ao ler o conteúdo dos arquivos CSV.',
        variant: 'destructive',
      })
    } finally {
      setAnalyzing(false)
    }
  }

  // Confirmar Gravação
  const handleConfirmImport = async () => {
    if (!parsedBatch) return

    setStep('executing')
    setExecutingProgress({ phase: 'casos', current: 0, total: 1, percent: 0 })

    try {
      const res = await executeLegacyImport(parsedBatch, (p) => {
        setExecutingProgress(p)
      })

      setFinalReport({
        counters: parsedBatch.preview.total,
        acoesCounters: parsedBatch.preview.acoes,
        andamentosCounters: parsedBatch.preview.andamentos,
        consultasCounters: parsedBatch.preview.consultas,
        casosGravados: res.casosCriadosCount,
        eventosGravados: res.eventosCriadosCount,
        erros: res.erros,
        descartadasDetalhes: parsedBatch.preview.total.descartadasDetalhes || [],
      })

      setStep('report')
      if (onImportComplete) {
        onImportComplete()
      }
    } catch (err: unknown) {
      console.error('Erro ao executar importação de carga legada:', err)
      toast({
        title: 'Falha na gravação',
        description: err instanceof Error ? err.message : 'Erro ao gravar os registros no banco.',
        variant: 'destructive',
      })
      setStep('preview')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden sm:rounded-xl">
        {/* Top Header */}
        <DialogHeader className="p-5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-teal-100/80 text-teal-800 border border-teal-200">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-[#0F3A4D] flex items-center gap-2">
                <span>Importação de Carga Legada Jurídica</span>
                <Badge variant="outline" className="text-[10px] font-semibold uppercase bg-white">
                  {step === 'upload' && 'Passo 1: Upload'}
                  {step === 'preview' && 'Passo 2: Pré-Visualização'}
                  {step === 'executing' && 'Processando...'}
                  {step === 'report' && 'Passo 3: Relatório Final'}
                </Badge>
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                Importe em sessão única os arquivos CSV do sistema antigo (Ações/Processos,
                Andamentos e Consultas).
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto flex-1 text-xs">
          {/* ========================================================= */}
          {/* ETAPA 1: UPLOAD DOS 3 ARQUIVOS */}
          {/* ========================================================= */}
          {step === 'upload' && (
            <div className="space-y-5">
              <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-3 text-slate-700 leading-relaxed flex items-start gap-2.5">
                <HelpCircle className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-blue-900">
                    Instruções para Carga Legada do Departamento Jurídico
                  </p>
                  <p>
                    Selecione até 3 arquivos CSV exportados do sistema antigo. Qualquer um dos
                    campos pode ficar vazio, mas pelo menos um deve ser enviado. O app fará a
                    leitura e validação totalmente no navegador com prévia de contadores antes de
                    qualquer gravação.
                  </p>
                </div>
              </div>

              {/* 3 Caixas de Upload */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. AÇÕES */}
                <div className="border border-slate-200 rounded-lg p-4 bg-white flex flex-col justify-between hover:border-teal-400 transition-colors shadow-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <FileText className="h-4 w-4 text-teal-700" />
                        1. Ações / Processos
                      </span>
                      <Badge variant="outline" className="text-[9px] uppercase font-mono">
                        CSV
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">
                      Processos judiciais com vara, comarca, histórico inicial, polo adverso e
                      status.
                    </p>
                  </div>

                  <div>
                    {acoesFile ? (
                      <div className="bg-teal-50 border border-teal-200 rounded-md p-2 flex items-center justify-between text-xs">
                        <div className="truncate mr-2">
                          <p className="font-semibold text-teal-900 truncate">{acoesFile.name}</p>
                          <p className="text-[10px] text-teal-700">
                            {(acoesFile.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setAcoesFile(null)}
                          className="h-6 w-6 p-0 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => acoesInputRef.current?.click()}
                        className="w-full text-xs border-dashed border-slate-300 hover:bg-teal-50/50 hover:border-teal-400 gap-1.5 text-slate-600"
                      >
                        <Upload className="h-3.5 w-3.5 text-slate-500" />
                        Selecionar Ações CSV
                      </Button>
                    )}
                    <input
                      ref={acoesInputRef}
                      type="file"
                      accept=".csv,text/csv,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) setAcoesFile(f)
                      }}
                    />
                  </div>
                </div>

                {/* 2. ANDAMENTOS */}
                <div className="border border-slate-200 rounded-lg p-4 bg-white flex flex-col justify-between hover:border-teal-400 transition-colors shadow-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <Layers className="h-4 w-4 text-purple-700" />
                        2. Andamentos
                      </span>
                      <Badge variant="outline" className="text-[9px] uppercase font-mono">
                        CSV
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">
                      Movimentações vinculadas aos processos pelo número ou CPF (cria caso se não
                      existir).
                    </p>
                  </div>

                  <div>
                    {andamentosFile ? (
                      <div className="bg-purple-50 border border-purple-200 rounded-md p-2 flex items-center justify-between text-xs">
                        <div className="truncate mr-2">
                          <p className="font-semibold text-purple-900 truncate">
                            {andamentosFile.name}
                          </p>
                          <p className="text-[10px] text-purple-700">
                            {(andamentosFile.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setAndamentosFile(null)}
                          className="h-6 w-6 p-0 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => andamentosInputRef.current?.click()}
                        className="w-full text-xs border-dashed border-slate-300 hover:bg-purple-50/50 hover:border-purple-400 gap-1.5 text-slate-600"
                      >
                        <Upload className="h-3.5 w-3.5 text-slate-500" />
                        Selecionar Andamentos CSV
                      </Button>
                    )}
                    <input
                      ref={andamentosInputRef}
                      type="file"
                      accept=".csv,text/csv,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) setAndamentosFile(f)
                      }}
                    />
                  </div>
                </div>

                {/* 3. CONSULTAS */}
                <div className="border border-slate-200 rounded-lg p-4 bg-white flex flex-col justify-between hover:border-teal-400 transition-colors shadow-xs">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-blue-700" />
                        3. Consultas
                      </span>
                      <Badge variant="outline" className="text-[9px] uppercase font-mono">
                        CSV
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">
                      Atendimentos e pareceres jurídicos avulsos, convertidos em casos tipo
                      'consulta'.
                    </p>
                  </div>

                  <div>
                    {consultasFile ? (
                      <div className="bg-blue-50 border border-blue-200 rounded-md p-2 flex items-center justify-between text-xs">
                        <div className="truncate mr-2">
                          <p className="font-semibold text-blue-900 truncate">
                            {consultasFile.name}
                          </p>
                          <p className="text-[10px] text-blue-700">
                            {(consultasFile.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setConsultasFile(null)}
                          className="h-6 w-6 p-0 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => consultasInputRef.current?.click()}
                        className="w-full text-xs border-dashed border-slate-300 hover:bg-blue-50/50 hover:border-blue-400 gap-1.5 text-slate-600"
                      >
                        <Upload className="h-3.5 w-3.5 text-slate-500" />
                        Selecionar Consultas CSV
                      </Button>
                    )}
                    <input
                      ref={consultasInputRef}
                      type="file"
                      accept=".csv,text/csv,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) setConsultasFile(f)
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Regras e Informações */}
              <div className="rounded-lg border border-slate-200 p-4 bg-slate-50/50 space-y-2 text-[11px] text-slate-600 leading-relaxed">
                <span className="font-bold text-slate-800 uppercase block text-[10px]">
                  Regras de Leitura e Compatibilidade:
                </span>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong>Idempotência:</strong> A importação deduplica casos e andamentos. Se
                    você importar os mesmos arquivos mais de uma vez, os registros já existentes não
                    serão duplicados.
                  </li>
                  <li>
                    <strong>Vínculo com Associados:</strong> O sistema casa o CPF (11 posições) com
                    a base de associados ativos. CPFs de pessoa jurídica (CNPJ 14 dígitos) seguem
                    sem vínculo relacional.
                  </li>
                  <li>
                    <strong>Datas antigas (anteriores a 1990):</strong> Importadas com a data em
                    branco e com a data original preservada no corpo do evento.
                  </li>
                  <li>
                    <strong>Textos longos & multilinha:</strong> Históricos e pareceres com quebras
                    de linha e aspas são preservados integralmente.
                  </li>
                </ul>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA 2: PRÉ-VISUALIZAÇÃO COM CONTADORES */}
          {/* ========================================================= */}
          {step === 'preview' && parsedBatch && (
            <div className="space-y-5">
              {parsedBatch.preview.warnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-900 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <span>Avisos de Validação</span>
                  </div>
                  {parsedBatch.preview.warnings.map((w, idx) => (
                    <p key={idx} className="text-[11px] pl-5">
                      &bull; {w}
                    </p>
                  ))}
                </div>
              )}

              {/* Card de Totais Gerais Consolidados */}
              <div className="bg-teal-900 text-white rounded-xl p-4 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-teal-800">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-teal-300 font-semibold block">
                      Resumo Consolidado da Carga Legada
                    </span>
                    <h3 className="text-lg font-bold">
                      {parsedBatch.preview.total.linhasLidas} linhas lidas nos arquivos
                    </h3>
                  </div>
                  <Badge className="bg-teal-700 text-teal-100 border-none font-semibold px-2.5 py-1">
                    Pronto para Gravar
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 text-center">
                  <div className="bg-teal-800/60 p-2.5 rounded-lg">
                    <span className="text-[10px] uppercase text-teal-200 block font-semibold">
                      Casos a Criar
                    </span>
                    <span className="text-lg font-bold text-white">
                      {parsedBatch.preview.total.casosCriar}
                    </span>
                  </div>
                  <div className="bg-teal-800/60 p-2.5 rounded-lg">
                    <span className="text-[10px] uppercase text-teal-200 block font-semibold">
                      Eventos a Criar
                    </span>
                    <span className="text-lg font-bold text-white">
                      {parsedBatch.preview.total.eventosCriar}
                    </span>
                  </div>
                  <div className="bg-teal-800/60 p-2.5 rounded-lg">
                    <span className="text-[10px] uppercase text-teal-200 block font-semibold">
                      CPFs Casados
                    </span>
                    <span className="text-lg font-bold text-emerald-300">
                      {parsedBatch.preview.total.cpfsCasadosMembers}
                    </span>
                  </div>
                  <div className="bg-teal-800/60 p-2.5 rounded-lg">
                    <span className="text-[10px] uppercase text-teal-200 block font-semibold">
                      Duplicados Pulados
                    </span>
                    <span className="text-lg font-bold text-amber-300">
                      {parsedBatch.preview.total.linhasDuplicadasPuladas}
                    </span>
                  </div>
                  <div className="bg-teal-800/60 p-2.5 rounded-lg">
                    <span className="text-[10px] uppercase text-teal-200 block font-semibold">
                      Linhas c/ Problema
                    </span>
                    <span className="text-lg font-bold text-slate-300">
                      {parsedBatch.preview.total.linhasComProblema}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tabela Comparativa dos 3 Arquivos */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Arquivo / Origem</th>
                      <th className="py-2.5 px-3 text-center">Linhas Lidas</th>
                      <th className="py-2.5 px-3 text-center text-teal-900">Casos a Criar</th>
                      <th className="py-2.5 px-3 text-center text-purple-900">Eventos a Criar</th>
                      <th className="py-2.5 px-3 text-center text-emerald-700">CPFs Casados</th>
                      <th className="py-2.5 px-3 text-center text-amber-700">Duplicados</th>
                      <th className="py-2.5 px-3 text-center text-slate-500">Problemas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {/* Linha Ações */}
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-teal-700" />
                        <span>Ações / Processos</span>
                        {acoesFile && (
                          <span className="text-[10px] font-normal text-slate-400">
                            ({acoesFile.name})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {parsedBatch.preview.acoes.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {parsedBatch.preview.acoes.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {parsedBatch.preview.acoes.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {parsedBatch.preview.acoes.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {parsedBatch.preview.acoes.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {parsedBatch.preview.acoes.linhasComProblema}
                      </td>
                    </tr>

                    {/* Linha Andamentos */}
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-purple-700" />
                        <span>Andamentos</span>
                        {andamentosFile && (
                          <span className="text-[10px] font-normal text-slate-400">
                            ({andamentosFile.name})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {parsedBatch.preview.andamentos.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {parsedBatch.preview.andamentos.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-purple-700">
                        {parsedBatch.preview.andamentos.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {parsedBatch.preview.andamentos.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {parsedBatch.preview.andamentos.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {parsedBatch.preview.andamentos.linhasComProblema}
                      </td>
                    </tr>

                    {/* Linha Consultas */}
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-blue-700" />
                        <span>Consultas</span>
                        {consultasFile && (
                          <span className="text-[10px] font-normal text-slate-400">
                            ({consultasFile.name})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {parsedBatch.preview.consultas.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {parsedBatch.preview.consultas.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {parsedBatch.preview.consultas.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {parsedBatch.preview.consultas.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {parsedBatch.preview.consultas.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {parsedBatch.preview.consultas.linhasComProblema}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-600 text-[11px] leading-relaxed">
                <p>
                  Ao clicar em <strong>Confirmar e Gravar Carga</strong>, os registros serão criados
                  diretamente no backend utilizando as rotinas e tabelas oficiais do módulo Jurídico
                  (<strong>legal_cases</strong> e <strong>legal_case_events</strong>).
                </p>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA EM EXECUÇÃO */}
          {/* ========================================================= */}
          {step === 'executing' && (
            <div className="py-12 px-6 text-center space-y-4">
              <Loader2 className="h-10 w-10 animate-spin text-teal-600 mx-auto" />
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  Gravando Carga Legada no Banco de Dados
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {executingProgress.phase === 'casos'
                    ? `Gravando casos jurídicos (${executingProgress.current} de ${executingProgress.total})...`
                    : executingProgress.phase === 'eventos'
                      ? `Gravando andamentos e eventos vinculados (${executingProgress.current} de ${executingProgress.total})...`
                      : 'Finalizando importação...'}
                </p>
              </div>

              <div className="max-w-md mx-auto space-y-1">
                <Progress value={executingProgress.percent} className="h-2" />
                <span className="text-[11px] font-mono text-slate-500 block">
                  {executingProgress.percent}% concluído
                </span>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* ETAPA 3: RELATÓRIO FINAL */}
          {/* ========================================================= */}
          {step === 'report' && finalReport && (
            <div className="space-y-5">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-emerald-950 flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-bold text-emerald-900">
                    Importação Concluída com Sucesso!
                  </h3>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Foram gravados com êxito <strong>{finalReport.casosGravados} casos</strong> e{' '}
                    <strong>{finalReport.eventosGravados} eventos/andamentos</strong> no
                    Departamento Jurídico.
                  </p>
                </div>
              </div>

              {/* Tabela Final com os Mesmos Contadores */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Arquivo / Origem</th>
                      <th className="py-2.5 px-3 text-center">Linhas Lidas</th>
                      <th className="py-2.5 px-3 text-center text-teal-900">Casos Criados</th>
                      <th className="py-2.5 px-3 text-center text-purple-900">Eventos Criados</th>
                      <th className="py-2.5 px-3 text-center text-emerald-700">CPFs Casados</th>
                      <th className="py-2.5 px-3 text-center text-amber-700">Duplicados</th>
                      <th className="py-2.5 px-3 text-center text-slate-500">Problemas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        Ações / Processos
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.acoesCounters.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {finalReport.acoesCounters.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.acoesCounters.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {finalReport.acoesCounters.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {finalReport.acoesCounters.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {finalReport.acoesCounters.linhasComProblema}
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">Andamentos</td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.andamentosCounters.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {finalReport.andamentosCounters.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-purple-700 font-mono">
                        {finalReport.andamentosCounters.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {finalReport.andamentosCounters.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {finalReport.andamentosCounters.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {finalReport.andamentosCounters.linhasComProblema}
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">Consultas</td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.consultasCounters.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-700 font-mono">
                        {finalReport.consultasCounters.casosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.consultasCounters.eventosCriar}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {finalReport.consultasCounters.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {finalReport.consultasCounters.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {finalReport.consultasCounters.linhasComProblema}
                      </td>
                    </tr>
                    {/* Linha Total */}
                    <tr className="bg-slate-50 font-bold border-t-2 border-slate-200">
                      <td className="py-2.5 px-3 text-slate-900 uppercase text-[10px]">
                        Total Consolidado
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        {finalReport.counters.linhasLidas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-teal-800 font-mono">
                        {finalReport.casosGravados}
                      </td>
                      <td className="py-2.5 px-3 text-center font-bold text-purple-800 font-mono">
                        {finalReport.eventosGravados}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-emerald-700">
                        {finalReport.counters.cpfsCasadosMembers}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-amber-700">
                        {finalReport.counters.linhasDuplicadasPuladas}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-400">
                        {finalReport.counters.linhasComProblema}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Relatório Individual de Linhas Puladas / Descartadas */}
              {finalReport.descartadasDetalhes && finalReport.descartadasDetalhes.length > 0 && (
                <div className="border border-amber-200 rounded-xl overflow-hidden bg-amber-50/30">
                  <div className="bg-amber-100/70 px-4 py-3 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-700" />
                      <span className="font-bold text-slate-800 text-xs">
                        Relatório Individual de Linhas Puladas / Descartadas (
                        {finalReport.descartadasDetalhes.length})
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={reportFilterOrigem}
                        onChange={(e) => setReportFilterOrigem(e.target.value as any)}
                        className="bg-white border border-amber-300 text-slate-700 rounded px-2 py-1 text-[11px] font-medium"
                      >
                        <option value="todos">Todos os arquivos</option>
                        <option value="acoes">Ações / Processos</option>
                        <option value="andamentos">Andamentos</option>
                        <option value="consultas">Consultas</option>
                      </select>

                      <input
                        type="text"
                        placeholder="Buscar por motivo, linha, CPF..."
                        value={reportSearch}
                        onChange={(e) => setReportSearch(e.target.value)}
                        className="bg-white border border-amber-300 text-slate-700 rounded px-2 py-1 text-[11px] placeholder:text-slate-400 w-44"
                      />
                    </div>
                  </div>

                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-[11px] text-left">
                      <thead className="bg-amber-100/50 text-slate-700 font-semibold uppercase text-[10px] sticky top-0 border-b border-amber-200">
                        <tr>
                          <th className="py-2 px-3 w-16 text-center">Linha</th>
                          <th className="py-2 px-3 w-28">Arquivo</th>
                          <th className="py-2 px-3 w-32">Identificador</th>
                          <th className="py-2 px-3">Motivo do Descarte / Pulada</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100 bg-white">
                        {finalReport.descartadasDetalhes
                          .filter((item) => {
                            if (
                              reportFilterOrigem !== 'todos' &&
                              item.origem !== reportFilterOrigem
                            )
                              return false
                            if (reportSearch.trim()) {
                              const q = reportSearch.toLowerCase()
                              const matchMotivo = item.motivo.toLowerCase().includes(q)
                              const matchLinha = String(item.linhaNumero).includes(q)
                              const matchCpf = (item.cpf || '').toLowerCase().includes(q)
                              const matchNome = (item.nome || '').toLowerCase().includes(q)
                              const matchProc = (item.processo || '').toLowerCase().includes(q)
                              const matchAssunto = (item.assunto || '').toLowerCase().includes(q)
                              return (
                                matchMotivo ||
                                matchLinha ||
                                matchCpf ||
                                matchNome ||
                                matchProc ||
                                matchAssunto
                              )
                            }
                            return true
                          })
                          .map((item, idx) => (
                            <tr key={idx} className="hover:bg-amber-50/50">
                              <td className="py-2 px-3 text-center font-mono font-bold text-slate-700">
                                #{item.linhaNumero}
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-800">
                                {item.origem === 'acoes' && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] bg-teal-50 text-teal-800 border-teal-300 font-normal"
                                  >
                                    Ações
                                  </Badge>
                                )}
                                {item.origem === 'andamentos' && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] bg-purple-50 text-purple-800 border-purple-300 font-normal"
                                  >
                                    Andamentos
                                  </Badge>
                                )}
                                {item.origem === 'consultas' && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] bg-blue-50 text-blue-800 border-blue-300 font-normal"
                                  >
                                    Consultas
                                  </Badge>
                                )}
                              </td>
                              <td
                                className="py-2 px-3 font-mono text-[10px] text-slate-600 truncate max-w-[140px]"
                                title={item.processo || item.cpf || item.assunto}
                              >
                                {item.processo || item.cpf || item.assunto || '—'}
                              </td>
                              <td className="py-2 px-3 text-slate-700 leading-snug">
                                {item.motivo}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {finalReport.erros.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-900 text-xs space-y-1">
                  <span className="font-bold block">
                    Ocorrências observadas ({finalReport.erros.length}):
                  </span>
                  <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] font-mono">
                    {finalReport.erros.map((e, idx) => (
                      <p key={idx}>&bull; {e}</p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Lista de descartadas também na etapa preview para o operador conferir antes de gravar */}
          {step === 'preview' &&
            parsedBatch &&
            parsedBatch.preview.total.descartadasDetalhes &&
            parsedBatch.preview.total.descartadasDetalhes.length > 0 && (
              <div className="border border-amber-200 rounded-xl overflow-hidden bg-amber-50/20 mt-4">
                <div className="bg-amber-100/60 px-4 py-2.5 border-b border-amber-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    <span className="font-bold text-slate-800 text-xs">
                      Prévia das Linhas que Serão Puladas / Descartadas (
                      {parsedBatch.preview.total.descartadasDetalhes.length})
                    </span>
                  </div>
                  <span className="text-[10px] text-amber-800">
                    Registros duplicados ou inválidos que não serão gravados
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-amber-100/40 text-slate-700 font-semibold uppercase text-[10px] sticky top-0 border-b border-amber-200">
                      <tr>
                        <th className="py-1.5 px-3 w-16 text-center">Linha</th>
                        <th className="py-1.5 px-3 w-28">Origem</th>
                        <th className="py-1.5 px-3 w-32">Identificador</th>
                        <th className="py-1.5 px-3">Motivo do Descarte</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-amber-100 bg-white">
                      {parsedBatch.preview.total.descartadasDetalhes
                        .slice(0, 100)
                        .map((item, idx) => (
                          <tr key={idx} className="hover:bg-amber-50/50">
                            <td className="py-1.5 px-3 text-center font-mono font-bold text-slate-700">
                              #{item.linhaNumero}
                            </td>
                            <td className="py-1.5 px-3 font-semibold text-slate-800">
                              <span className="capitalize">{item.origem}</span>
                            </td>
                            <td className="py-1.5 px-3 font-mono text-[10px] text-slate-600 truncate max-w-[140px]">
                              {item.processo || item.cpf || item.assunto || '—'}
                            </td>
                            <td className="py-1.5 px-3 text-slate-700">{item.motivo}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
        </div>

        {/* Footer Navigation */}
        <DialogFooter className="p-4 border-t border-slate-200 bg-slate-50/70 flex flex-row items-center justify-between sm:justify-between">
          <div>
            {step === 'preview' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep('upload')}
                className="text-xs gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Voltar aos arquivos
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 'upload' && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClose}
                  className="text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!hasAnyFile || analyzing}
                  onClick={handleAnalyzeFiles}
                  className="bg-[#0F3A4D] text-white hover:bg-[#0c2f3e] text-xs gap-1.5 font-semibold"
                >
                  {analyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="h-3.5 w-3.5" />
                  )}
                  Analisar e Pré-Visualizar
                </Button>
              </>
            )}

            {step === 'preview' && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClose}
                  className="text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleConfirmImport}
                  className="bg-[#2E9E6B] text-white hover:bg-[#258257] text-xs gap-1.5 font-semibold shadow-sm"
                >
                  <FileCheck className="h-3.5 w-3.5" />
                  Confirmar e Gravar Carga
                </Button>
              </>
            )}

            {step === 'report' && (
              <Button
                type="button"
                size="sm"
                onClick={handleClose}
                className="bg-[#0F3A4D] text-white hover:bg-[#0c2f3e] text-xs gap-1.5 font-semibold"
              >
                Concluir e Ver Casos
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
