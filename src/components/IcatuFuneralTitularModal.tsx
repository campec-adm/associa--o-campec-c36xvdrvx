import React, { useState, useEffect } from 'react'
import {
  Member,
  Dependent,
  IcatuFormsData,
  IcatuHerdeiroItem,
  BenefitRequest,
} from '@/types/association'
import { getGrauParentescoLabel } from '@/lib/constants/dependents'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Printer,
  Loader2,
  Plus,
  Trash2,
  Download,
  Mail,
  Info,
  ShieldCheck,
  Check,
  ExternalLink,
  PhoneCall,
  UserCheck,
  ArrowRight,
  Clock,
  Phone,
  FileCheck,
  AlertCircle,
  FileDown,
} from 'lucide-react'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import {
  validateBenefitDeadlines,
  submitBenefitRequest,
  DeadlinesValidationResult,
} from '@/services/benefitRequests'
import { printIcatuDedicatedForms } from '@/lib/icatuPrintHelper'
import { downloadIcatuFormsPdf } from '@/lib/icatuPdfService'
import { useToast } from '@/hooks/use-toast'

export interface IcatuFuneralTitularModalProps {
  isOpen: boolean
  onClose: () => void
  member: Member
  dependents?: Dependent[]
  onSuccess?: (createdRequest: BenefitRequest) => void
}

/**
 * Constantes informativas dos procedimentos de sinistro Icatu Seguros.
 * Espaço estruturado para o "quadro informativo dos procedimentos" que o usuário
 * poderá complementar ou editar futuramente.
 */
export const ICATU_CORRETORA_INFO = {
  corretoraNome: 'Checkpoint Seguros',
  responsavelNome: 'Katya',
  email: 'katya.checkpointseguros@gmail.com',
  observacoes:
    'Os formulários preenchidos e assinados (com firma reconhecida quando cabível) e a documentação física/digital comprobatória devem ser encaminhados diretamente à corretora credenciada.',
  quadroInformativoProcedimentosHtml: `
    <div class="space-y-2 text-xs text-slate-700 leading-relaxed">
      <p><strong>1. Documentos Oficiais Preenchidos:</strong> Faça o download dos 3 formulários Icatu (Aviso de Sinistro, Declaração de Herdeiros Legais e Autorização de Pagamento PF) já pré-preenchidos pelo sistema com base no cadastro do associado.</p>
      <p><strong>2. Conferência e Assinaturas:</strong> O solicitante/herdeiro legal deve conferir todas as informações, complementar à mão eventuais dados faltantes e assinar cada um dos formulários. Reconheça firma em cartório caso exigido pela seguradora.</p>
      <p><strong>3. Documentos Obrigatórios a Anexar:</strong> Providencie cópia nítida do documento de identificação com foto do solicitante/beneficiário (RG/CNH), Certidão de Óbito do associado titular, certidão de casamento/declaração de união estável (se houver cônjuge) e comprovante dos dados bancários do recebedor.</p>
      <p><strong>4. Envio Direto à Corretora:</strong> Com os 3 formulários assinados e os documentos em mãos, entre em contato direto com a corretora credenciada através do e-mail <strong>katya.checkpointseguros@gmail.com</strong> para dar início ao processo de liquidação da cobertura do auxílio funeral.</p>
      <p><strong>5. Situação perante a Associação:</strong> A partir do registro do falecimento, não há mais vínculo associativo com a entidade e a retaguarda administrativa providenciará a baixa no quadro de associados.</p>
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
  // Etapa do modal: 'capa' (documento oficial em primeiro plano) ou 'formularios' (os 3 formulários Icatu)
  const [step, setStep] = useState<'capa' | 'formularios'>('capa')
  const [activeTab, setActiveTab] = useState<'sinistro' | 'herdeiros' | 'pagamento'>('sinistro')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)
  const [isPrinting, setIsPrinting] = useState(false)

  // Estado que controla se o registro de falecimento foi concluído (tela final de orientação)
  const [completedRequest, setCompletedRequest] = useState<BenefitRequest | null>(null)

  // Dispara a impressão física da Capa Oficial de Habilitação (isolada via printDedicatedHtml)
  const handlePrintCoverDocument = async () => {
    setIsPrinting(true)
    try {
      const { printDedicatedHtml } = await import('@/lib/printHelper')
      const todayFormatted = new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })
      const coverHtml = `
        <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.4; padding: 24px 32px; max-width: 794px; margin: 0 auto; box-sizing: border-box;">
          <div style="text-align: center; border-bottom: 3px double #0d9488; padding-bottom: 14px; margin-bottom: 16px;">
            <div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; color: #0d9488; margin-bottom: 4px;">SACCAMPEC &bull; Associação Beneficente dos Policiais Militares de São Paulo</div>
            <h1 style="font-size: 19px; font-weight: 800; color: #0f3a4d; margin: 4px 0; text-decoration: underline;">Habilitação para Auxílio Funeral Icatu Seguros</h1>
            <div style="margin-top: 8px; display: inline-block; background: #fef2f2; border: 1.5px solid #dc2626; color: #991b1b; padding: 6px 14px; border-radius: 6px; font-weight: 800; font-size: 13px;">
              Após dar entrada o prazo de pagamento até 60 dias úteis
            </div>
            <div style="margin-top: 8px; font-size: 12px; font-weight: bold; color: #0f172a;">
              Informações diretamente com a seguradora &bull; Telefone: 0800-285-3000 Icatu Seguros
            </div>
            <div style="margin-top: 4px; font-size: 11px; color: #475569;">
              Associado Titular: <strong>${member.nome}</strong> &bull; CPF: ${formatCpf(member.cpf)}
            </div>
          </div>

          <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; font-size: 11px;">
            <div style="font-weight: 800; color: #115e59; text-transform: uppercase; margin-bottom: 4px;">Regras do Benefício</div>
            <ol style="margin: 0; padding-left: 18px; line-height: 1.5;">
              <li>Tem direito ao benefício a pessoa que constar em cadastro como <strong>Beneficiário</strong>.</li>
              <li>Na ausência de beneficiário o Auxílio Funeral será dividido em: <strong>50% (cinquenta por cento) para a esposa</strong> e <strong>50% (cinquenta por cento) para os filhos</strong>, dividido em partes iguais.</li>
            </ol>
            <div style="margin-top: 6px; font-weight: bold; color: #0f3a4d;">
              OBS: O Benefício prescreve após 03 (três) anos a contar da data do falecimento do Titular.
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; font-size: 11px;">
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px;">
              <div style="font-weight: 800; color: #0f3a4d; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 6px;">
                DOCUMENTOS DO ASSOCIADO FALECIDO: CÓPIA SIMPLES
              </div>
              <ol style="margin: 0; padding-left: 18px; line-height: 1.55;">
                <li>Certidão de óbito</li>
                <li>Cópia da Certidão de casamento atualizada com averbação do óbito do segurado</li>
                <li>RG ou Carteira Funcional e CPF</li>
                <li>Boletim de Ocorrência (Se houver).</li>
              </ol>
            </div>

            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px;">
              <div style="font-weight: 800; color: #0f3a4d; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 6px;">
                DOCUMENTOS DOS BENEFICIÁRIOS: CÓPIA SIMPLES
              </div>
              <ol style="margin: 0; padding-left: 18px; line-height: 1.55;">
                <li>Formulário de Autorização de Pagamento de Indenização (Icatu Seguros) devidamente preenchido e Assinado pelo(s) beneficiário(s) – Preenchimento Individual</li>
                <li>Formulário de Aviso de Sinistro</li>
                <li>Declaração de herdeiros legais preenchido com os dados de todos os herdeiros do segurado e assinado somente por 1 (um), com reconhecimento de firma em cartório. <em>(São herdeiros por força de Lei: descendentes, ascendentes, cônjuge, companheiros e colaterais até o quarto grau)</em></li>
                <li>RG, CPF e Comprovante de Endereço</li>
              </ol>
              <div style="margin-top: 6px; padding: 4px 8px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 4px; font-weight: 800; color: #92400e; font-size: 10.5px;">
                OBS: Somente a declaração de herdeiros deverá ter firma reconhecida em cartório.
              </div>
            </div>
          </div>

          <div style="background: #f1f5f9; border: 1.5px dashed #0d9488; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; font-size: 11px;">
            <div style="font-weight: 800; color: #0f3a4d; margin-bottom: 4px;">Orientações de Entrega da Documentação</div>
            <p style="margin: 0 0 4px; line-height: 1.45;">
              A documentação deverá ser entregue digitalizada, por e-mail ou por carta registrada <strong>Diretamente para a corretora Check Point (katya.checkpointseguros@gmail.com)</strong>.
            </p>
            <p style="margin: 0; font-weight: bold; color: #991b1b;">
              OBS: O Processo somente será analisado com toda documentação exigida entregue.
            </p>
          </div>

          <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px; margin-bottom: 24px; font-size: 10.5px; line-height: 1.5; text-align: justify;">
            <div style="font-weight: 800; color: #0f172a; margin-bottom: 4px; text-transform: uppercase;">Declaração de Ciência — SPPREV e CAIXA BENEFICENTE</div>
            Declaro estar ciente que o presente processo é exclusivo para o <strong>Auxilio Funeral Icatu</strong> e que as demais providências junto a SPPREV e CAIXA BENEFICENTE deverão ser tomados diretamente nos respectivos órgãos, no prazo de 60 (sessenta) dias a contar da data do falecimento do titular, sob pena de perda de direitos aos atrasados conforme Lei nº 1013, de 06Jul2007.
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-top: 24px; font-size: 11px;">
            <div style="text-align: center;">
              <div style="border-top: 1px solid #0f172a; margin-top: 36px; padding-top: 4px; font-weight: bold;">
                ASSINATURA DO REQUERENTE
              </div>
            </div>
            <div>
              <div style="border-bottom: 1px solid #0f172a; padding-bottom: 2px; margin-bottom: 8px;">
                São Paulo, <strong>${todayFormatted}</strong>
              </div>
              <div style="border-bottom: 1px solid #0f172a; padding-bottom: 2px; margin-bottom: 8px;">
                Telefone para contato: _____________________________
              </div>
              <div style="border-bottom: 1px solid #0f172a; padding-bottom: 2px;">
                Protocolo: <strong>PREVIA-${member.cpf || 'TITULAR'}</strong>
              </div>
            </div>
          </div>

          <div style="text-align: center; margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; font-size: 11px; font-weight: bold; color: #0f3a4d;">
            Atendemos de segunda a sexta das 8h30 às 17h.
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
      setIsPrinting(false)
    }
  }

  // Auditoria de Carência e Prescrição
  const [dataFalecimento, setDataFalecimento] = useState<string>(
    new Date().toISOString().split('T')[0],
  )
  const [deadlinesCheck, setDeadlinesCheck] = useState<DeadlinesValidationResult>(() =>
    validateBenefitDeadlines(
      'funeral_titular',
      member.adesao,
      new Date().toISOString().split('T')[0],
    ),
  )

  // Formulário 1: Aviso de Sinistro
  const [sinistroCobertura, setSinistroCobertura] = useState('Morte Natural')
  const [solicitanteTipo, setSolicitanteTipo] = useState('Beneficiário')
  const [solicitanteNome, setSolicitanteNome] = useState('')
  const [solicitanteCpf, setSolicitanteCpf] = useState('')
  const [solicitanteTelefone, setSolicitanteTelefone] = useState('')
  const [solicitanteCelular, setSolicitanteCelular] = useState('')
  const [solicitanteEmail, setSolicitanteEmail] = useState('')
  const [solicitanteParentesco, setSolicitanteParentesco] = useState('Filho(a)')
  const [descricaoOcorrencia, setDescricaoOcorrencia] = useState(
    'Falecimento do associado titular e acionamento dos procedimentos do auxílio funeral junto à corretora Icatu.',
  )
  const [houveIntervencaoPolicial, setHouveIntervencaoPolicial] = useState(false)
  const [intervencaoTipo, setIntervencaoTipo] = useState('')
  const [houveInqueritoPolicial, setHouveInqueritoPolicial] = useState(false)
  const [inqueritoDelegacia, setInqueritoDelegacia] = useState('')

  // Solicitante / Representante legal adicional
  const [responsavelNome, setResponsavelNome] = useState('')
  const [responsavelCpf, setResponsavelCpf] = useState('')
  const [responsavelEmail, setResponsavelEmail] = useState('')
  const [responsavelTelefone, setResponsavelTelefone] = useState('')
  const [responsavelParentesco, setResponsavelParentesco] = useState('')
  const [localCidade, setLocalCidade] = useState('São Paulo - SP')
  const [dataAssinatura, setDataAssinatura] = useState<string>(
    new Date().toISOString().split('T')[0],
  )

  // Formulário 2: Declaração de Herdeiros Legais
  const [herdeirosRamo, setHerdeirosRamo] = useState<'Vida' | 'Previdência'>('Vida')
  const [estadoCivil, setEstadoCivil] = useState('Casado(a)')
  const [deixouCompanheiro, setDeixouCompanheiro] = useState(false)
  const [dataInicioUniao, setDataInicioUniao] = useState('')
  const [nomeConjugeCompanheiro, setNomeConjugeCompanheiro] = useState('')
  const [deixouBensParticulares, setDeixouBensParticulares] = useState(false)
  const [deixouFilhos, setDeixouFilhos] = useState(false)
  const [quantidadeFilhos, setQuantidadeFilhos] = useState('1')
  const [deixouMaeViva, setDeixouMaeViva] = useState(false)
  const [deixouPaiVivo, setDeixouPaiVivo] = useState(false)
  const [herdeirosLista, setHerdeirosLista] = useState<IcatuHerdeiroItem[]>([])

  // Formulário 3: Autorização de Pagamento PF
  const [liberarReservaCertificados, setLiberarReservaCertificados] = useState(
    'Auxílio Funeral Titular SACCAMPEC',
  )
  const [beneficiarioNome, setBeneficiarioNome] = useState('')
  const [beneficiarioDataNasc, setBeneficiarioDataNasc] = useState('')
  const [beneficiarioNacionalidade, setBeneficiarioNacionalidade] = useState('Brasileira')
  const [beneficiarioResidenteBrasil, setBeneficiarioResidenteBrasil] = useState(true)
  const [beneficiarioEmail, setBeneficiarioEmail] = useState('')
  const [beneficiarioAfinidade, setBeneficiarioAfinidade] = useState('Herdeiro')
  const [pagamentoEndereco, setPagamentoEndereco] = useState(member.endereco || '')
  const [pagamentoNumero, setPagamentoNumero] = useState(member.numero || '')
  const [pagamentoComplemento, setPagamentoComplemento] = useState(member.compl || '')
  const [pagamentoBairro, setPagamentoBairro] = useState(member.bairro || '')
  const [pagamentoCidade, setPagamentoCidade] = useState(member.cidade || 'São Paulo')
  const [pagamentoUf, setPagamentoUf] = useState(member.estado || 'SP')
  const [pagamentoCep, setPagamentoCep] = useState(member.cep || '')
  const [pagamentoTelefone, setPagamentoTelefone] = useState(member.telefone || '')
  const [pagamentoCelular, setPagamentoCelular] = useState(member.telefone || '')

  // Dados Bancários
  const [bancoNumeroNome, setBancoNumeroNome] = useState(member.banco || '')
  const [agenciaDigito, setAgenciaDigito] = useState(member.agencia || '')
  const [contaNumeroDv, setContaNumeroDv] = useState(
    member.conta ? `${member.conta}${member.dgconta ? `-${member.dgconta}` : ''}` : '',
  )
  const [tipoConta, setTipoConta] = useState<'corrente' | 'poupanca'>('corrente')

  // Efeito para reavaliar carência e prescrição ao alterar a data de falecimento
  useEffect(() => {
    const res = validateBenefitDeadlines('funeral_titular', member.adesao, dataFalecimento)
    setDeadlinesCheck(res)
  }, [dataFalecimento, member.adesao])

  // Pré-preenchimento ao abrir o modal com base no associado e seus dependentes
  useEffect(() => {
    if (isOpen && member) {
      // Sempre abre em PRIMEIRO PLANO com a Capa Oficial de Habilitação
      setStep('capa')
      setCompletedRequest(null)
      // Pré-carrega herdeiros a partir dos dependentes cadastrados do titular
      const initialHerdeiros: IcatuHerdeiroItem[] = dependents.map((d) => ({
        nome: d.nome || '',
        parentesco: d.grau_parentesco ? getGrauParentescoLabel(d.grau_parentesco) : 'Dependente',
        dataNascimento: '',
      }))
      setHerdeirosLista(initialHerdeiros)

      // Se tiver dependente cadastrado, pré-seleciona como solicitante padrão
      if (initialHerdeiros.length > 0) {
        setSolicitanteNome(initialHerdeiros[0].nome)
        setBeneficiarioNome(initialHerdeiros[0].nome)
      } else {
        setSolicitanteNome('')
        setBeneficiarioNome('')
      }

      setPagamentoEndereco(member.endereco || '')
      setPagamentoNumero(member.numero || '')
      setPagamentoComplemento(member.compl || '')
      setPagamentoBairro(member.bairro || '')
      setPagamentoCidade(member.cidade || 'São Paulo')
      setPagamentoUf(member.estado || 'SP')
      setPagamentoCep(member.cep || '')
      setPagamentoTelefone(member.telefone || '')
      setPagamentoCelular(member.telefone || '')

      setBancoNumeroNome(member.banco || '')
      setAgenciaDigito(
        member.agencia ? `${member.agencia}${member.dgagen ? `-${member.dgagen}` : ''}` : '',
      )
      setContaNumeroDv(
        member.conta ? `${member.conta}${member.dgconta ? `-${member.dgconta}` : ''}` : '',
      )
    }
  }, [isOpen, member, dependents])

  // Helper para adicionar linha de herdeiro
  const handleAddHerdeiro = () => {
    setHerdeirosLista((prev) => [...prev, { nome: '', parentesco: 'Filho(a)', dataNascimento: '' }])
  }

  // Helper para remover linha de herdeiro
  const handleRemoveHerdeiro = (index: number) => {
    setHerdeirosLista((prev) => prev.filter((_, i) => i !== index))
  }

  // Helper para atualizar linha de herdeiro
  const handleUpdateHerdeiro = (index: number, field: keyof IcatuHerdeiroItem, val: string) => {
    setHerdeirosLista((prev) => {
      const copy = [...prev]
      copy[index] = { ...copy[index], [field]: val }
      return copy
    })
  }

  // Prepara payload estruturado dos 3 formulários Icatu
  const buildIcatuPayload = (): IcatuFormsData => ({
    sinistro: {
      cobertura: sinistroCobertura,
      solicitanteTipo,
      solicitanteNome,
      solicitanteCpf: normalizeCpf(solicitanteCpf),
      solicitanteTelefone,
      solicitanteCelular,
      solicitanteEmail,
      solicitanteParentesco,
      dataOcorrencia: dataFalecimento,
      descricaoOcorrencia,
      houveIntervencaoPolicial,
      intervencaoTipo,
      houveInqueritoPolicial,
      inqueritoDelegacia,
      responsavelNome,
      responsavelCpf: normalizeCpf(responsavelCpf),
      responsavelEmail,
      responsavelTelefone,
      responsavelParentesco,
      local: localCidade,
      dataAssinatura,
    },
    herdeiros: {
      ramo: herdeirosRamo,
      estadoCivil,
      deixouCompanheiro,
      dataInicioUniao,
      nomeConjugeCompanheiro,
      deixouBensParticulares,
      deixouFilhos,
      quantidadeFilhos,
      deixouMaeViva,
      deixouPaiVivo,
      herdeiros: herdeirosLista,
      responsavelNome: responsavelNome || solicitanteNome,
      responsavelCpf: normalizeCpf(responsavelCpf || solicitanteCpf),
      responsavelTelefone: responsavelTelefone || solicitanteTelefone,
      responsavelEmail: responsavelEmail || solicitanteEmail,
      responsavelParentesco: responsavelParentesco || 'Solicitante / Herdeiro',
      local: localCidade,
      dataAssinatura,
    },
    pagamento: {
      ramo: herdeirosRamo,
      liberarReservaCertificados,
      beneficiarioNome: beneficiarioNome || solicitanteNome,
      beneficiarioDataNasc,
      beneficiarioNacionalidade,
      beneficiarioResidenteBrasil,
      beneficiarioEmail: beneficiarioEmail || solicitanteEmail,
      beneficiarioAfinidade,
      endereco: pagamentoEndereco,
      numero: pagamentoNumero,
      complemento: pagamentoComplemento,
      bairro: pagamentoBairro,
      cidade: pagamentoCidade,
      uf: pagamentoUf,
      cep: pagamentoCep,
      telefone: pagamentoTelefone,
      celular: pagamentoCelular,
      bancoNumeroNome,
      agenciaDigito,
      contaNumeroDv,
      tipoConta,
      responsavelNome,
      responsavelCpf: normalizeCpf(responsavelCpf),
      responsavelTelefone,
      responsavelEmail,
      responsavelParentesco,
      local: localCidade,
      dataAssinatura,
    },
  })

  // Prepara o objeto BenefitRequest temporário ou concluído para renderização dos formulários
  const getBenefitRequestForForms = (): BenefitRequest => ({
    id: completedRequest ? completedRequest.id : 'PREVIA-' + (member.cpf || 'TITULAR'),
    tipo: 'funeral_titular',
    status: completedRequest ? completedRequest.status : 'registrado_falecimento',
    member: member.id,
    member_cpf: member.cpf,
    member_nome: member.nome,
    member_adesao: member.adesao,
    member_dtanasc: member.dtanasc,
    member_telefone: member.telefone,
    member_email: member.email,
    member_endereco: member.endereco,
    data_fato: dataFalecimento,
    data_falecimento: dataFalecimento,
    banco: bancoNumeroNome,
    agencia: agenciaDigito,
    conta: contaNumeroDv,
    descricao_fato: descricaoOcorrencia,
    icatu_dados_json: buildIcatuPayload(),
    created: completedRequest ? completedRequest.created : new Date().toISOString(),
    updated: completedRequest ? completedRequest.updated : new Date().toISOString(),
  })

  // Dispara o DOWNLOAD REAL DIRETO do PDF com as 3 páginas pré-preenchidas (sem marca d'água)
  const handleDownloadDirectPdf = async () => {
    setIsDownloadingPdf(true)
    try {
      const req = getBenefitRequestForForms()
      const { fileName } = await downloadIcatuFormsPdf(req)
      toast({
        title: 'Download Iniciado com Sucesso!',
        description: `O arquivo ${fileName} foi salvo no seu dispositivo. Você já pode abri-lo ou transferi-lo para preencher e assinar.`,
      })
    } catch (downloadErr) {
      console.error(downloadErr)
      toast({
        title: 'Erro no Download do PDF',
        description:
          'Não foi possível gerar o arquivo PDF. Tente novamente ou use a opção Imprimir.',
        variant: 'destructive',
      })
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  // Dispara a janela de impressão física nativa (para quem desejar imprimir direto na impressora)
  const handlePrintPhysicalForms = async () => {
    setIsPrinting(true)
    try {
      const req = getBenefitRequestForForms()
      await printIcatuDedicatedForms(req)
    } catch (printErr) {
      console.error(printErr)
      toast({
        title: 'Erro ao abrir impressão',
        description: 'Não foi possível renderizar a impressão dos formulários Icatu.',
        variant: 'destructive',
      })
    } finally {
      setIsPrinting(false)
    }
  }

  // Concluir e registrar o falecimento do associado
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // 1. Validar prazos estatutários
    if (!deadlinesCheck.isValid) {
      toast({
        title: 'Bloqueio de Prazos Estatutários',
        description: deadlinesCheck.errors.join(' | '),
        variant: 'destructive',
      })
      return
    }

    // 2. Validar preenchimento dos campos obrigatórios do solicitante/informante
    if (!solicitanteNome.trim()) {
      toast({
        title: 'Campo Obrigatório',
        description: 'Informe o Nome Completo do Informante/Solicitante no Aviso de Sinistro.',
        variant: 'destructive',
      })
      setActiveTab('sinistro')
      return
    }

    const cleanSolCpf = normalizeCpf(solicitanteCpf)
    if (!cleanSolCpf || cleanSolCpf.length < 11 || !isValidCpf(cleanSolCpf)) {
      toast({
        title: 'CPF do Solicitante Inválido',
        description: 'Informe um CPF válido com 11 dígitos para o Solicitante/Informante.',
        variant: 'destructive',
      })
      setActiveTab('sinistro')
      return
    }

    if (!solicitanteTelefone.trim() && !solicitanteCelular.trim() && !solicitanteEmail.trim()) {
      toast({
        title: 'Contato do Solicitante Obrigatório',
        description: 'Informe ao menos um telefone, celular ou e-mail de contato do informante.',
        variant: 'destructive',
      })
      setActiveTab('sinistro')
      return
    }

    setIsSubmitting(true)
    try {
      const icatuData = buildIcatuPayload()

      // Parse agência / conta simples
      let ag = agenciaDigito.trim()
      let ct = contaNumeroDv.trim()
      let dg = ''
      if (ct.includes('-')) {
        const parts = ct.split('-')
        ct = parts[0]
        dg = parts[1] || ''
      }

      // Gravação simplificada: apenas o registro do falecimento e os dados informados,
      // com status "registrado_falecimento" (exclusão do quadro pendente), SEM arquivamento
      // de arquivos na pasta do associado e SEM envio de e-mail para a corretora.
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
        banco: bancoNumeroNome,
        agencia: ag,
        conta: ct,
        dgconta: dg,
        data_fato: dataFalecimento,
        data_falecimento: dataFalecimento,
        descricao_fato: descricaoOcorrencia,
        icatu_dados_json: icatuData as unknown as Record<string, unknown>,
        solicitado_por: solicitanteNome.trim(),
      })

      setCompletedRequest(created)

      toast({
        title: 'Falecimento Registrado com Sucesso!',
        description:
          'Informação gravada para a retaguarda administrativa providenciar a exclusão do quadro. Baixe agora os formulários pré-preenchidos para seguir com a corretora.',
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
        {/* Cabeçalho Institucional SACCAMPEC + ICATU */}
        <div className="bg-gradient-to-r from-[#0F3A4D] to-[#134e4a] text-white p-6 sticky top-0 z-20 shadow-md">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 backdrop-blur-sm border border-white/20 text-white">
                <FileText className="h-6 w-6 text-teal-300" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase font-bold tracking-wider bg-teal-500/20 text-teal-200 px-2 py-0.5 rounded border border-teal-400/30">
                    Icatu Seguros &bull; Auxílio Funeral Titular
                  </span>
                  <span className="text-xs text-teal-100/80 font-mono">
                    CPF: {formatCpf(member.cpf)}
                  </span>
                  {step === 'capa' && (
                    <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-400/30 text-[10px]">
                      Documento Oficial de Capa
                    </Badge>
                  )}
                  {step === 'formularios' && (
                    <Badge className="bg-amber-500/20 text-amber-200 border-amber-400/30 text-[10px]">
                      Preenchimento dos Formulários
                    </Badge>
                  )}
                </div>
                <DialogTitle className="text-lg font-bold text-white mt-0.5">
                  {step === 'capa'
                    ? 'Habilitação para Auxílio Funeral Icatu Seguros'
                    : 'Auxílio Funeral do Titular — Formulários Icatu & Comunicado'}
                </DialogTitle>
                <DialogDescription className="text-xs text-teal-100">
                  {step === 'capa'
                    ? 'Orientações oficiais, documentos exigidos, regras do benefício e trâmite com a corretora'
                    : 'Pré-preenchimento dos 3 formulários Icatu e registro do falecimento'}{' '}
                  &bull; Associado: <strong className="text-white">{member.nome}</strong>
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
                    disabled={isPrinting}
                    className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-9 gap-1.5 shadow-sm"
                    title="Imprimir documento oficial de habilitação"
                  >
                    {isPrinting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5 text-teal-200" />
                    )}
                    <span className="hidden sm:inline">Imprimir Capa</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={() => setStep('formularios')}
                    className="bg-teal-500 hover:bg-teal-600 text-[#0F3A4D] font-bold text-xs h-9 gap-1.5 shadow-md"
                  >
                    <span>Prosseguir para os Formulários</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setStep('capa')}
                    className="text-teal-200 hover:text-white hover:bg-white/10 text-xs h-9"
                  >
                    &larr; Voltar à Capa
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handlePrintPhysicalForms}
                    disabled={isPrinting || isDownloadingPdf}
                    className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-9 gap-1.5 shadow-sm"
                    title="Abrir caixa de impressão dos 3 formulários"
                  >
                    {isPrinting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5 text-teal-200" />
                    )}
                    <span className="hidden sm:inline">Imprimir</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadDirectPdf}
                    disabled={isDownloadingPdf || isPrinting}
                    className="bg-teal-500/30 hover:bg-teal-500/40 text-white border-teal-300/40 text-xs h-9 gap-1.5 shadow-sm font-semibold"
                  >
                    {isDownloadingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-teal-300" />
                    )}
                    <span>Baixar Formulários (PDF)</span>
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* ETAPA 1: DOCUMENTO OFICIAL DE CAPA EM PRIMEIRO PLANO (REPRODUÇÃO FIEL DO PDF ICATU) */}
        {step === 'capa' && !completedRequest && (
          <div className="p-6 space-y-6 text-xs bg-slate-50/50">
            {/* DOCUMENTO ESTILO FOLHA OFICIAL A4 */}
            <div className="rounded-2xl border-2 border-slate-300 bg-white p-6 sm:p-8 shadow-md space-y-6">
              {/* TÍTULO E DESTAQUES OFICIAIS */}
              <div className="text-center border-b-2 border-slate-200 pb-5 space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full bg-teal-50 border border-teal-200 px-3 py-1 text-[11px] font-bold text-teal-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  <span>SACCAMPEC &bull; Documento Oficial de Instrução</span>
                </div>

                <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight uppercase underline decoration-teal-700 decoration-2 underline-offset-4">
                  Habilitação para Auxílio Funeral Icatu Seguros
                </h2>

                {/* Banner de destaque: Prazo 60 dias úteis */}
                <div className="inline-block rounded-xl border-2 border-red-300 bg-red-50 px-5 py-2.5 text-center shadow-xs">
                  <div className="flex items-center justify-center gap-2 text-red-900 font-extrabold text-sm sm:text-base">
                    <Clock className="h-5 w-5 text-red-700 shrink-0" />
                    <span className="underline uppercase tracking-wide">
                      Após dar entrada o prazo de pagamento até 60 dias úteis
                    </span>
                  </div>
                </div>

                {/* Contato oficial com a Seguradora */}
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
                      devidamente preenchido e Assinado pelo(s) beneficiário(s) – Preenchimento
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
                      ;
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

              {/* DECLARAÇÃO DE CIÊNCIA SPPREV / CAIXA BENEFICENTE */}
              <div className="rounded-xl border border-slate-300 bg-white p-4 space-y-2 text-justify">
                <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block">
                  Declaração de Ciência e Prazos Legais
                </span>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Declaro estar ciente que o presente processo é exclusivo para o{' '}
                  <strong>Auxilio Funeral Icatu</strong> e que as demais providências junto a{' '}
                  <strong>SPPREV</strong> e <strong>CAIXA BENEFICENTE</strong> deverão ser tomados
                  diretamente nos respectivos órgãos, no prazo de{' '}
                  <strong>60 (sessenta) dias</strong> a contar da data do falecimento do titular,
                  sob pena de perda de direitos aos atrasados conforme{' '}
                  <strong>Lei nº 1013, de 06Jul2007</strong>.
                </p>
              </div>

              {/* CAMPOS OFICIAIS DE ASSINATURA E PROTOCOLO DO MODELO */}
              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-4 text-center">
                  <div className="pt-8 border-t border-slate-900 font-bold text-xs text-slate-900">
                    ASSINATURA DO REQUERENTE
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Assinatura do beneficiário/solicitante ao protocolar perante a corretora
                  </p>
                </div>

                <div className="space-y-2 text-xs text-slate-700">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Data:</span>
                    <span className="font-mono">
                      São Paulo,{' '}
                      {new Date().toLocaleDateString('pt-BR', {
                        day: '2-digit',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Telefone para contato:</span>
                    <span className="font-mono text-slate-900">
                      {member.telefone || '______________________________________'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Protocolo Referência:</span>
                    <span className="font-mono font-bold text-slate-900">
                      PREVIA-{member.cpf ? formatCpf(member.cpf) : 'TITULAR'}
                    </span>
                  </div>
                  <div className="pt-2 text-[11px] font-bold text-[#0F3A4D]">
                    Atendemos de segunda a sexta das 8h30 às 17h.
                  </div>
                </div>
              </div>
            </div>

            {/* AVISO DO FLUXO: NENHUM ARQUIVO ARQUIVADO PELA ASSOCIAÇÃO */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 flex items-start gap-3">
              <Info className="h-5 w-5 text-teal-800 shrink-0 mt-0.5" />
              <div className="space-y-1 text-slate-700 text-xs">
                <strong className="text-teal-950 font-bold block">Como funciona este fluxo:</strong>
                <p className="leading-relaxed">
                  A capa acima contém todas as informações oficiais da seguradora Icatu. Nenhum
                  documento físico ou arquivo digital é arquivado pela associação — ao prosseguir,
                  você acessará os 3 formulários Icatu já pré-preenchidos com os dados cadastrais do
                  associado, prontos para download em PDF ou impressão direta, e poderá registrar o
                  falecimento para que a retaguarda dê a baixa no quadro de associados.
                </p>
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
                  disabled={isPrinting}
                  className="text-xs h-9 gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
                  title="Imprimir capa do documento"
                >
                  {isPrinting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5 text-slate-600" />
                  )}
                  <span>Imprimir Capa</span>
                </Button>

                <Button
                  type="button"
                  onClick={() => setStep('formularios')}
                  className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 px-4 gap-2 shadow font-semibold"
                >
                  <span>Prosseguir para os Formulários</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* SE O FLUXO FOI CONCLUÍDO COM SUCESSO: EXIBE A TELA FINAL DE ORIENTAÇÃO AO SOLICITANTE */}
        {completedRequest ? (
          <div className="p-6 space-y-6 text-xs">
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
                    devida exclusão do quadro associativo.
                  </p>
                </div>
              </div>
            </div>

            {/* Ação Principal: Baixar os 3 Formulários Prontos */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-bold text-teal-950 flex items-center gap-2">
                  <Download className="h-4 w-4 text-teal-700" />
                  Baixar os 3 Formulários Icatu Pré-Preenchidos
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  Download direto no seu celular ou computador do PDF A4 único com 3 páginas (Aviso
                  de Sinistro, Declaração de Herdeiros e Autorização de Pagamento PF) sem marca
                  d&apos;água.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePrintPhysicalForms}
                  disabled={isPrinting || isDownloadingPdf}
                  className="text-xs h-10 px-3 gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-100 flex-1 sm:flex-initial"
                >
                  {isPrinting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="h-4 w-4 text-slate-600" />
                  )}
                  <span>Imprimir</span>
                </Button>

                <Button
                  type="button"
                  onClick={handleDownloadDirectPdf}
                  disabled={isDownloadingPdf || isPrinting}
                  className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-10 px-4 gap-2 shadow flex-1 sm:flex-initial font-semibold"
                >
                  {isDownloadingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>Baixar Formulários (PDF)</span>
                </Button>
              </div>
            </div>

            {/* Quadro de Contato Direto com a Corretora */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                <Mail className="h-5 w-5 text-teal-700" />
                <span>Trâmite Direto com a Corretora Credenciada</span>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2">
                <p className="text-xs text-slate-700">
                  Conforme determinação estatutária,{' '}
                  <strong>não há mais vínculo associativo</strong> com a associação a partir do
                  falecimento. Os formulários e documentos são de responsabilidade exclusiva do
                  solicitante/beneficiário, que deve tratar diretamente com a corretora responsável
                  pela Icatu Seguros:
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

            {/* QUADRO INFORMATIVO DOS PROCEDIMENTOS (Estrutura pronta para expansão futura) */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                  <Info className="h-5 w-5 text-teal-700" />
                  <span>Quadro Informativo dos Procedimentos</span>
                </div>
                <Badge variant="outline" className="text-[10px] text-slate-500">
                  Orientações ao Requerente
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
                className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 px-6"
              >
                Concluir e Fechar
              </Button>
            </div>
          </div>
        ) : (
          step === 'formularios' && (
            /* FORMULÁRIO DE PREENCHIMENTO E AUDITORIA */
            <form onSubmit={handleSubmit} className="p-6 space-y-6 text-xs">
              {/* QUADRO DE AUDITORIA DE PRAZOS EM TEMPO REAL */}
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
                      <h4 className="font-bold text-sm">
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

              {/* AVISO DE REGRA DE NEGÓCIO: NÃO SALVAMOS ARQUIVOS */}
              <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 flex items-start gap-3">
                <Info className="h-5 w-5 text-teal-800 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-teal-950">
                  <span className="font-bold text-xs">Aviso importante sobre este fluxo:</span>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    O sistema registrará a informação do falecimento para a{' '}
                    <strong>exclusão do associado do quadro</strong> e gerará os formulários Icatu
                    já preenchidos. Documentos físicos/digitais e formulários assinados são de{' '}
                    <strong>responsabilidade exclusiva do solicitante</strong> e devem ser tratados
                    diretamente com a corretora (
                    <strong className="font-mono text-slate-800">
                      katya.checkpointseguros@gmail.com
                    </strong>
                    ), sem arquivamento no sistema.
                  </p>
                </div>
              </div>

              {/* DADOS BÁSICOS DO SINISTRO / DATA FALECIMENTO */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Data do Falecimento / Sinistro *
                  </Label>
                  <Input
                    type="date"
                    required
                    value={dataFalecimento}
                    onChange={(e) => setDataFalecimento(e.target.value)}
                    className="mt-1 h-9 text-xs bg-white"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    Data base para apuração do sinistro e carência
                  </p>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700">
                    Local e Data Assinatura dos Formulários
                  </Label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      value={localCidade}
                      onChange={(e) => setLocalCidade(e.target.value)}
                      placeholder="São Paulo - SP"
                      className="h-9 text-xs bg-white flex-1"
                    />
                    <Input
                      type="date"
                      value={dataAssinatura}
                      onChange={(e) => setDataAssinatura(e.target.value)}
                      className="h-9 text-xs bg-white w-32"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Cidade e data impressas nos formulários Icatu
                  </p>
                </div>
              </div>

              {/* ABAS DOS 3 FORMULÁRIOS ICATU */}
              <Tabs
                value={activeTab}
                onValueChange={(v) => setActiveTab(v as 'sinistro' | 'herdeiros' | 'pagamento')}
                className="w-full space-y-4"
              >
                <TabsList className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl h-auto">
                  <TabsTrigger
                    value="sinistro"
                    className="text-xs font-semibold py-2.5 data-[state=active]:bg-white data-[state=active]:text-teal-900"
                  >
                    1. Aviso de Sinistro
                  </TabsTrigger>
                  <TabsTrigger
                    value="herdeiros"
                    className="text-xs font-semibold py-2.5 data-[state=active]:bg-white data-[state=active]:text-teal-900"
                  >
                    2. Declaração Herdeiros
                  </TabsTrigger>
                  <TabsTrigger
                    value="pagamento"
                    className="text-xs font-semibold py-2.5 data-[state=active]:bg-white data-[state=active]:text-teal-900"
                  >
                    3. Autorização Pagamento
                  </TabsTrigger>
                </TabsList>

                {/* ABA 1: AVISO DE SINISTRO (ICATU_Aviso_de_Sinistro_v4) */}
                <TabsContent
                  value="sinistro"
                  className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="border-b border-slate-100 pb-2">
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Formulário 1: Aviso de Sinistro (Icatu Seguros V4)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Preenchimento com dados do titular falecido, qualificação do
                      solicitante/informante e circunstâncias do fato.
                    </p>
                  </div>

                  {/* Dados do titular pré-preenchidos */}
                  <div className="rounded-lg bg-teal-50/50 border border-teal-100 p-3.5 space-y-2">
                    <span className="font-bold text-teal-900 text-[11px] uppercase tracking-wide block">
                      Dados do Participante / Segurado (Pré-preenchidos pelo sistema)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="text-slate-500 block text-[10px]">Nome Completo:</span>
                        <strong className="text-slate-900">{member.nome}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">CPF:</span>
                        <strong className="font-mono text-slate-900">
                          {formatCpf(member.cpf)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">
                          Data de Nascimento:
                        </span>
                        <span>
                          {member.dtanasc
                            ? new Date(member.dtanasc + 'T00:00:00').toLocaleDateString('pt-BR')
                            : 'Não cadastrada'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Cobertura Acionada */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-semibold">Cobertura Acionada (Icatu)</Label>
                      <Select value={sinistroCobertura} onValueChange={setSinistroCobertura}>
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Morte Natural">Morte Natural (Titular)</SelectItem>
                          <SelectItem value="Morte Acidental">Morte Acidental (Titular)</SelectItem>
                          <SelectItem value="Morte Natural do Cônjuge">
                            Morte Natural do Cônjuge
                          </SelectItem>
                          <SelectItem value="Morte Acidental do Cônjuge">
                            Morte Acidental do Cônjuge
                          </SelectItem>
                          <SelectItem value="Outras">Outras Coberturas</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Qualificação do Solicitante</Label>
                      <Select value={solicitanteTipo} onValueChange={setSolicitanteTipo}>
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Beneficiário">Beneficiário / Herdeiro</SelectItem>
                          <SelectItem value="Procurador">Procurador (com procuração)</SelectItem>
                          <SelectItem value="Curador">Curador (com curatela)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Dados do Solicitante / Informante */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <h4 className="font-bold text-slate-800 text-xs">
                      Dados do Solicitante / Informante do Falecimento
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <Label className="text-xs font-semibold">
                          Nome Completo do Solicitante *
                        </Label>
                        <Input
                          required
                          value={solicitanteNome}
                          onChange={(e) => setSolicitanteNome(e.target.value)}
                          placeholder="Ex: Maria dos Santos"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">CPF do Solicitante *</Label>
                        <Input
                          required
                          value={formatCpf(solicitanteCpf)}
                          onChange={(e) =>
                            setSolicitanteCpf(normalizeCpf(e.target.value).slice(0, 11))
                          }
                          placeholder="000.000.000-00"
                          className="mt-1 h-9 text-xs font-mono"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">Parentesco com o Titular</Label>
                        <Input
                          value={solicitanteParentesco}
                          onChange={(e) => setSolicitanteParentesco(e.target.value)}
                          placeholder="Ex: Filho(a), Cônjuge, Pai, Mãe"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <Label className="text-xs font-semibold">Telefone</Label>
                        <Input
                          value={solicitanteTelefone}
                          onChange={(e) => setSolicitanteTelefone(e.target.value)}
                          placeholder="(11) 3333-0000"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">Celular</Label>
                        <Input
                          value={solicitanteCelular}
                          onChange={(e) => setSolicitanteCelular(e.target.value)}
                          placeholder="(11) 99999-0000"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">E-mail</Label>
                        <Input
                          type="email"
                          value={solicitanteEmail}
                          onChange={(e) => setSolicitanteEmail(e.target.value)}
                          placeholder="solicitante@email.com"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Dados do Sinistro / Descrição */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <Label className="text-xs font-semibold">
                      Descrição legível de como ocorreu o sinistro e providências tomadas
                    </Label>
                    <Textarea
                      rows={3}
                      value={descricaoOcorrencia}
                      onChange={(e) => setDescricaoOcorrencia(e.target.value)}
                      placeholder="Relato do fato e providências fúnebres..."
                      className="text-xs"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <div className="space-y-1.5 rounded-lg border border-slate-200 p-3 bg-slate-50/50">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id="chk-policia"
                            checked={houveIntervencaoPolicial}
                            onChange={(e) => setHouveIntervencaoPolicial(e.target.checked)}
                            className="rounded border-slate-300 text-teal-800"
                          />
                          <label
                            htmlFor="chk-policia"
                            className="font-semibold text-xs cursor-pointer"
                          >
                            Houve intervenção policial?
                          </label>
                        </div>
                        {houveIntervencaoPolicial && (
                          <Input
                            value={intervencaoTipo}
                            onChange={(e) => setIntervencaoTipo(e.target.value)}
                            placeholder="Tipo de intervenção policial (ex: Polícia Militar, IML)"
                            className="mt-2 h-8 text-xs bg-white"
                          />
                        )}
                      </div>

                      <div className="space-y-1.5 rounded-lg border border-slate-200 p-3 bg-slate-50/50">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            id="chk-inquerito"
                            checked={houveInqueritoPolicial}
                            onChange={(e) => setHouveInqueritoPolicial(e.target.checked)}
                            className="rounded border-slate-300 text-teal-800"
                          />
                          <label
                            htmlFor="chk-inquerito"
                            className="font-semibold text-xs cursor-pointer"
                          >
                            Houve inquérito policial?
                          </label>
                        </div>
                        {houveInqueritoPolicial && (
                          <Input
                            value={inqueritoDelegacia}
                            onChange={(e) => setInqueritoDelegacia(e.target.value)}
                            placeholder="Em qual delegacia / DP?"
                            className="mt-2 h-8 text-xs bg-white"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Representante Legal adicional (opcional) */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <span className="font-bold text-slate-700 text-[11px] uppercase tracking-wide block">
                      Dados do Responsável / Representante Legal (Caso necessário)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <Label className="text-xs">Nome Responsável</Label>
                        <Input
                          value={responsavelNome}
                          onChange={(e) => setResponsavelNome(e.target.value)}
                          placeholder="Nome completo"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">CPF Responsável</Label>
                        <Input
                          value={formatCpf(responsavelCpf)}
                          onChange={(e) =>
                            setResponsavelCpf(normalizeCpf(e.target.value).slice(0, 11))
                          }
                          placeholder="000.000.000-00"
                          className="mt-1 h-8 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Grau de Parentesco</Label>
                        <Input
                          value={responsavelParentesco}
                          onChange={(e) => setResponsavelParentesco(e.target.value)}
                          placeholder="Mãe, Pai, Curador, Procurador"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs">Telefone / E-mail</Label>
                        <Input
                          value={responsavelTelefone}
                          onChange={(e) => setResponsavelTelefone(e.target.value)}
                          placeholder="(11) 90000-0000"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </TabsContent>

                {/* ABA 2: DECLARAÇÃO DE HERDEIROS LEGAIS (ICATU_Declaracao_Herdeiros_Legais_V3) */}
                <TabsContent
                  value="herdeiros"
                  className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="border-b border-slate-100 pb-2">
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Formulário 2: Declaração de Herdeiros Legais (Icatu Seguros V3)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Espelha as perguntas de estado civil, bens particulares, pais e filhos vivos,
                      alimentando a tabela de herdeiros.
                    </p>
                  </div>

                  {/* Ramo e Estado Civil */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-xs font-semibold">Opção / Ramo Icatu</Label>
                      <Select
                        value={herdeirosRamo}
                        onValueChange={(val: 'Vida' | 'Previdência') => setHerdeirosRamo(val)}
                      >
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Vida">Vida (Seguro de Vida)</SelectItem>
                          <SelectItem value="Previdência">Previdência</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Estado Civil do Segurado</Label>
                      <Select value={estadoCivil} onValueChange={setEstadoCivil}>
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Solteiro(a)">Solteiro(a)</SelectItem>
                          <SelectItem value="Casado(a)">Casado(a)</SelectItem>
                          <SelectItem value="Separado(a) / Divorciado(a)">
                            Separado(a) / Divorciado(a)
                          </SelectItem>
                          <SelectItem value="Viúvo(a)">Viúvo(a)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Deixou Companheiro(a)?</Label>
                      <Select
                        value={deixouCompanheiro ? 'sim' : 'nao'}
                        onValueChange={(v) => setDeixouCompanheiro(v === 'sim')}
                      >
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nao">Não</SelectItem>
                          <SelectItem value="sim">Sim (União Estável)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {deixouCompanheiro && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                      <div>
                        <Label className="text-xs font-semibold">
                          Nome do Cônjuge/Companheiro(a)
                        </Label>
                        <Input
                          value={nomeConjugeCompanheiro}
                          onChange={(e) => setNomeConjugeCompanheiro(e.target.value)}
                          placeholder="Nome completo do companheiro(a)"
                          className="mt-1 h-9 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold">
                          Data de Início da União Estável
                        </Label>
                        <Input
                          type="date"
                          value={dataInicioUniao}
                          onChange={(e) => setDataInicioUniao(e.target.value)}
                          className="mt-1 h-9 text-xs bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {/* Perguntas Icatu sobre Bens e Parentes Vivos */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div>
                      <Label className="text-xs font-semibold">Bens Particulares?</Label>
                      <Select
                        value={deixouBensParticulares ? 'sim' : 'nao'}
                        onValueChange={(v) => setDeixouBensParticulares(v === 'sim')}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1 bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nao">Não</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Deixou Filhos?</Label>
                      <Select
                        value={deixouFilhos ? 'sim' : 'nao'}
                        onValueChange={(v) => setDeixouFilhos(v === 'sim')}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1 bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nao">Não</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Deixou Mãe Viva?</Label>
                      <Select
                        value={deixouMaeViva ? 'sim' : 'nao'}
                        onValueChange={(v) => setDeixouMaeViva(v === 'sim')}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1 bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nao">Não</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Deixou Pai Vivo?</Label>
                      <Select
                        value={deixouPaiVivo ? 'sim' : 'nao'}
                        onValueChange={(v) => setDeixouPaiVivo(v === 'sim')}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1 bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="nao">Não</SelectItem>
                          <SelectItem value="sim">Sim</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {deixouFilhos && (
                    <div className="w-48">
                      <Label className="text-xs font-semibold">Quantidade Total de Filhos</Label>
                      <Input
                        type="number"
                        min="1"
                        value={quantidadeFilhos}
                        onChange={(e) => setQuantidadeFilhos(e.target.value)}
                        className="mt-1 h-8 text-xs"
                      />
                    </div>
                  )}

                  {/* TABELA DE HERDEIROS LEGAIS */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-bold text-slate-800 text-xs uppercase">
                          Dados dos Herdeiros Legais (Alimentado por Dependentes e Editável)
                        </h4>
                        <p className="text-[10px] text-slate-500">
                          Caso o segurado tenha outros herdeiros, adicione-os na tabela abaixo.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleAddHerdeiro}
                        className="h-7 text-xs gap-1 border-teal-300 text-teal-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Adicionar Herdeiro</span>
                      </Button>
                    </div>

                    {herdeirosLista.length === 0 ? (
                      <div className="p-4 text-center rounded-lg border border-dashed border-slate-200 text-slate-500 text-xs">
                        Nenhum herdeiro ou dependente listado no momento. Clique em &ldquo;Adicionar
                        Herdeiro&rdquo;.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {herdeirosLista.map((h, idx) => (
                          <div
                            key={idx}
                            className="flex flex-col sm:flex-row items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50"
                          >
                            <div className="flex-1 w-full">
                              <Input
                                placeholder="Nome Completo do Herdeiro"
                                value={h.nome}
                                onChange={(e) => handleUpdateHerdeiro(idx, 'nome', e.target.value)}
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                            <div className="w-full sm:w-48">
                              <Input
                                placeholder="Grau Parentesco / Afinidade"
                                value={h.parentesco}
                                onChange={(e) =>
                                  handleUpdateHerdeiro(idx, 'parentesco', e.target.value)
                                }
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                            <div className="w-full sm:w-36">
                              <Input
                                type="date"
                                value={h.dataNascimento}
                                onChange={(e) =>
                                  handleUpdateHerdeiro(idx, 'dataNascimento', e.target.value)
                                }
                                className="h-8 text-xs bg-white"
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRemoveHerdeiro(idx)}
                              className="h-8 w-8 text-red-500 hover:bg-red-50 shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* ABA 3: AUTORIZAÇÃO DE PAGAMENTO PF (ICATU_Autorizacao_Pagamento_PF_V7) */}
                <TabsContent
                  value="pagamento"
                  className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="border-b border-slate-100 pb-2">
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Formulário 3: Autorização de Pagamento PF (Icatu Seguros V7)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Dados do beneficiário para recebimento, declaração de residência e conta
                      bancária para crédito da indenização.
                    </p>
                  </div>

                  {/* Beneficiário */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-xs font-semibold">Nome do Beneficiário *</Label>
                      <Input
                        required
                        value={beneficiarioNome}
                        onChange={(e) => setBeneficiarioNome(e.target.value)}
                        placeholder="Nome completo do recebedor"
                        className="mt-1 h-9 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Data de Nascimento</Label>
                      <Input
                        type="date"
                        value={beneficiarioDataNasc}
                        onChange={(e) => setBeneficiarioDataNasc(e.target.value)}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">
                        Afinidade / Grau Relacionamento
                      </Label>
                      <Input
                        value={beneficiarioAfinidade}
                        onChange={(e) => setBeneficiarioAfinidade(e.target.value)}
                        placeholder="Ex: Filho, Cônjuge, Herdeiro"
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-xs font-semibold">Nacionalidade</Label>
                      <Input
                        value={beneficiarioNacionalidade}
                        onChange={(e) => setBeneficiarioNacionalidade(e.target.value)}
                        className="mt-1 h-9 text-xs"
                      />
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">Residente no Brasil?</Label>
                      <Select
                        value={beneficiarioResidenteBrasil ? 'sim' : 'nao'}
                        onValueChange={(v) => setBeneficiarioResidenteBrasil(v === 'sim')}
                      >
                        <SelectTrigger className="h-9 text-xs mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sim">Sim (Residente no Brasil)</SelectItem>
                          <SelectItem value="nao">Não (Residente no Exterior)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-xs font-semibold">E-mail do Beneficiário</Label>
                      <Input
                        type="email"
                        value={beneficiarioEmail}
                        onChange={(e) => setBeneficiarioEmail(e.target.value)}
                        placeholder="beneficiario@email.com"
                        className="mt-1 h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Declaração de Residência */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <span className="font-bold text-slate-800 text-xs block">
                      Declaração de Residência do Beneficiário
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <Label className="text-xs font-semibold">Endereço (Rua/Avenida)</Label>
                        <Input
                          value={pagamentoEndereco}
                          onChange={(e) => setPagamentoEndereco(e.target.value)}
                          placeholder="Ex: Rua das Flores"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold">Número</Label>
                        <Input
                          value={pagamentoNumero}
                          onChange={(e) => setPagamentoNumero(e.target.value)}
                          placeholder="123"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <Label className="text-xs font-semibold">Complemento</Label>
                        <Input
                          value={pagamentoComplemento}
                          onChange={(e) => setPagamentoComplemento(e.target.value)}
                          placeholder="Apto 42"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold">Bairro</Label>
                        <Input
                          value={pagamentoBairro}
                          onChange={(e) => setPagamentoBairro(e.target.value)}
                          placeholder="Centro"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold">Cidade / UF</Label>
                        <div className="flex gap-1.5 mt-1">
                          <Input
                            value={pagamentoCidade}
                            onChange={(e) => setPagamentoCidade(e.target.value)}
                            className="h-8 text-xs flex-1"
                          />
                          <Input
                            value={pagamentoUf}
                            onChange={(e) => setPagamentoUf(e.target.value)}
                            className="h-8 text-xs w-14 uppercase"
                            maxLength={2}
                          />
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs font-semibold">CEP</Label>
                        <Input
                          value={pagamentoCep}
                          onChange={(e) => setPagamentoCep(e.target.value)}
                          placeholder="00000-000"
                          className="mt-1 h-8 text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  {/* DADOS BANCÁRIOS */}
                  <div className="border-t border-slate-100 pt-3 space-y-3">
                    <span className="font-bold text-slate-800 text-xs block">
                      Dados Bancários para Crédito do Pagamento (Pré-preenchidos e ajustáveis)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <Label className="text-xs font-semibold">Banco (Nome ou Nº)</Label>
                        <Input
                          value={bancoNumeroNome}
                          onChange={(e) => setBancoNumeroNome(e.target.value)}
                          placeholder="Ex: 001 - Banco do Brasil"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">Agência (com dígito)</Label>
                        <Input
                          value={agenciaDigito}
                          onChange={(e) => setAgenciaDigito(e.target.value)}
                          placeholder="Ex: 1234-5"
                          className="mt-1 h-9 text-xs"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">Conta (com DV)</Label>
                        <Input
                          value={contaNumeroDv}
                          onChange={(e) => setContaNumeroDv(e.target.value)}
                          placeholder="Ex: 12345-6"
                          className="mt-1 h-9 text-xs font-mono"
                        />
                      </div>

                      <div>
                        <Label className="text-xs font-semibold">Tipo de Conta</Label>
                        <Select
                          value={tipoConta}
                          onValueChange={(v: 'corrente' | 'poupanca') => setTipoConta(v)}
                        >
                          <SelectTrigger className="h-9 text-xs mt-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="corrente">Conta Corrente</SelectItem>
                            <SelectItem value="poupanca">Conta Poupança</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 leading-relaxed">
                      <strong>Regra Icatu:</strong> O crédito somente será realizado na conta
                      corrente ou poupança do participante/segurado/beneficiário. Não serão aceitas
                      contas de terceiros ou pessoa jurídica.
                    </div>
                  </div>
                </TabsContent>
              </Tabs>

              {/* RODAPÉ DO MODAL / AÇÕES */}
              <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  Responsabilidade do solicitante &bull; Contato seguradora:{' '}
                  <strong className="text-slate-800">{ICATU_CORRETORA_INFO.email}</strong>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setStep('capa')}
                    disabled={isSubmitting}
                    className="text-xs h-9 text-slate-600 hover:text-slate-900"
                  >
                    &larr; Voltar à Capa
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={onClose}
                    disabled={isSubmitting}
                    className="text-xs h-9"
                  >
                    Cancelar
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePrintPhysicalForms}
                    disabled={isPrinting || isDownloadingPdf}
                    className="text-xs h-9 gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-50"
                    title="Abrir caixa de diálogo de impressão"
                  >
                    {isPrinting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5 text-slate-600" />
                    )}
                    <span className="hidden sm:inline">Imprimir</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleDownloadDirectPdf}
                    disabled={isDownloadingPdf || isPrinting}
                    className="text-xs h-9 gap-1.5 border-teal-500 text-teal-950 bg-teal-50 hover:bg-teal-100 font-semibold shadow-xs"
                  >
                    {isDownloadingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-teal-700" />
                    )}
                    <span>Baixar Formulários (PDF)</span>
                  </Button>

                  <Button
                    type="submit"
                    disabled={isSubmitting || !deadlinesCheck.isValid}
                    className="bg-[#0F3A4D] hover:bg-[#0c2f3e] text-white text-xs h-9 gap-1.5 shadow-sm"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>Concluir e Registrar Falecimento</span>
                  </Button>
                </div>
              </div>
            </form>
          )
        )}
      </DialogContent>
    </Dialog>
  )
}
