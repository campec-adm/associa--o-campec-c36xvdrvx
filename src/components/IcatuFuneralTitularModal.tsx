import React, { useState, useEffect } from 'react'
import { Member, Dependent, BenefitRequest } from '@/types/association'
import { getGrauParentescoLabel } from '@/lib/constants/dependents'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Printer,
  Loader2,
  Download,
  Mail,
  Info,
  ShieldCheck,
  Check,
  Phone,
  AlertCircle,
  FileDown,
  ArrowRight,
  Clock,
  Users,
  Building,
  UserX,
} from 'lucide-react'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import {
  validateBenefitDeadlines,
  submitBenefitRequest,
  DeadlinesValidationResult,
} from '@/services/benefitRequests'
import {
  ICATU_FORMULARIOS_ORIGINAIS,
  downloadIcatuFormIndividual,
  downloadAllIcatuForms,
} from '@/lib/icatuOriginalFormsService'
import { useToast } from '@/hooks/use-toast'

export interface IcatuFuneralTitularModalProps {
  isOpen: boolean
  onClose: () => void
  member: Member
  dependents?: Dependent[]
  onSuccess?: (createdRequest: BenefitRequest) => void
}

/**
 * Informações oficiais de contato da corretora credenciada Icatu
 */
export const ICATU_CORRETORA_INFO = {
  corretoraNome: 'Checkpoint Seguros',
  responsavelNome: 'Katya',
  email: 'katya.checkpointseguros@gmail.com',
  observacoes:
    'Os formulários originais em branco e a documentação comprobatória devem ser preenchidos, assinados (com firma reconhecida na Declaração de Herdeiros) e encaminhados diretamente à corretora pelo solicitante.',
  quadroInformativoProcedimentosHtml: `
    <div class="space-y-2 text-xs text-slate-700 leading-relaxed">
      <p><strong>1. Baixar os Formulários Oficiais em Branco:</strong> Faça o download dos 3 formulários originais da seguradora Icatu fornecidos pelo protocolo (Aviso de Sinistro JUN/25, Declaração de Herdeiros JAN/26 e Autorização de Pagamento PF MAR/26).</p>
      <p><strong>2. Preenchimento Manual ou Digital:</strong> O solicitante/beneficiário deve preencher todos os campos com letra de forma legível ou via aplicativo leitor de PDF, sem rasuras.</p>
      <p><strong>3. Reconhecimento de Firma:</strong> Conforme regra mandatória da Icatu Seguros, <strong>somente a Declaração de Herdeiros Legais</strong> deverá ter firma reconhecida em cartório (por 1 dos herdeiros identificados). Os outros 2 formulários não necessitam de firma em cartório.</p>
      <p><strong>4. Documentos Complementares:</strong> Junte certidão de óbito do titular, certidão de casamento atualizada com averbação do óbito (se casado), RG/CPF do falecido, documentos dos beneficiários (RG, CPF e comprovante de endereço) e cabeçalho do extrato/comprovante de conta bancária.</p>
      <p><strong>5. Envio Direto à Corretora:</strong> Encaminhe toda a documentação digitalizada diretamente ao e-mail <strong>katya.checkpointseguros@gmail.com</strong> (Responsável: Katya • Checkpoint Seguros).</p>
      <p><strong>6. Desvinculação Associativa:</strong> A partir da data do falecimento cessa o vínculo com a associação; a entidade apenas registra o fato para baixa no quadro de associados e exclusão administrativa.</p>
    </div>
  `,
}

export function IcatuFuneralTitularModal({
  isOpen,
  onClose,
  member,
  dependents = [],
  onSuccess,
}: IcatuFuneralTitularModalProps) {
  const { toast } = useToast()

  // Etapas:
  // 'capa' = Capa Oficial com beneficiários, regras, checklist e checkbox obrigatório de ciência
  // 'protocolo' = Protocolo de download dos 3 formulários originais em branco + registro simples do falecimento
  // 'concluido' = Tela final de orientações e confirmação de protocolo
  const [step, setStep] = useState<'capa' | 'protocolo'>('capa')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [isDownloadingAll, setIsDownloadingAll] = useState(false)
  const [isPrintingCover, setIsPrintingCover] = useState(false)

  // Checkbox de ciência obrigatório na capa
  const [cientePrazosLegais, setCientePrazosLegais] = useState<boolean>(false)

  // Estado do registro de falecimento concluído
  const [completedRequest, setCompletedRequest] = useState<BenefitRequest | null>(null)

  // Auditoria de Carência e Prescrição + Informante
  const [dataFalecimento, setDataFalecimento] = useState<string>(
    new Date().toISOString().split('T')[0],
  )
  const [informanteNome, setInformanteNome] = useState('')
  const [informanteCpf, setInformanteCpf] = useState('')
  const [informanteParentesco, setInformanteParentesco] = useState('Herdeiro(a) / Solicitante')
  const [informanteObservacoes, setInformanteObservacoes] = useState(
    'Comunicação de falecimento para exclusão do quadro associativo e protocolo dos formulários originais Icatu Seguros.',
  )

  const [deadlinesCheck, setDeadlinesCheck] = useState<DeadlinesValidationResult>(() =>
    validateBenefitDeadlines(
      'funeral_titular',
      member.adesao,
      new Date().toISOString().split('T')[0],
    ),
  )

  // Reavalia carência e prescrição ao mudar data do óbito
  useEffect(() => {
    const res = validateBenefitDeadlines('funeral_titular', member.adesao, dataFalecimento)
    setDeadlinesCheck(res)
  }, [dataFalecimento, member.adesao])

  // Identifica beneficiários cadastrados a partir dos dependentes
  // Na regra do sistema, dependentes com situacao = 'B' são beneficiários expressos,
  // ou dependentes cadastrados (cônjuge / filhos).
  const beneficiariosCadastrados = dependents.filter(
    (d) => d.situacao === 'B' || d.grau_parentesco === 'C' || d.grau_parentesco === 'F',
  )
  // Caso não haja filtro restrito, usa a lista de dependentes se houver
  const listaExibicaoBeneficiarios =
    beneficiariosCadastrados.length > 0 ? beneficiariosCadastrados : dependents

  // Inicialização ao abrir modal
  useEffect(() => {
    if (isOpen && member) {
      setStep('capa')
      setCompletedRequest(null)
      setCientePrazosLegais(false)
      setDataFalecimento(new Date().toISOString().split('T')[0])
      setInformanteObservacoes(
        'Comunicação de falecimento para exclusão do quadro associativo e protocolo dos formulários originais Icatu Seguros.',
      )

      if (listaExibicaoBeneficiarios.length > 0) {
        setInformanteNome(listaExibicaoBeneficiarios[0].nome || '')
        setInformanteCpf(listaExibicaoBeneficiarios[0].cpf_dep || '')
        setInformanteParentesco(
          listaExibicaoBeneficiarios[0].grau_parentesco
            ? getGrauParentescoLabel(listaExibicaoBeneficiarios[0].grau_parentesco)
            : 'Herdeiro(a)',
        )
      } else {
        setInformanteNome('')
        setInformanteCpf('')
        setInformanteParentesco('Herdeiro(a) / Solicitante')
      }
    }
  }, [isOpen, member, listaExibicaoBeneficiarios])

  // Download individual dos 3 formulários originais Icatu
  const handleDownloadForm = async (formId: 'sinistro' | 'herdeiros' | 'pagamento') => {
    setDownloadingId(formId)
    try {
      const fileName = await downloadIcatuFormIndividual(formId)
      toast({
        title: 'Download Concluído',
        description: `O formulário original "${fileName}" foi salvo no seu computador/celular em branco, pronto para preenchimento.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao baixar formulário',
        description: 'Não foi possível gerar o arquivo. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setDownloadingId(null)
    }
  }

  // Download de todos os 3 formulários Icatu
  const handleDownloadAllForms = async () => {
    setIsDownloadingAll(true)
    try {
      const files = await downloadAllIcatuForms()
      toast({
        title: 'Todos os Formulários Foram Baixados!',
        description: `Foram gerados e salvos: ${files.join(', ')}. Os arquivos estão prontos para preenchimento pelo solicitante.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao baixar formulários',
        description:
          'Houve uma falha no download conjunto. Baixe-os individualmente pelos botões abaixo.',
        variant: 'destructive',
      })
    } finally {
      setIsDownloadingAll(false)
    }
  }

  // Impressão da Capa Oficial com os dados completos (via helper isolado)
  const handlePrintCoverDocument = async () => {
    setIsPrintingCover(true)
    try {
      const { printDedicatedHtml } = await import('@/lib/printHelper')
      const todayFormatted = new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })

      const beneficiariosHtml =
        listaExibicaoBeneficiarios.length > 0
          ? `
            <table style="width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px;">
              <thead>
                <tr style="background: #e2e8f0; text-align: left;">
                  <th style="padding: 6px; border: 1px solid #cbd5e1;">Nome</th>
                  <th style="padding: 6px; border: 1px solid #cbd5e1;">Grau de Parentesco</th>
                  <th style="padding: 6px; border: 1px solid #cbd5e1;">CPF</th>
                  <th style="padding: 6px; border: 1px solid #cbd5e1;">Data Nasc.</th>
                </tr>
              </thead>
              <tbody>
                ${listaExibicaoBeneficiarios
                  .map(
                    (b) => `
                  <tr>
                    <td style="padding: 6px; border: 1px solid #cbd5e1;"><strong>${b.nome}</strong></td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1;">${b.grau_parentesco ? getGrauParentescoLabel(b.grau_parentesco) : 'Cadastrado'}</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1; font-family: monospace;">${b.cpf_dep ? formatCpf(b.cpf_dep) : 'Não informado'}</td>
                    <td style="padding: 6px; border: 1px solid #cbd5e1;">${b.data_nascimento ? new Date(b.data_nascimento).toLocaleDateString('pt-BR') : '—'}</td>
                  </tr>
                `,
                  )
                  .join('')}
              </tbody>
            </table>
          `
          : `
            <div style="padding: 8px 12px; background: #fffbeb; border: 1px dashed #d97706; border-radius: 6px; color: #92400e; font-size: 11px;">
              <strong>Nenhum beneficiário cadastrado</strong> — A habilitação perante a seguradora seguirá estritamente a <strong>regra legal de herdeiros</strong> (50% cônjuge / 50% filhos em partes iguais, ou ascendentes na falta de descendentes).
            </div>
          `

      const coverHtml = `
        <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.4; padding: 24px 32px; max-width: 794px; margin: 0 auto; box-sizing: border-box;">
          <div style="text-align: center; border-bottom: 3px double #0d9488; padding-bottom: 14px; margin-bottom: 14px;">
            <div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; color: #0d9488; margin-bottom: 4px;">SACCAMPEC &bull; Associação Beneficente dos Policiais Militares de São Paulo</div>
            <h1 style="font-size: 18px; font-weight: 800; color: #0f3a4d; margin: 4px 0; text-decoration: underline;">Habilitação para Auxílio Funeral Icatu Seguros</h1>
            <div style="margin-top: 8px; display: inline-block; background: #fef2f2; border: 1.5px solid #dc2626; color: #991b1b; padding: 5px 14px; border-radius: 6px; font-weight: 800; font-size: 12px;">
              Após dar entrada o prazo de pagamento até 60 dias úteis
            </div>
            <div style="margin-top: 6px; font-size: 11.5px; font-weight: bold; color: #0f172a;">
              Informações diretamente com a seguradora &bull; Telefone: 0800-285-3000 Icatu Seguros
            </div>
            <div style="margin-top: 4px; font-size: 11px; color: #475569;">
              Associado Titular: <strong>${member.nome}</strong> &bull; CPF: ${formatCpf(member.cpf)}
            </div>
          </div>

          <!-- BENEFICIÁRIOS CADASTRADOS -->
          <div style="background: #f8fafc; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; margin-bottom: 12px;">
            <div style="font-size: 11px; font-weight: 800; color: #0f3a4d; text-transform: uppercase; margin-bottom: 2px;">
              Beneficiários Cadastrados na Associação
            </div>
            ${beneficiariosHtml}
          </div>

          <!-- REGRAS DO BENEFÍCIO -->
          <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; font-size: 10.5px;">
            <div style="font-weight: 800; color: #115e59; text-transform: uppercase; margin-bottom: 2px;">Regras do Benefício</div>
            <ol style="margin: 0; padding-left: 16px; line-height: 1.45;">
              <li>Tem direito ao benefício a pessoa que constar em cadastro como <strong>Beneficiário</strong>.</li>
              <li>Na ausência de beneficiário o Auxílio Funeral será dividido em: <strong>50% (cinquenta por cento) para a esposa</strong> e <strong>50% (cinquenta por cento) para os filhos</strong>, dividido em partes iguais.</li>
            </ol>
            <div style="margin-top: 4px; font-weight: bold; color: #0f3a4d;">
              OBS: O Benefício prescreve após 03 (três) anos a contar da data do falecimento do Titular.
            </div>
          </div>

          <!-- DOCUMENTOS EXIGIDOS -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; font-size: 10.5px;">
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px;">
              <div style="font-weight: 800; color: #0f3a4d; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 4px;">
                DOCUMENTOS DO FALECIDO (CÓPIA SIMPLES)
              </div>
              <ol style="margin: 0; padding-left: 16px; line-height: 1.45;">
                <li>Certidão de óbito</li>
                <li>Cópia da Certidão de casamento atualizada com averbação do óbito</li>
                <li>RG ou Carteira Funcional e CPF</li>
                <li>Boletim de Ocorrência (Se houver).</li>
              </ol>
            </div>

            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px;">
              <div style="font-weight: 800; color: #0f3a4d; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 4px;">
                DOCUMENTOS DOS BENEFICIÁRIOS (CÓPIA SIMPLES)
              </div>
              <ol style="margin: 0; padding-left: 16px; line-height: 1.45;">
                <li>Formulário de Autorização de Pagamento PF (Icatu) individual</li>
                <li>Formulário de Aviso de Sinistro</li>
                <li>Declaração de herdeiros legais assinada com <strong>firma reconhecida em cartório</strong></li>
                <li>RG, CPF e Comprovante de Endereço</li>
              </ol>
              <div style="margin-top: 4px; padding: 3px 6px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; font-weight: 800; color: #92400e; font-size: 10px;">
                OBS: Somente a declaração de herdeiros deverá ter firma reconhecida em cartório.
              </div>
            </div>
          </div>

          <!-- ORIENTAÇÃO DE ENTREGA À CORRETORA -->
          <div style="background: #f1f5f9; border: 1.5px dashed #0d9488; border-radius: 8px; padding: 8px 12px; margin-bottom: 12px; font-size: 10.5px;">
            <div style="font-weight: 800; color: #0f3a4d; margin-bottom: 2px;">Orientações de Entrega da Documentação</div>
            <p style="margin: 0 0 3px; line-height: 1.4;">
              A documentação deverá ser entregue digitalizada, por e-mail ou por carta registrada <strong>Diretamente para a corretora Check Point (katya.checkpointseguros@gmail.com)</strong>.
            </p>
            <p style="margin: 0; font-weight: bold; color: #991b1b;">
              OBS: O Processo somente será analisado com toda documentação exigida entregue.
            </p>
          </div>

          <!-- DECLARAÇÃO DE CIÊNCIA -->
          <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; font-size: 10px; line-height: 1.45; text-align: justify;">
            <div style="font-weight: 800; color: #0f172a; margin-bottom: 3px; text-transform: uppercase;">Declaração de Ciência e Prazos Legais (SPPREV e CAIXA BENEFICENTE)</div>
            Declaro estar ciente que o presente processo é exclusivo para o <strong>Auxilio Funeral Icatu</strong> e que as demais providências junto a SPPREV e CAIXA BENEFICENTE deverão ser tomadas diretamente nos respectivos órgãos, no prazo de 60 (sessenta) dias a contar da data do falecimento do titular, sob pena de perda de direitos aos atrasados conforme Lei nº 1013, de 06Jul2007.
          </div>

          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #cbd5e1; padding-top: 8px; font-size: 10.5px; color: #475569;">
            <div>São Paulo, <strong>${todayFormatted}</strong></div>
            <div>Protocolo: <strong>PREVIA-${member.cpf || 'TITULAR'}</strong></div>
            <div style="font-weight: bold; color: #0f3a4d;">Atendimento: seg-sex 8h30-17h</div>
          </div>
        </div>
      `
      await printDedicatedHtml(coverHtml, {
        title: `Habilitacao_Auxilio_Funeral_Icatu_${member.nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: true,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao imprimir capa',
        description: 'Não foi possível gerar a impressão da capa.',
        variant: 'destructive',
      })
    } finally {
      setIsPrintingCover(false)
    }
  }

  // Submissão simples: apenas registra o falecimento para exclusão do quadro associativo
  const handleRegisterFalecimento = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!deadlinesCheck.isValid) {
      toast({
        title: 'Bloqueio de Prazos Estatutários',
        description: deadlinesCheck.errors.join(' | '),
        variant: 'destructive',
      })
      return
    }

    if (!informanteNome.trim()) {
      toast({
        title: 'Nome do Informante Obrigatório',
        description: 'Informe o nome do solicitante/informante do falecimento.',
        variant: 'destructive',
      })
      return
    }

    const cleanCpf = normalizeCpf(informanteCpf)
    if (cleanCpf && (cleanCpf.length < 11 || !isValidCpf(cleanCpf))) {
      toast({
        title: 'CPF Inválido',
        description: 'O CPF informado para o informante é inválido.',
        variant: 'destructive',
      })
      return
    }

    setIsSubmitting(true)
    try {
      // Registro estritamente administrativo de falecimento:
      // - Sem arquivamento de formulários/documentos na pasta do associado
      // - Sem envio de e-mail (envio é responsabilidade do solicitante direto com a corretora)
      // - Status: "registrado_falecimento" para a retaguarda dar baixa no quadro
      const created = await submitBenefitRequest({
        tipo: 'funeral_titular',
        memberId: member.id,
        member_cpf: member.cpf,
        member_nome: member.nome,
        member_adesao: member.adesao,
        member_dtanasc: member.dtanasc,
        member_telefone: member.telefone,
        member_email: member.email,
        member_endereco: member.endereco,
        member_categoria: member.categoria,
        data_fato: dataFalecimento,
        data_falecimento: dataFalecimento,
        descricao_fato: `Comunicação de falecimento do associado titular por ${informanteNome.trim()} (${informanteParentesco}). ${informanteObservacoes.trim()}`,
        solicitado_por: informanteNome.trim(),
        icatu_dados_json: {
          origem: 'protocolo_originais_icatu',
          informante: {
            nome: informanteNome.trim(),
            cpf: cleanCpf,
            parentesco: informanteParentesco,
            observacoes: informanteObservacoes.trim(),
          },
          dataFalecimento,
          cientePrazosLegais: true,
          dataRegistro: new Date().toISOString(),
        },
      })

      setCompletedRequest(created)
      toast({
        title: 'Falecimento Registrado com Sucesso!',
        description:
          'A informação foi registrada para que a retaguarda administrativa realize a exclusão do quadro associativo.',
      })

      if (onSuccess) onSuccess(created)
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Erro ao registrar falecimento',
        description: err instanceof Error ? err.message : 'Falha na submissão do registro.',
        variant: 'destructive',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-0 rounded-2xl border-0 shadow-2xl">
        {/* Cabeçalho Institucional */}
        <div className="bg-gradient-to-r from-[#0F3A4D] to-[#134e4a] text-white p-6 sticky top-0 z-20 shadow-md">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 backdrop-blur-sm border border-white/20 text-white shrink-0">
                <FileText className="h-6 w-6 text-teal-300" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] uppercase font-bold tracking-wider bg-teal-500/20 text-teal-200 px-2 py-0.5 rounded border border-teal-400/30">
                    Icatu Seguros &bull; Auxílio Funeral Titular
                  </span>
                  <span className="text-xs text-teal-100/80 font-mono">
                    CPF: {formatCpf(member.cpf)}
                  </span>
                  {step === 'capa' && (
                    <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-400/30 text-[10px]">
                      1. Capa Oficial de Habilitação
                    </Badge>
                  )}
                  {step === 'protocolo' && !completedRequest && (
                    <Badge className="bg-amber-500/20 text-amber-200 border-amber-400/30 text-[10px]">
                      2. Protocolo &amp; Formulários Originais
                    </Badge>
                  )}
                  {completedRequest && (
                    <Badge className="bg-emerald-500/30 text-emerald-200 border-emerald-400/40 text-[10px]">
                      3. Registro Concluído
                    </Badge>
                  )}
                </div>
                <DialogTitle className="text-lg font-bold text-white mt-0.5">
                  {step === 'capa'
                    ? 'Habilitação para Auxílio Funeral Icatu Seguros'
                    : 'Protocolo de Formulários Originais Icatu & Registro de Óbito'}
                </DialogTitle>
                <DialogDescription className="text-xs text-teal-100">
                  Associado Titular: <strong className="text-white">{member.nome}</strong> &bull;{' '}
                  {step === 'capa'
                    ? 'Orientações oficiais, beneficiários cadastrados e regras legais'
                    : 'Download dos formulários originais em branco e comunicação de falecimento'}
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              {step === 'capa' ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handlePrintCoverDocument}
                    disabled={isPrintingCover}
                    className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-9 gap-1.5 shadow-sm"
                    title="Imprimir documento oficial de habilitação"
                  >
                    {isPrintingCover ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5 text-teal-200" />
                    )}
                    <span className="hidden sm:inline">Imprimir Capa</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setStep('protocolo')}
                    disabled={!cientePrazosLegais}
                    className={`font-bold text-xs h-9 gap-1.5 shadow-md ${
                      cientePrazosLegais
                        ? 'bg-teal-500 hover:bg-teal-600 text-[#0F3A4D]'
                        : 'bg-slate-400 text-slate-100 cursor-not-allowed opacity-60'
                    }`}
                    title={
                      !cientePrazosLegais
                        ? 'Marque a declaração de ciência na capa para prosseguir'
                        : 'Prosseguir para o protocolo e formulários originais'
                    }
                  >
                    <span>Prosseguir para os Formulários</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setStep('capa')}
                  className="text-teal-200 hover:text-white hover:bg-white/10 text-xs h-9"
                >
                  &larr; Voltar à Capa
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* =========================================================================
            PASSO 1: CAPA OFICIAL EM PRIMEIRO PLANO COM BENEFICIÁRIOS E CHECKBOX
            ========================================================================= */}
        {step === 'capa' && (
          <div className="p-6 space-y-6 text-xs bg-slate-50/50">
            {/* Folha Oficial A4 */}
            <div className="rounded-2xl border-2 border-slate-300 bg-white p-6 sm:p-8 shadow-md space-y-6">
              {/* Título e Destaque Oficial */}
              <div className="text-center border-b-2 border-slate-200 pb-5 space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 border border-teal-200 px-3 py-1 text-[11px] font-bold text-teal-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  <span>SACCAMPEC &bull; Documento Oficial de Instrução</span>
                </div>

                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase underline decoration-teal-700 decoration-2 underline-offset-4">
                  Habilitação para Auxílio Funeral Icatu Seguros
                </h2>

                {/* Destaque Prazo 60 dias úteis */}
                <div className="inline-block rounded-xl border-2 border-red-300 bg-red-50 px-5 py-2.5 text-center shadow-xs">
                  <div className="flex items-center justify-center gap-2 text-red-900 font-extrabold text-sm sm:text-base">
                    <Clock className="h-5 w-5 text-red-700 shrink-0" />
                    <span className="underline uppercase tracking-wide">
                      Após dar entrada o prazo de pagamento até 60 dias úteis
                    </span>
                  </div>
                </div>

                {/* Contato seguradora */}
                <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-4 text-xs font-semibold text-slate-700">
                  <span className="underline decoration-slate-400">
                    Informações diretamente com a seguradora
                  </span>
                  <span className="hidden sm:inline text-slate-400">&bull;</span>
                  <a
                    href="tel:08002853000"
                    className="inline-flex items-center gap-1.5 text-teal-900 hover:text-teal-700 font-mono font-bold text-sm bg-teal-50 px-3 py-1 rounded-lg border border-teal-200 hover:underline"
                  >
                    <Phone className="h-4 w-4 text-teal-700" />
                    <span>Telefone : 0800-285-3000 Icatu Seguros</span>
                  </a>
                </div>

                <div className="pt-1 text-[11px] text-slate-500">
                  Associado Titular: <strong className="text-slate-800">{member.nome}</strong>{' '}
                  &bull; CPF:{' '}
                  <strong className="font-mono text-slate-800">{formatCpf(member.cpf)}</strong>
                </div>
              </div>

              {/* SEÇÃO 1: BENEFICIÁRIOS CADASTRADOS DO ASSOCIADO */}
              <div className="rounded-xl border-2 border-teal-300 bg-teal-50/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-teal-950 font-bold text-xs uppercase tracking-wide">
                    <Users className="h-4 w-4 text-teal-700" />
                    <span>Beneficiários Cadastrados na Associação</span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[10px] bg-white border-teal-300 text-teal-900"
                  >
                    {listaExibicaoBeneficiarios.length}{' '}
                    {listaExibicaoBeneficiarios.length === 1 ? 'registro' : 'registros'}
                  </Badge>
                </div>

                {listaExibicaoBeneficiarios.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-teal-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-teal-100/60 text-teal-950 font-semibold border-b border-teal-200">
                        <tr>
                          <th className="py-2 px-3">Nome do Beneficiário</th>
                          <th className="py-2 px-3">Grau de Parentesco</th>
                          <th className="py-2 px-3">CPF</th>
                          <th className="py-2 px-3">Data de Nascimento</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-teal-100 text-slate-700">
                        {listaExibicaoBeneficiarios.map((b, idx) => (
                          <tr key={b.id || idx} className="hover:bg-teal-50/50">
                            <td className="py-2 px-3 font-semibold text-slate-900">{b.nome}</td>
                            <td className="py-2 px-3">
                              <Badge variant="outline" className="text-[10px] bg-slate-50">
                                {b.grau_parentesco
                                  ? getGrauParentescoLabel(b.grau_parentesco)
                                  : 'Cadastrado'}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-800">
                              {b.cpf_dep ? formatCpf(b.cpf_dep) : '—'}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {b.data_nascimento
                                ? new Date(b.data_nascimento).toLocaleDateString('pt-BR')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-3.5 flex items-start gap-2.5 text-amber-900 text-xs">
                    <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block font-bold">Nenhum beneficiário cadastrado</strong>
                      <p className="mt-0.5 text-[11px] leading-relaxed">
                        O associado não possui dependentes ou beneficiários cadastrados no sistema.
                        A habilitação perante a Icatu Seguros seguirá estritamente a{' '}
                        <strong>regra legal de herdeiros</strong>: divisão de 50% para a esposa e
                        50% para os filhos (ou ascendentes na falta de descendentes).
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* REGRAS DO BENEFÍCIO */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-2">
                <div className="flex items-center gap-2 text-teal-950 font-bold text-xs uppercase tracking-wide">
                  <CheckCircle2 className="h-4 w-4 text-teal-700" />
                  <span>Regras do Benefício</span>
                </div>
                <ol className="list-decimal pl-5 space-y-1.5 text-slate-700 leading-relaxed font-medium">
                  <li>
                    Tem direito ao benefício a pessoa que constar em cadastro como{' '}
                    <strong className="text-slate-900">Beneficiário</strong>.
                  </li>
                  <li>
                    Na ausência de beneficiário o Auxílio Funeral será dividido em:{' '}
                    <strong className="text-slate-900">
                      50% (cinquenta por cento) para a esposa
                    </strong>{' '}
                    e{' '}
                    <strong className="text-slate-900">
                      50% (cinquenta por cento) para os filhos
                    </strong>
                    , dividido em partes iguais.
                  </li>
                </ol>
                <div className="mt-2 pt-2 border-t border-teal-200/60 rounded bg-white/70 p-2 text-xs font-bold text-[#0F3A4D] flex items-center gap-2">
                  <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    OBS: O Benefício prescreve após 03 (três) anos a contar da data do falecimento
                    do Titular.
                  </span>
                </div>
              </div>

              {/* LISTA COMPLETA DE DOCUMENTOS EXIGIDOS: 2 COLUNAS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. DOCUMENTOS DO ASSOCIADO FALECIDO */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                  <div className="border-b border-slate-200 pb-2">
                    <span className="text-[11px] font-black uppercase text-slate-900 tracking-wide block">
                      DOCUMENTOS DO ASSOCIADO FALECIDO: CÓPIA SIMPLES
                    </span>
                  </div>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 leading-relaxed">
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
                      <span className="text-slate-500">(Se houver)</span>.
                    </li>
                  </ol>
                  <p className="text-[10px] text-slate-500 italic pt-1">
                    * Todos os documentos do associado devem ser apresentados em cópia simples
                    nítida.
                  </p>
                </div>

                {/* 2. DOCUMENTOS DOS BENEFICIÁRIOS */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5">
                  <div className="border-b border-slate-200 pb-2">
                    <span className="text-[11px] font-black uppercase text-slate-900 tracking-wide block">
                      DOCUMENTOS DOS BENEFICIÁRIOS: CÓPIA SIMPLES
                    </span>
                  </div>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 leading-relaxed">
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
                    <li>
                      <strong>Declaração de herdeiros legais</strong> preenchido com os dados de
                      todos os herdeiros do segurado e assinado somente por 1 (um),{' '}
                      <span className="underline decoration-amber-600 font-bold text-amber-900">
                        com reconhecimento de firma em cartório
                      </span>
                      .{' '}
                      <span className="text-slate-500 text-[11px]">
                        (São herdeiros por força de Lei: descendentes, ascendentes, cônjuge,
                        companheiros e colaterais até o quarto grau)
                      </span>
                    </li>
                    <li>
                      <strong>RG, CPF e Comprovante de Endereço</strong>
                    </li>
                  </ol>

                  {/* DESTAQUE DE FIRMA RECONHECIDA */}
                  <div className="mt-2 rounded-lg bg-amber-50 border border-amber-300 p-2.5 text-amber-950 font-bold text-xs flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                    <span>
                      OBS: Somente a declaração de herdeiros deverá ter firma reconhecida em
                      cartório.
                    </span>
                  </div>
                </div>
              </div>

              {/* ORIENTAÇÃO DE ENTREGA À CORRETORA CHECK POINT */}
              <div className="rounded-xl border-2 border-teal-300 bg-teal-50/60 p-4 space-y-2">
                <div className="flex items-center gap-2 text-teal-950 font-bold text-xs uppercase tracking-wide">
                  <Mail className="h-4 w-4 text-teal-800" />
                  <span>Entrega da Documentação Diretamente à Corretora Check Point</span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  A documentação deverá ser entregue digitalizada, por e-mail ou por carta
                  registrada{' '}
                  <strong className="text-slate-900">
                    Diretamente para a corretora Check Point (
                    <a
                      href={`mailto:${ICATU_CORRETORA_INFO.email}?subject=Documentos Auxílio Funeral Icatu - ${encodeURIComponent(member.nome)}`}
                      className="text-teal-900 underline font-mono font-bold"
                    >
                      {ICATU_CORRETORA_INFO.email}
                    </a>
                    )
                  </strong>
                  .
                </p>
                <div className="rounded bg-red-50 border border-red-200 p-2 text-xs font-bold text-red-900 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />
                  <span>
                    OBS: O Processo somente será analisado com toda documentação exigida entregue.
                  </span>
                </div>
              </div>

              {/* DECLARAÇÃO DE CIÊNCIA SPPREV / CAIXA BENEFICENTE COM CAIXA DE SELEÇÃO OBRIGATÓRIA */}
              <div
                className={`rounded-xl border-2 p-4 transition-all space-y-3 text-justify ${
                  cientePrazosLegais
                    ? 'border-emerald-500 bg-emerald-50/50'
                    : 'border-amber-400 bg-amber-50/60'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-[11px] uppercase font-bold text-slate-800 tracking-wider block">
                    Declaração de Ciência e Prazos Legais (Obrigatório)
                  </span>
                  <Badge
                    className={
                      cientePrazosLegais
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]'
                        : 'bg-amber-100 text-amber-900 border-amber-300 text-[10px]'
                    }
                  >
                    {cientePrazosLegais ? 'Ciência Declarada' : 'Pendente de Ciência'}
                  </Badge>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed">
                  Declaro estar ciente que o presente processo é exclusivo para o{' '}
                  <strong>Auxílio Funeral Icatu</strong>, que o prazo de pagamento da indenização é
                  de até <strong>60 (sessenta) dias úteis</strong> após a entrada completa sem
                  pendências, com prescrição máxima de <strong>03 (três) anos</strong> do
                  falecimento, e que as demais providências junto a <strong>SPPREV</strong> e{' '}
                  <strong>CAIXA BENEFICENTE</strong> deverão ser tomadas diretamente nos respectivos
                  órgãos no prazo legal de <strong>60 (sessenta) dias</strong> a contar do óbito,
                  sob pena de perda de direitos aos atrasados conforme{' '}
                  <strong>Lei nº 1013, de 06Jul2007</strong>.
                </p>

                {/* CAIXA DE SELEÇÃO OBRIGATÓRIA */}
                <label className="flex items-start gap-3 cursor-pointer pt-2 border-t border-slate-200/80">
                  <Checkbox
                    id="ciente-prazos-legais"
                    checked={cientePrazosLegais}
                    onCheckedChange={(val) => setCientePrazosLegais(!!val)}
                    className="mt-0.5 data-[state=checked]:bg-emerald-600 data-[state=checked]:border-emerald-600"
                  />
                  <div className="text-xs text-slate-800 select-none">
                    <strong className="text-slate-900 block font-bold">
                      Li e declaro ciência de todos os prazos legais, documentação exigida,
                      reconhecimento de firma cartorária da Declaração de Herdeiros e regras SPPREV
                      / CAIXA BENEFICENTE.
                    </strong>
                    <span className="text-[11px] text-slate-600">
                      (A marcação desta declaração é obrigatória para habilitar o protocolo dos
                      formulários e o registro do falecimento)
                    </span>
                  </div>
                </label>
              </div>

              {/* RODAPÉ DO DOCUMENTO (SEM CAMPOS DE ASSINATURA/TELEFONE DO REQUERENTE CONFORME DECISÃO DO USUÁRIO) */}
              <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-600 gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Local e Data:</span>
                  <span>
                    São Paulo,{' '}
                    {new Date().toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Referência:</span>
                  <span className="font-mono font-bold text-slate-900">
                    PREVIA-{member.cpf ? formatCpf(member.cpf) : 'TITULAR'}
                  </span>
                </div>
                <div className="font-bold text-[#0F3A4D]">
                  Atendimento: segunda a sexta das 8h30 às 17h
                </div>
              </div>
            </div>

            {/* BARRA DE AÇÃO INFERIOR DA CAPA */}
            <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                Corretora credenciada:{' '}
                <strong className="text-slate-800">{ICATU_CORRETORA_INFO.email}</strong>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <Button type="button" variant="outline" onClick={onClose} className="text-xs h-9">
                  Fechar
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePrintCoverDocument}
                  disabled={isPrintingCover}
                  className="text-xs h-9 gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
                  title="Imprimir capa do documento oficial"
                >
                  {isPrintingCover ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5 text-slate-600" />
                  )}
                  <span>Imprimir Capa</span>
                </Button>

                <Button
                  type="button"
                  onClick={() => setStep('protocolo')}
                  disabled={!cientePrazosLegais}
                  className={`text-xs h-9 px-4 gap-2 shadow font-semibold ${
                    cientePrazosLegais
                      ? 'bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white'
                      : 'bg-slate-300 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <span>Prosseguir para os Formulários</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            PASSO 2: PROTOCOLO — FORMULÁRIOS ORIGINAIS EM BRANCO & REGISTRO DO ÓBITO
            ========================================================================= */}
        {step === 'protocolo' && !completedRequest && (
          <div className="p-6 space-y-6 text-xs bg-slate-50/50">
            {/* Banner explicativo das novas regras da Icatu */}
            <div className="rounded-xl border-2 border-teal-200 bg-teal-50/60 p-4 space-y-2">
              <div className="flex items-start gap-3">
                <Info className="h-5 w-5 text-teal-800 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-teal-950">
                    Formulários Oficiais Originais Icatu Seguros (Em Branco)
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    A seguradora Icatu exige estritamente os formulários em seus modelos originais
                    publicados, com opções pré-assinaladas pela própria seguradora. O sistema
                    disponibiliza abaixo os <strong>3 formulários originais em branco</strong> para
                    download direto. O preenchimento, assinaturas e recolhimento de firma são de{' '}
                    <strong>responsabilidade exclusiva do solicitante</strong>, que tratará
                    diretamente com a corretora Katya (Checkpoint Seguros).
                  </p>
                </div>
              </div>
            </div>

            {/* SEÇÃO DE DOWNLOADS DOS 3 FORMULÁRIOS ORIGINAIS */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <FileDown className="h-4 w-4 text-teal-700" />
                    <span>Download dos Formulários Originais Icatu Seguros</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Baixe os 3 PDFs oficiais para o seu celular ou computador.
                  </p>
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
                  <span>Baixar Todos os Formulários</span>
                </Button>
              </div>

              {/* CARDS DOS 3 FORMULÁRIOS */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {ICATU_FORMULARIOS_ORIGINAIS.map((form) => (
                  <div
                    key={form.id}
                    className="rounded-xl border border-slate-200 hover:border-teal-400 bg-slate-50/70 p-4 flex flex-col justify-between gap-3 transition-colors shadow-xs"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Badge className="bg-teal-100 text-teal-900 border-teal-300 text-[10px]">
                          {form.versaoData}
                        </Badge>
                        <span className="text-[10px] text-slate-400 font-mono">Original</span>
                      </div>

                      <h5 className="font-bold text-slate-900 text-xs leading-snug">
                        {form.titulo}
                      </h5>

                      <p className="text-[11px] text-slate-600 leading-relaxed">{form.descricao}</p>

                      <div className="text-[10px] text-slate-500 font-mono pt-1">
                        Arquivo: {form.nomeArquivo}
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
            </div>

            {/* SEÇÃO DE REGISTRO DO FALECIMENTO PARA EXCLUSÃO DO QUADRO */}
            <form
              onSubmit={handleRegisterFalecimento}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
            >
              <div className="border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <UserX className="h-4 w-4 text-amber-600" />
                  <h4 className="font-bold text-sm text-slate-900">
                    Registro de Falecimento para Exclusão do Quadro Associativo
                  </h4>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  A partir do óbito não há mais vínculo com a associação. O sistema registra
                  exclusivamente o fato para que a retaguarda realize a exclusão cadastral, sem
                  arquivamento de formulários nem envio de e-mails.
                </p>
              </div>

              {/* AUDITORIA DE PRAZOS EM TEMPO REAL */}
              <div
                className={`rounded-xl border p-4 transition-colors ${
                  deadlinesCheck.isValid
                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                    : 'bg-red-50/70 border-red-200 text-red-950'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {deadlinesCheck.isValid ? (
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-red-600 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <h4 className="font-bold text-xs sm:text-sm">
                        {deadlinesCheck.isValid
                          ? 'Prazos Estatutários Regulares — Registro Habilitado'
                          : 'Alerta de Violação de Prazos Estatutários — Registro Bloqueado'}
                      </h4>
                      <p className="text-[11px] mt-0.5 opacity-90">
                        Carência exigida: 180 dias da adesão ({member.adesao || 'Não cadastrada'})
                        &bull; Prescrição máxima: 12 meses da data do falecimento.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge
                      className={
                        deadlinesCheck.carenciaOk
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-red-100 text-red-800 border-red-300'
                      }
                    >
                      Carência 180d: {deadlinesCheck.carenciaOk ? 'OK' : 'Violada'} (
                      {deadlinesCheck.carenciaDiasCumpridos}d)
                    </Badge>
                    <Badge
                      className={
                        deadlinesCheck.prescricaoOk
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-red-100 text-red-800 border-red-300'
                      }
                    >
                      Prescrição 12m: {deadlinesCheck.prescricaoOk ? 'OK' : 'Violada'} (
                      {deadlinesCheck.prescricaoDiasDecorridos}d)
                    </Badge>
                  </div>
                </div>

                {!deadlinesCheck.isValid && (
                  <div className="mt-2.5 rounded-lg bg-red-100/80 p-2.5 text-[11px] font-semibold text-red-900 border border-red-200">
                    {deadlinesCheck.errors.map((err, i) => (
                      <p key={i}>&bull; {err}</p>
                    ))}
                  </div>
                )}
              </div>

              {/* CAMPOS DO REGISTRO */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Data do Falecimento / Óbito *
                  </Label>
                  <Input
                    type="date"
                    required
                    value={dataFalecimento}
                    onChange={(e) => setDataFalecimento(e.target.value)}
                    className="mt-1 h-9 text-xs bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Data oficial da Certidão de Óbito
                  </p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Nome do Informante / Solicitante *
                  </Label>
                  <Input
                    required
                    value={informanteNome}
                    onChange={(e) => setInformanteNome(e.target.value)}
                    placeholder="Nome completo de quem informa"
                    className="mt-1 h-9 text-xs bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Herdeiro ou solicitante</p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Grau de Parentesco / Relação
                  </Label>
                  <Input
                    value={informanteParentesco}
                    onChange={(e) => setInformanteParentesco(e.target.value)}
                    placeholder="Ex: Filho(a), Cônjuge, Procurador"
                    className="mt-1 h-9 text-xs bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Relação com o falecido</p>
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700">
                  Observações Administrativas (Opcional)
                </Label>
                <Input
                  value={informanteObservacoes}
                  onChange={(e) => setInformanteObservacoes(e.target.value)}
                  placeholder="Informações relevantes para o processo de exclusão da retaguarda"
                  className="mt-1 h-9 text-xs bg-white"
                />
              </div>

              {/* BARRA DE AÇÃO INFERIOR */}
              <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setStep('capa')}
                  disabled={isSubmitting}
                  className="text-xs h-9 text-slate-600 hover:text-slate-900"
                >
                  &larr; Voltar à Capa Oficial
                </Button>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="text-xs h-9"
                  >
                    Fechar sem Registrar
                  </Button>

                  <Button
                    type="submit"
                    disabled={isSubmitting || !deadlinesCheck.isValid}
                    className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 px-4 gap-2 shadow font-semibold"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    <span>Registrar Falecimento para Exclusão</span>
                  </Button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* =========================================================================
            PASSO 3: TELA FINAL DE ORIENTAÇÃO AO SOLICITANTE APÓS REGISTRO
            ========================================================================= */}
        {completedRequest && (
          <div className="p-6 space-y-6 text-xs bg-slate-50/50">
            {/* Banner de Sucesso */}
            <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-slate-50 p-6 shadow-sm">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
                  <Check className="h-7 w-7" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900">
                      Registro de Falecimento Concluído com Sucesso
                    </h3>
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]">
                      Exclusão do Quadro Pendente
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    A informação do falecimento do titular foi registrada sob o protocolo{' '}
                    <strong className="font-mono text-slate-800">{completedRequest.id}</strong>. A
                    retaguarda administrativa da associação foi notificada para proceder com a
                    devida baixa e exclusão do quadro associativo.
                  </p>
                </div>
              </div>
            </div>

            {/* Ação de Downloads dos 3 Formulários Originais */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Download className="h-4 w-4 text-teal-700" />
                    <span>Download dos Formulários Originais Icatu Seguros</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Baixe os 3 arquivos oficiais para preenchimento manual ou digital.
                  </p>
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
                  <span>Baixar Todos</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {ICATU_FORMULARIOS_ORIGINAIS.map((form) => (
                  <div
                    key={form.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <Badge className="bg-teal-100 text-teal-900 border-teal-300 text-[9px]">
                          {form.versaoData}
                        </Badge>
                      </div>
                      <h5 className="font-bold text-slate-900 text-xs mt-1.5">{form.titulo}</h5>
                      <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                        {form.descricao}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadForm(form.id)}
                      disabled={downloadingId === form.id || isDownloadingAll}
                      className="w-full text-xs h-8 gap-1 border-teal-500/40 text-teal-900 bg-white hover:bg-teal-50"
                    >
                      {downloadingId === form.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3 text-teal-700" />
                      )}
                      <span>Baixar PDF</span>
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            {/* Contato Direto com a Corretora */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                <Mail className="h-5 w-5 text-teal-700" />
                <span>Trâmite Direto com a Corretora Credenciada</span>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2">
                <p className="text-xs text-slate-700 leading-relaxed">
                  Conforme determinação da seguradora,{' '}
                  <strong>não há vínculo com a associação</strong> a partir do falecimento. Os
                  formulários e documentos são de responsabilidade exclusiva do solicitante, que
                  deve baixar os arquivos, terminar de preenchê-los, reconhecer firma na Declaração
                  de Herdeiros e encaminhar tudo diretamente à corretora:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-[10px] text-slate-500 uppercase font-semibold block">
                      Corretora Credenciada
                    </span>
                    <strong className="text-slate-900 text-sm">
                      {ICATU_CORRETORA_INFO.corretoraNome}
                    </strong>
                    <span className="text-xs text-slate-600 block mt-0.5">
                      Responsável: {ICATU_CORRETORA_INFO.responsavelNome}
                    </span>
                  </div>

                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-[10px] text-slate-500 uppercase font-semibold block">
                      E-mail de Contato Oficial
                    </span>
                    <a
                      href={`mailto:${ICATU_CORRETORA_INFO.email}?subject=Sinistro Auxílio Funeral - ${encodeURIComponent(member.nome)}`}
                      className="text-teal-800 font-mono font-bold text-xs hover:underline flex items-center gap-1 mt-1"
                    >
                      <Mail className="h-3.5 w-3.5 text-teal-700" />
                      {ICATU_CORRETORA_INFO.email}
                    </a>
                  </div>
                </div>
              </div>
            </div>

            {/* QUADRO INFORMATIVO DOS PROCEDIMENTOS */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                  <Info className="h-5 w-5 text-teal-700" />
                  <span>Quadro Informativo dos Procedimentos</span>
                </div>
                <Badge variant="outline" className="text-[10px] text-slate-500">
                  Passo a Passo ao Solicitante
                </Badge>
              </div>

              <div
                dangerouslySetInnerHTML={{
                  __html: ICATU_CORRETORA_INFO.quadroInformativoProcedimentosHtml,
                }}
              />
            </div>

            {/* Botão de Fechar */}
            <div className="border-t border-slate-200 pt-4 flex items-center justify-end">
              <Button
                type="button"
                onClick={onClose}
                className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 px-6 font-semibold"
              >
                Concluir e Fechar
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
