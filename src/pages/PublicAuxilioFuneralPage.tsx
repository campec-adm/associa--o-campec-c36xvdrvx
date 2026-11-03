import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  FileText,
  ShieldCheck,
  Clock,
  Phone,
  Mail,
  Users,
  AlertTriangle,
  AlertCircle,
  Download,
  Info,
  CheckCircle2,
  FileDown,
  Building,
  HelpCircle,
  ExternalLink,
  Loader2,
  ChevronRight,
  ArrowLeft,
  Check,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import {
  ICATU_FORMULARIOS_ORIGINAIS,
  downloadIcatuFormIndividual,
  downloadAllIcatuForms,
} from '@/lib/icatuOriginalFormsService'
import { ICATU_CORRETORA_INFO } from '@/components/IcatuFuneralTitularModal'

/**
 * Página PÚBLICA exclusiva de orientação sobre o Auxílio Funeral do Titular (Icatu Seguros).
 * Acessível sem login por familiares, herdeiros e interessados.
 * NENHUM dado de associado é exibido nesta página.
 */
export default function PublicAuxilioFuneralPage() {
  const { toast } = useToast()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [isDownloadingAll, setIsDownloadingAll] = useState(false)

  const handleDownloadForm = async (formId: 'sinistro' | 'herdeiros' | 'pagamento') => {
    setDownloadingId(formId)
    try {
      const fileName = await downloadIcatuFormIndividual(formId)
      toast({
        title: 'Download Concluído',
        description: `O formulário original "${fileName}" foi salvo com sucesso.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao baixar formulário',
        description: 'Não foi possível baixar o formulário. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDownloadAllForms = async () => {
    setIsDownloadingAll(true)
    try {
      const files = await downloadAllIcatuForms()
      toast({
        title: 'Download de Todos os Formulários',
        description: `Arquivos salvos: ${files.join(', ')}.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao baixar formulários',
        description: 'Tente baixar os formulários individualmente nos botões abaixo.',
        variant: 'destructive',
      })
    } finally {
      setIsDownloadingAll(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between text-slate-800">
      {/* Topo Institucional Limpo — Padrão do Portal do Associado */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/portal-associado" className="flex items-center gap-3 group">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-800 text-white font-bold shadow-sm group-hover:bg-teal-900 transition-colors">
              S
            </span>
            <div>
              <span className="font-extrabold text-teal-900 tracking-tight text-base sm:text-lg block leading-none">
                CAMPEC
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                Associação Beneficente &bull; Informações Públicas
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2">
            <Link to="/portal-associado">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-9 border-slate-300 text-slate-700 hover:bg-slate-50 gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ir para o</span> Portal do Associado
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-4xl mx-auto px-4 py-8 flex-1 w-full space-y-6">
        {/* Banner de Cabeçalho */}
        <div className="rounded-2xl bg-gradient-to-r from-[#0F3A4D] to-[#134e4a] text-white p-6 sm:p-8 shadow-md">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-teal-500/20 border border-teal-400/30 px-3 py-1 text-[11px] font-bold text-teal-200 uppercase tracking-wider">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-300" />
                <span>Seguradora Icatu Seguros &bull; Guia de Orientações</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                Auxílio Funeral do Titular
              </h1>
              <p className="text-xs sm:text-sm text-teal-100 max-w-2xl leading-relaxed">
                Orientações oficiais aos familiares, beneficiários e herdeiros de associados
                falecidos para a habilitação da cobertura securitária junto à Icatu Seguros e à
                corretora credenciada.
              </p>
            </div>

            <div className="shrink-0 bg-white/10 backdrop-blur-sm border border-white/20 p-4 rounded-xl text-center">
              <span className="text-[10px] uppercase font-bold text-teal-200 block tracking-wider">
                Prazo de Pagamento
              </span>
              <span className="text-lg font-black text-white block mt-0.5">Até 60 dias úteis</span>
              <span className="text-[10px] text-teal-100 block">após dar entrada completa</span>
            </div>
          </div>
        </div>

        {/* ALERTA DE PRIVACIDADE: PÁGINA PÚBLICA SEM DADOS PESSOAIS */}
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 flex items-start gap-3 text-xs text-teal-950">
          <Info className="h-5 w-5 text-teal-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <strong className="block font-bold">Página de Acesso Público</strong>
            <p className="text-slate-700 leading-relaxed">
              Esta é uma página institucional e pública de consulta. Por motivos de segurança e
              privacidade, <strong>nenhum dado de associado ou familiar é exposto aqui</strong>.
              Para consultar quem consta formalmente indicado como beneficiário na ficha associativa
              do titular, consulte nossa seção de contato ao final desta página.
            </p>
          </div>
        </div>

        {/* 1. SEÇÃO: O QUE É O BENEFÍCIO */}
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  1. O que é o Benefício
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Natureza da cobertura securitária contratada
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 text-xs sm:text-sm text-slate-700 space-y-3 leading-relaxed">
            <p>
              O <strong>Auxílio Funeral do Titular</strong> é uma garantia securitária contratada
              pela <strong>SACCAMPEC</strong> em favor de seus associados titulares perante a
              seguradora <strong>Icatu Seguros</strong>.
            </p>
            <p>
              O benefício tem como finalidade indenizar os beneficiários cadastrados ou os herdeiros
              legais para fazer frente às despesas decorrentes do falecimento do titular associado.
              O processo de liquidação do sinistro é conduzido diretamente pela seguradora Icatu
              Seguros, por meio de sua corretora credenciada.
            </p>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong>Prazo Prescricional:</strong> O direito ao benefício prescreve após{' '}
                <strong>03 (três) anos</strong> a contar da data oficial do falecimento do associado
                titular.
              </span>
            </div>
          </CardContent>
        </Card>

        {/* 2. SEÇÃO: QUEM PODE SER BENEFICIÁRIO (ART. 792 DO CÓDIGO CIVIL) */}
        <Card className="border-teal-200 bg-white shadow-sm overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-teal-800 to-teal-600" />
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  2. Quem Pode ser Beneficiário
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Regras do benefício e ordem de precedência legal
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs sm:text-sm text-slate-700">
            <p className="leading-relaxed">
              A identificação de quem receberá o pagamento da indenização obedece estritamente às
              seguintes regras:
            </p>

            <div className="space-y-3">
              {/* Regra 1 */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-teal-950 text-xs uppercase tracking-wide">
                  <CheckCircle2 className="h-4 w-4 text-teal-700" />
                  <span>Quando há beneficiário indicado pelo titular</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed pl-6">
                  Tem direito ao benefício a pessoa que constar em cadastro como{' '}
                  <strong className="text-slate-900">Beneficiário</strong> expressamente indicado
                  pelo associado titular junto à associação.
                </p>
              </div>

              {/* Regra 2: Artigo 792 do Código Civil */}
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50/60 p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-amber-950 text-xs uppercase tracking-wide">
                  <AlertCircle className="h-4 w-4 text-amber-700" />
                  <span>Na ausência de indicação de beneficiário (Artigo 792 do Código Civil)</span>
                </div>
                <p className="text-xs text-slate-800 leading-relaxed font-medium pl-6">
                  Na ausência de beneficiário o Auxílio Funeral será dividido em:{' '}
                  <strong className="text-slate-950">
                    50% (cinquenta por cento) para a esposa
                  </strong>{' '}
                  (ou cônjuge / companheiro com união estável comprovada) e{' '}
                  <strong className="text-slate-950">
                    50% (cinquenta por cento) para os filhos
                  </strong>
                  , dividido em partes iguais{' '}
                  <span className="font-extrabold text-amber-900">
                    (Artigo 792 do Código Civil)
                  </span>
                  .
                </p>
                <div className="pl-6 text-[11px] text-slate-600 leading-relaxed pt-1 border-t border-amber-200">
                  * Na hipótese de o falecido não deixar cônjuge nem filhos, os herdeiros seguintes
                  (ascendentes: pais; e na falta destes, os colaterais até o quarto grau) serão os
                  destinatários da indenização conforme a lei civil brasileira.
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-100 p-3 text-xs text-slate-600">
              <strong>Como confirmar quem consta como beneficiário?</strong> Familiares e
              solicitantes podem contatar a secretaria da SACCAMPEC para verificar se o titular
              formalizou indicação expressa em sua ficha.
            </div>
          </CardContent>
        </Card>

        {/* 3. SEÇÃO: COMO ACIONAR E CONTATO DA CORRETORA */}
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  3. Como Acionar a Seguradora
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Prazos, procedimentos e contato direto com a corretora credenciada
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs sm:text-sm text-slate-700">
            {/* Destaque Prazo 60 dias úteis */}
            <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-center">
              <div className="flex items-center justify-center gap-2 text-red-900 font-extrabold text-sm sm:text-base">
                <Clock className="h-5 w-5 text-red-700 shrink-0" />
                <span className="uppercase tracking-wide">
                  Após dar entrada o prazo de pagamento até 60 dias úteis
                </span>
              </div>
              <p className="text-xs text-red-800 mt-1">
                O processo somente será analisado pela seguradora quando toda a documentação exigida
                for integralmente entregue, sem pendências.
              </p>
            </div>

            {/* Informações da Corretora Katya / Checkpoint */}
            <div className="rounded-xl border-2 border-teal-300 bg-teal-50/50 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-teal-950 font-bold text-xs uppercase tracking-wide">
                <Mail className="h-4 w-4 text-teal-800" />
                <span>Envio da Documentação Diretamente à Corretora Credenciada</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Conforme norma da seguradora Icatu, toda a documentação preenchida e comprobatória
                deve ser entregue digitalizada por e-mail ou via carta registrada{' '}
                <strong className="text-slate-900">
                  diretamente para a corretora credenciada Checkpoint Seguros
                </strong>
                :
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 bg-white rounded-lg border border-teal-200">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    Corretora Credenciada
                  </span>
                  <strong className="text-slate-900 text-sm block mt-0.5">
                    {ICATU_CORRETORA_INFO.corretoraNome}
                  </strong>
                  <span className="text-xs text-slate-600 block">
                    Responsável: {ICATU_CORRETORA_INFO.responsavelNome}
                  </span>
                </div>

                <div className="p-3.5 bg-white rounded-lg border border-teal-200">
                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                    E-mail Oficial de Envio
                  </span>
                  <a
                    href={`mailto:${ICATU_CORRETORA_INFO.email}?subject=Documentos%20Auxílio%20Funeral%20Icatu`}
                    className="text-teal-900 font-mono font-bold text-xs sm:text-sm hover:underline flex items-center gap-1.5 mt-1"
                  >
                    <Mail className="h-4 w-4 text-teal-700 shrink-0" />
                    <span className="truncate">{ICATU_CORRETORA_INFO.email}</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Contato 0800 Icatu */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <Phone className="h-4 w-4 text-teal-700" />
                <span>Informações sobre sinistro diretamente com a seguradora:</span>
              </div>
              <a
                href="tel:08002853000"
                className="font-mono font-bold text-teal-900 hover:underline inline-flex items-center gap-1"
              >
                0800-285-3000 (Icatu Seguros)
              </a>
            </div>

            {/* Ciência SPPREV e Caixa Beneficente */}
            <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                <span>Atenção aos Prazos SPPREV e CAIXA BENEFICENTE</span>
              </div>
              <p className="leading-relaxed text-[11.5px] text-slate-700">
                Este processo é exclusivo para o <strong>Auxílio Funeral Icatu Seguros</strong>. As
                demais providências junto a órgãos públicos e previdenciários (como{' '}
                <strong>SPPREV</strong> e <strong>CAIXA BENEFICENTE</strong>) deverão ser tomadas
                diretamente nos respectivos órgãos no prazo legal de{' '}
                <strong>60 (sessenta) dias</strong> a contar do óbito, sob pena de perda de direitos
                a valores atrasados conforme a <strong>Lei nº 1013, de 06Jul2007</strong>.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 4. SEÇÃO: FORMULÁRIOS ICATU */}
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                  <FileDown className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-slate-900">
                    4. Formulários Oficiais Icatu
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Os 3 formulários originais obrigatórios para download
                  </CardDescription>
                </div>
              </div>

              <Button
                type="button"
                onClick={handleDownloadAllForms}
                disabled={isDownloadingAll || downloadingId !== null}
                className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 px-4 gap-2 font-semibold shadow-xs"
              >
                {isDownloadingAll ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>Baixar Todos os 3 Formulários</span>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            {/* Nota sobre formulários pré-preenchidos no balcão */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 space-y-1 text-xs">
              <strong className="text-teal-950 font-bold block">
                Emissão no Balcão da Associação
              </strong>
              <p className="text-slate-700 leading-relaxed">
                Os familiares que comparecerem presencialmente à sede da SACCAMPEC podem solicitar a{' '}
                <strong>emissão dos formulários pré-preenchidos pelo sistema da associação</strong>,
                contendo os dados cadastrais do titular já lançados nos campos oficiais. Caso
                prefira o preenchimento manual ou digital à distância, faça o download dos modelos
                oficiais em branco abaixo:
              </p>
            </div>

            {/* Grid dos 3 formulários */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {ICATU_FORMULARIOS_ORIGINAIS.map((form) => (
                <div
                  key={form.id}
                  className="rounded-xl border border-slate-200 hover:border-teal-400 bg-slate-50/80 p-4 flex flex-col justify-between gap-3 transition-colors shadow-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Badge className="bg-teal-100 text-teal-900 border-teal-300 text-[10px]">
                        {form.versaoData}
                      </Badge>
                      <span className="text-[10px] text-slate-400 font-mono">Icatu Oficial</span>
                    </div>

                    <h5 className="font-bold text-slate-900 text-xs leading-snug pt-1">
                      {form.titulo}
                    </h5>

                    <p className="text-[11px] text-slate-600 leading-relaxed">{form.descricao}</p>

                    <div className="text-[10px] text-slate-400 font-mono pt-1">
                      {form.nomeArquivo}
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleDownloadForm(form.id)}
                    disabled={downloadingId === form.id || isDownloadingAll}
                    className="w-full text-xs h-9 gap-1.5 border-teal-600/40 text-teal-900 bg-teal-50 hover:bg-teal-100 font-semibold"
                  >
                    {downloadingId === form.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-teal-700" />
                    )}
                    <span>Baixar {form.codigo}</span>
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* 5. SEÇÃO: DOCUMENTOS DOS BENEFICIÁRIOS (ROL EXATO DO MODAL COM O AVISO ANTES DO ITEM 3) */}
        <Card className="border-slate-200 bg-white shadow-sm">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  5. Relação de Documentos Exigidos
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Cópias simples necessárias para o processo junto à seguradora
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Coluna A: DOCUMENTOS DO ASSOCIADO FALECIDO */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="border-b border-slate-200 pb-2">
                  <span className="text-[11px] font-black uppercase text-slate-900 tracking-wide block">
                    DOCUMENTOS DO ASSOCIADO FALECIDO: CÓPIA SIMPLES
                  </span>
                </div>
                <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-700 leading-relaxed font-medium">
                  <li>
                    <strong>Certidão de óbito</strong>
                  </li>
                  <li>
                    <strong>Cópia da Certidão de casamento atualizada</strong> com averbação do
                    óbito do segurado
                  </li>
                  <li>
                    <strong>RG ou Carteira Funcional e CPF</strong>
                  </li>
                  <li>
                    <strong>Boletim de Ocorrência</strong>{' '}
                    <span className="text-slate-500 font-normal">(Se houver)</span>.
                  </li>
                </ol>
                <p className="text-[10px] text-slate-500 italic pt-1">
                  * Todos os documentos do associado devem ser apresentados em cópia simples nítida
                  e legível.
                </p>
              </div>

              {/* Coluna B: DOCUMENTOS DOS BENEFICIÁRIOS (ROL 1 A 5 COM O AVISO EXATO ANTES DO ITEM 3) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="border-b border-slate-200 pb-2">
                  <span className="text-[11px] font-black uppercase text-slate-900 tracking-wide block">
                    DOCUMENTOS DOS BENEFICIÁRIOS: CÓPIA SIMPLES
                  </span>
                </div>

                {/* Itens 1 e 2 */}
                <ol className="list-decimal pl-5 space-y-2 text-xs text-slate-700 leading-relaxed font-medium">
                  <li>
                    <strong>
                      Formulário de Autorização de Pagamento de Indenização (Icatu Seguros)
                    </strong>{' '}
                    devidamente preenchido e assinado pelo(s) beneficiário(s) – Preenchimento
                    Individual
                  </li>
                  <li>
                    <strong>Formulário de Aviso de Sinistro</strong>
                  </li>
                </ol>

                {/* AVISO MANDATÓRIO ANTES DO ITEM 3 */}
                <div className="rounded-md bg-amber-100/90 border border-amber-300 px-3 py-1.5 text-[11px] font-extrabold text-amber-950 uppercase tracking-wide">
                  SOMENTE SE BENEFICIÁRIO INEXISTENTE OU FALECIDO:
                </div>

                {/* Itens 3, 4 e 5 */}
                <ol
                  start={3}
                  className="list-decimal pl-5 space-y-2 text-xs text-slate-700 leading-relaxed font-medium"
                >
                  <li>
                    <strong>Declaração de herdeiros legais</strong> preenchido com os dados de todos
                    os herdeiros do segurado e assinado somente por 1 (um),{' '}
                    <span className="underline decoration-amber-600 font-bold text-amber-900">
                      com reconhecimento de firma em cartório
                    </span>
                    .{' '}
                    <span className="text-slate-500 font-normal text-[11px] block mt-0.5">
                      (São herdeiros por força de Lei: descendentes, ascendentes, cônjuge,
                      companheiros e colaterais até o quarto grau)
                    </span>
                  </li>
                  <li>
                    <strong>Certidão de óbito dos beneficiários falecidos</strong>
                  </li>
                  <li>
                    <strong>RG, CPF e Comprovante de Endereço</strong>
                  </li>
                </ol>

                {/* DESTAQUE DE FIRMA RECONHECIDA */}
                <div className="mt-2 rounded-lg bg-amber-50 border border-amber-300 p-2.5 text-amber-950 font-bold text-xs flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    OBS: Somente a declaração de herdeiros deverá ter firma reconhecida em cartório.
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 6. SEÇÃO: CONTATO DA ASSOCIAÇÃO PARA CONFIRMAÇÃO DE BENEFICIÁRIO */}
        <Card className="border-teal-200 bg-white shadow-sm overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-800 text-white shadow-xs">
                <Building className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  6. Contato com a Secretaria da Associação
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Confirmação de quem consta registrado como beneficiário do titular
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs sm:text-sm text-slate-700">
            <p className="leading-relaxed">
              O interessado pode entrar em contato com a secretaria da <strong>SACCAMPEC</strong>{' '}
              para:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700">
              <li>Confirmar se o titular indicou beneficiários nominais na ficha associativa;</li>
              <li>
                Solicitar a emissão dos formulários oficiais da Icatu pré-preenchidos no balcão;
              </li>
              <li>
                Comunicar oficialmente o falecimento para fins de baixa administrativa no quadro
                social da entidade.
              </li>
            </ul>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Atendimento por E-mail
                </span>
                <a
                  href="mailto:saccampec@gmail.com?subject=Consulta%20Beneficiario%20Auxilio%20Funeral"
                  className="text-teal-900 font-bold hover:underline flex items-center gap-1.5 text-xs sm:text-sm"
                >
                  <Mail className="h-4 w-4 text-teal-700" />
                  <span>saccampec@gmail.com</span>
                </a>
                <span className="text-[11px] text-slate-500 block">
                  Informe o nome completo e CPF do associado falecido
                </span>
              </div>

              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Horário de Funcionamento
                </span>
                <strong className="text-slate-900 text-xs sm:text-sm block">
                  Segunda a Sexta-feira
                </strong>
                <span className="text-[11px] text-slate-600 block">
                  Das 8h30 às 17h00 &bull; Sede Administrativa SACCAMPEC
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </main>

      {/* Rodapé Institucional Público */}
      <footer className="border-t border-slate-200 bg-white py-4 mt-8">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>SACCAMPEC — Associação Beneficente dos Funcionários Públicos</span>
          <span>Guia do Auxílio Funeral • Versão 0.0.225</span>
        </div>
      </footer>
    </div>
  )
}
