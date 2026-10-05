import React, { useState, useEffect, useMemo } from 'react'
import {
  FileText,
  Printer,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ShieldCheck,
  User,
  CreditCard,
  Building,
  Calendar,
  Phone,
  Mail,
  Loader2,
  FileCheck,
  Info,
  DollarSign,
  HeartHandshake,
  Baby,
  Cross,
  Sparkles,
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
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { formatCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { printDedicatedHtml } from '@/lib/printHelper'
import { Member, BenefitRequestTipo, BenefitRequest } from '@/types/association'
import {
  SACCAMPEC_INFO,
  BENEFIT_TYPE_LABELS,
  validateBenefitDeadlines,
  submitBenefitRequest,
  processDocumentWatermark,
} from '@/services/benefitRequests'
import { useAuth } from '@/contexts/AuthContext'

interface BenefitRequestModalProps {
  isOpen: boolean
  onClose: () => void
  member: Member
  initialTipo: BenefitRequestTipo
  onSuccess?: (created: BenefitRequest) => void
}

export function BenefitRequestModal({
  isOpen,
  onClose,
  member,
  initialTipo,
  onSuccess,
}: BenefitRequestModalProps) {
  const { toast } = useToast()
  const { user } = useAuth()

  const [tipo, setTipo] = useState<BenefitRequestTipo>(initialTipo)

  // Dados bancários / PIX (pré-preenche se existir no associado)
  const [banco, setBanco] = useState(member.banco || '')
  const [agencia, setAgencia] = useState(member.agencia || '')
  const [conta, setConta] = useState(member.conta || '')
  const [dgconta, setDgconta] = useState(member.dgconta || '')
  const [chavePix, setChavePix] = useState(member.cpf ? formatCpf(member.cpf) : '')
  const [tipoChavePix, setTipoChavePix] = useState('cpf')

  // Dados do fato
  const [dataFato, setDataFato] = useState('')
  const [valorSolicitado, setValorSolicitado] = useState('')
  const [descricaoFato, setDescricaoFato] = useState('')

  // Campos específicos
  const [nomeConjuge, setNomeConjuge] = useState('')
  const [cpfConjuge, setCpfConjuge] = useState('')
  const [dataFalecimento, setDataFalecimento] = useState('')

  const [nomeFilho, setNomeFilho] = useState('')
  const [nomeMae, setNomeMae] = useState('')
  const [dataNascimentoFilho, setDataNascimentoFilho] = useState('')

  const [tipoOcorrencia, setTipoOcorrencia] = useState('')
  const [numeroBoletim, setNumeroBoletim] = useState('')

  // Arquivos
  const [fileSolicitante, setFileSolicitante] = useState<File | null>(null)
  const [fileObito, setFileObito] = useState<File | null>(null)
  const [fileCasamento, setFileCasamento] = useState<File | null>(null)
  const [fileNascimento, setFileNascimento] = useState<File | null>(null)
  const [fileBoletim, setFileBoletim] = useState<File | null>(null)
  const [filesOutros, setFilesOutros] = useState<File[]>([])

  const [processingFiles, setProcessingFiles] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [isPrinting, setIsPrinting] = useState(false)

  // Atualiza estado quando o modal abre com novo tipo ou membro
  useEffect(() => {
    if (isOpen) {
      setTipo(initialTipo)
      setBanco(member.banco || '')
      setAgencia(member.agencia || '')
      setConta(member.conta || '')
      setDgconta(member.dgconta || '')
      setChavePix(member.cpf ? formatCpf(member.cpf) : '')
      setTipoChavePix('cpf')

      // Zera dados do fato ao trocar
      setDataFato('')
      setValorSolicitado('')
      setDescricaoFato('')
      setNomeConjuge('')
      setCpfConjuge('')
      setDataFalecimento('')
      setNomeFilho('')
      setNomeMae('')
      setDataNascimentoFilho('')
      setTipoOcorrencia('')
      setNumeroBoletim('')

      setFileSolicitante(null)
      setFileObito(null)
      setFileCasamento(null)
      setFileNascimento(null)
      setFileBoletim(null)
      setFilesOutros([])
    }
  }, [isOpen, initialTipo, member])

  // Sincroniza campos de data específicos com dataFato
  const handleDataFatoChange = (val: string) => {
    setDataFato(val)
    if (tipo === 'funeral_conjuge') {
      setDataFalecimento(val)
    } else if (tipo === 'natalidade') {
      setDataNascimentoFilho(val)
    }
  }

  // Validação dinâmica e em tempo real dos prazos
  const deadlineCheck = useMemo(() => {
    return validateBenefitDeadlines(tipo, member.adesao, dataFato)
  }, [tipo, member.adesao, dataFato])

  const metaTipo = BENEFIT_TYPE_LABELS[tipo]

  // Trata upload de arquivo com aplicação automática de marca d'água em imagens
  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (f: File | null) => void,
    fieldLabel: string,
  ) => {
    const file = e.target.files?.[0]
    if (!file) return

    setProcessingFiles(true)
    try {
      const processed = await processDocumentWatermark(file)
      setter(processed)
      toast({
        title: 'Documento anexado',
        description: file.type.startsWith('image/')
          ? `${fieldLabel} protegido com marca d'água oficial SACCAMPEC.`
          : `${fieldLabel} carregado com sucesso.`,
      })
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao processar arquivo',
        description: 'Não foi possível carregar o documento.',
        variant: 'destructive',
      })
    } finally {
      setProcessingFiles(false)
      e.target.value = ''
    }
  }

  // Impressão Oficial do Requerimento usando printDedicatedHtml
  const handlePrint = async () => {
    setIsPrinting(true)
    try {
      const dataEmissao = new Date().toLocaleString('pt-BR', {
        dateStyle: 'long',
        timeStyle: 'short',
      })
      const dataFatoFormatada = dataFato
        ? new Date(dataFato + 'T00:00:00').toLocaleDateString('pt-BR')
        : '___/___/____'
      const dataAdesaoFormatada = member.adesao
        ? new Date(member.adesao + 'T00:00:00').toLocaleDateString('pt-BR')
        : 'Não informada'
      const dataNascFormatada = member.dtanasc
        ? new Date(member.dtanasc + 'T00:00:00').toLocaleDateString('pt-BR')
        : '—'

      const endereco = member.endereco
        ? `${member.endereco}, ${member.numero || 'S/N'}${member.compl ? ` - ${member.compl}` : ''} - ${member.bairro || ''}, ${member.cidade || ''}/${member.estado || ''} - CEP: ${member.cep || ''}`
        : 'Não informado'

      let dadosEspecificosHtml = ''
      if (tipo === 'funeral_conjuge') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Cônjuge / Companheiro(a) Falecido(a)</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome do Cônjuge:</span>
                <span class="data-value">${nomeConjuge || '—'}</span>
              </div>
              <div>
                <span class="data-label">CPF do Cônjuge:</span>
                <span class="data-value mono">${cpfConjuge ? formatCpf(cpfConjuge) : '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Falecimento:</span>
                <span class="data-value">${dataFalecimento ? new Date(dataFalecimento + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (tipo === 'natalidade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Dados do Recém-Nascido</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome da Criança:</span>
                <span class="data-value">${nomeFilho || '—'}</span>
              </div>
              <div>
                <span class="data-label">Nome da Mãe:</span>
                <span class="data-value">${nomeMae || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data de Nascimento:</span>
                <span class="data-value">${dataNascimentoFilho ? new Date(dataNascimentoFilho + 'T00:00:00').toLocaleDateString('pt-BR') : dataFatoFormatada}</span>
              </div>
            </div>
          </div>
        `
      } else if (tipo === 'solidariedade') {
        dadosEspecificosHtml = `
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">3. Detalhes da Ocorrência / Sinistro</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Tipo de Ocorrência:</span>
                <span class="data-value">${tipoOcorrencia || '—'}</span>
              </div>
              <div>
                <span class="data-label">Número do Boletim (B.O.):</span>
                <span class="data-value mono">${numeroBoletim || '—'}</span>
              </div>
              <div>
                <span class="data-label">Data da Ocorrência:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Relato da Situação:</span>
                <span class="data-value" style="font-weight: normal;">${descricaoFato || 'Sem descrição detalhada.'}</span>
              </div>
            </div>
          </div>
        `
      }

      const html = `
        <div class="print-container">
          <!-- Cabeçalho Oficial SACCAMPEC -->
          <div class="inst-header">
            <div class="inst-header-left">
              <img src="${SACCAMPEC_INFO.logoUrl}" alt="Logo SACCAMPEC" class="inst-logo" />
              <div class="inst-titles">
                <h1>${SACCAMPEC_INFO.nome}</h1>
                <p>CNPJ: ${SACCAMPEC_INFO.cnpj} &bull; ${SACCAMPEC_INFO.endereco} &bull; ${SACCAMPEC_INFO.cidadeUf}</p>
                <p>Tel: ${SACCAMPEC_INFO.telefone} &bull; E-mail: ${SACCAMPEC_INFO.email}</p>
                <h2>${metaTipo.tituloOficial}</h2>
              </div>
            </div>
            <div class="inst-meta">
              <div>Emissão: <strong>${dataEmissao}</strong></div>
              <div>Carência 180d: <strong>${deadlineCheck.carenciaOk ? 'CUMPRIDA' : 'NÃO CUMPRIDA'}</strong></div>
              <div>Prescrição: <strong>${deadlineCheck.prescricaoOk ? 'REGULAR' : 'PRESCRITO'}</strong></div>
            </div>
          </div>

          <!-- Bloco 1: Dados Pessoais do Associado Solicitante -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">1. Dados Pessoais do Associado Solicitante</h3>
              <span class="badge-pill badge-pill-success">${getCategoriaLabel(member.categoria, true)}</span>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Nome Completo:</span>
                <span class="data-value">${member.nome}</span>
              </div>
              <div>
                <span class="data-label">CPF:</span>
                <span class="data-value mono">${formatCpf(member.cpf)}</span>
              </div>
              <div>
                <span class="data-label">Data de Nascimento:</span>
                <span class="data-value">${dataNascFormatada}</span>
              </div>
              <div>
                <span class="data-label">Data de Adesão:</span>
                <span class="data-value">${dataAdesaoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Telefone / WhatsApp:</span>
                <span class="data-value">${member.telefone || '—'}</span>
              </div>
              <div>
                <span class="data-label">E-mail:</span>
                <span class="data-value">${member.email || '—'}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Endereço Residencial Completo:</span>
                <span class="data-value">${endereco}</span>
              </div>
            </div>
          </div>

          <!-- Bloco 2: Dados Bancários para Crédito -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">2. Dados Bancários para Crédito / Depósito do Benefício</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Banco:</span>
                <span class="data-value">${banco || 'Não informado'}</span>
              </div>
              <div>
                <span class="data-label">Agência:</span>
                <span class="data-value">${agencia || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Conta Corrente / Dígito:</span>
                <span class="data-value">${conta ? `${conta}${dgconta ? `-${dgconta}` : ''}` : 'Não informada'}</span>
              </div>
              <div class="col-span-2">
                <span class="data-label">Chave PIX (${tipoChavePix.toUpperCase()}):</span>
                <span class="data-value mono">${chavePix || 'Não informada'}</span>
              </div>
              <div>
                <span class="data-label">Valor Solicitado:</span>
                <span class="data-value">${valorSolicitado ? `R$ ${Number(valorSolicitado).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Conforme Tabela Estatutária'}</span>
              </div>
            </div>
          </div>

          <!-- Bloco 3: Dados Específicos do Fato -->
          ${dadosEspecificosHtml}

          <!-- Bloco 4: Verificação Estatutária de Prazos -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">4. Auditoria de Prazos Estatutários</h3>
            </div>
            <div class="data-grid">
              <div>
                <span class="data-label">Data do Fato Gerador:</span>
                <span class="data-value">${dataFatoFormatada}</span>
              </div>
              <div>
                <span class="data-label">Carência Exigida (180 dias):</span>
                <span class="data-value">${deadlineCheck.carenciaOk ? `✓ Cumprida (${deadlineCheck.carenciaDiasCumpridos} dias filiado)` : `✗ Não cumprida (${deadlineCheck.carenciaDiasCumpridos}/180 dias)`}</span>
              </div>
              <div>
                <span class="data-label">Prescrição do Pedido (${metaTipo.prazoPrescricaoDesc}):</span>
                <span class="data-value">${deadlineCheck.prescricaoOk ? `✓ Regular (${deadlineCheck.prescricaoDiasDecorridos} dias decorridos)` : `✗ Prescrito (${deadlineCheck.prescricaoDiasDecorridos} dias decorridos)`}</span>
              </div>
            </div>
          </div>

          <!-- Bloco 5: Declaração e Assinaturas -->
          <div class="signatures-block">
            <p style="font-size: 7.5pt; color: #475569; margin: 0 0 10px 0; text-align: justify;">
              Declaro, sob as penas da lei e do Estatuto Social da SACCAMPEC, que todas as informações prestadas neste formulário são a expressão da verdade e que os documentos anexados são autênticos. Autorizo o crédito do benefício na conta bancária ou chave PIX acima indicada.
            </p>
            <div class="signatures-grid">
              <div>
                <div class="signature-line">${member.nome}</div>
                <div class="signature-role">Assinatura do Associado Solicitante (CPF: ${formatCpf(member.cpf)})</div>
              </div>
              <div>
                <div class="signature-line">SACCAMPEC — Secretaria / Análise de Benefícios</div>
                <div class="signature-role">Recebido e Conferido por</div>
              </div>
            </div>
            <div class="doc-footer-note">
              Requerimento Oficial emitido eletronicamente pelo Sistema de Gestão SACCAMPEC em ${dataEmissao}.
            </div>
          </div>
        </div>
      `

      await printDedicatedHtml(html, {
        title: `Requerimento_${tipo}_${member.nome.replace(/\s+/g, '_')}`,
        orientation: 'portrait',
        singlePageA4: true,
        pageMargins: '6mm 10mm',
      })
    } catch (err) {
      console.error('Falha na impressão do requerimento:', err)
      toast({
        title: 'Erro de Impressão',
        description: 'Não foi possível gerar a janela de impressão.',
        variant: 'destructive',
      })
    } finally {
      setIsPrinting(false)
    }
  }

  // Validação dos documentos exigidos por tipo
  const validateRequiredDocs = (): boolean => {
    if (!fileSolicitante) {
      toast({
        title: 'Documento Obrigatório',
        description: 'Anexe o documento de identificação do solicitante (RG/CPF com foto).',
        variant: 'destructive',
      })
      return false
    }

    if (tipo === 'funeral_conjuge') {
      if (!fileObito) {
        toast({
          title: 'Certidão de Óbito Obrigatória',
          description: 'Anexe a Certidão de Óbito do cônjuge para prosseguir.',
          variant: 'destructive',
        })
        return false
      }
      if (!fileCasamento) {
        toast({
          title: 'Certidão de Casamento/União Obrigatória',
          description: 'Anexe a Certidão de Casamento ou Declaração de União Estável.',
          variant: 'destructive',
        })
        return false
      }
    }

    if (tipo === 'natalidade') {
      if (!fileNascimento) {
        toast({
          title: 'Certidão de Nascimento Obrigatória',
          description: 'Anexe a Certidão de Nascimento do recém-nascido.',
          variant: 'destructive',
        })
        return false
      }
    }

    if (tipo === 'solidariedade') {
      if (!fileBoletim) {
        toast({
          title: 'Boletim de Ocorrência Obrigatório',
          description: 'Anexe o Boletim de Ocorrência (B.O.) ou Laudo Oficial da ocorrência.',
          variant: 'destructive',
        })
        return false
      }
    }

    return true
  }

  // Envio do formulário para aprovação
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!dataFato) {
      toast({
        title: 'Data do Fato Obrigatória',
        description: 'Informe a data do falecimento, nascimento ou ocorrência.',
        variant: 'destructive',
      })
      return
    }

    // Bloqueio estrito se as regras de carência ou prescrição forem violadas
    if (!deadlineCheck.isValid) {
      toast({
        title: 'Requerimento Bloqueado por Regra Estatutária',
        description: deadlineCheck.errors.join(' '),
        variant: 'destructive',
      })
      return
    }

    // Valida documentos
    if (!validateRequiredDocs()) {
      return
    }

    // Valida campos específicos
    if (tipo === 'funeral_conjuge' && !nomeConjuge.trim()) {
      toast({
        title: 'Nome do Cônjuge Obrigatório',
        description: 'Informe o nome completo do cônjuge falecido.',
        variant: 'destructive',
      })
      return
    }

    if (tipo === 'natalidade' && !nomeFilho.trim()) {
      toast({
        title: 'Nome da Criança Obrigatório',
        description: 'Informe o nome do recém-nascido.',
        variant: 'destructive',
      })
      return
    }

    if (tipo === 'solidariedade' && !descricaoFato.trim()) {
      toast({
        title: 'Descrição Obrigatória',
        description: 'Descreva a ocorrência que motiva o pedido do Auxílio Solidariedade.',
        variant: 'destructive',
      })
      return
    }

    setSubmitting(true)
    try {
      const created = await submitBenefitRequest({
        tipo,
        memberId: member.id,
        member_cpf: member.cpf || '',
        member_nome: member.nome,
        member_adesao: member.adesao,
        member_dtanasc: member.dtanasc,
        member_telefone: member.telefone,
        member_email: member.email,
        member_endereco: member.endereco
          ? `${member.endereco}, ${member.numero || 'S/N'}${member.compl ? ` - ${member.compl}` : ''} - ${member.bairro || ''}, ${member.cidade || ''}/${member.estado || ''}`
          : undefined,
        member_categoria: member.categoria,

        banco,
        agencia,
        conta,
        dgconta,
        chave_pix: chavePix,
        tipo_chave_pix: tipoChavePix,

        data_fato: dataFato,
        valor_solicitado: valorSolicitado ? parseFloat(valorSolicitado) : undefined,
        descricao_fato: descricaoFato,

        nome_conjuge: nomeConjuge,
        cpf_conjuge: cpfConjuge,
        data_falecimento: dataFalecimento || dataFato,

        nome_filho: nomeFilho,
        nome_mae: nomeMae,
        data_nascimento_filho: dataNascimentoFilho || dataFato,

        tipo_ocorrencia: tipoOcorrencia,
        numero_boletim: numeroBoletim,

        doc_solicitante: fileSolicitante || undefined,
        doc_obito: fileObito || undefined,
        doc_casamento_uniao: fileCasamento || undefined,
        doc_nascimento: fileNascimento || undefined,
        doc_boletim_ocorrencia: fileBoletim || undefined,
        doc_outros: filesOutros.length > 0 ? filesOutros : undefined,

        solicitado_por: user?.name || user?.email || 'Área do Associado',
      })

      toast({
        title: 'Requerimento Enviado com Sucesso!',
        description:
          'A solicitação de benefício foi registrada com status "Pendente" e aguarda aprovação da diretoria.',
      })

      if (onSuccess) onSuccess(created)
      onClose()
    } catch (err: unknown) {
      console.error(err)
      toast({
        title: 'Falha no Envio do Requerimento',
        description: err instanceof Error ? err.message : 'Erro ao processar requisição.',
        variant: 'destructive',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const getTipoIcon = () => {
    if (tipo === 'natalidade') return Baby
    if (tipo === 'solidariedade') return HeartHandshake
    return Cross
  }
  const IconComponent = getTipoIcon()

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-0 border-teal-200">
        {/* Cabeçalho Institucional do Requerimento */}
        <div className="bg-gradient-to-r from-teal-900 via-teal-800 to-[#0F3A4D] p-5 text-white">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src={SACCAMPEC_INFO.logoUrl}
                alt="Logo SACCAMPEC"
                className="h-12 w-auto max-w-[120px] rounded bg-white p-1 shadow-sm object-contain"
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-teal-200">
                    {SACCAMPEC_INFO.sigla} &bull; Gestão de Benefícios
                  </span>
                  <Badge className="bg-emerald-500 text-white text-[10px]">
                    Requerimento Oficial
                  </Badge>
                </div>
                <h2 className="text-lg font-bold tracking-tight text-white">
                  {metaTipo.tituloOficial}
                </h2>
                <p className="text-xs text-teal-100 line-clamp-1">{metaTipo.descricao}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePrint}
                disabled={isPrinting}
                className="bg-white/10 hover:bg-white/20 text-white border-white/30 text-xs gap-1.5"
              >
                {isPrinting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Printer className="h-3.5 w-3.5" />
                )}
                <span>Imprimir Requerimento</span>
              </Button>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Seletor de Tipo (permite alternar se necessário) */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-teal-50 border border-teal-200">
            <div className="flex items-center gap-2">
              <IconComponent className="h-5 w-5 text-teal-800" />
              <div>
                <p className="text-xs font-bold text-teal-950">Tipo de Auxílio Solicitado</p>
                <p className="text-[11px] text-teal-700">
                  Selecione o benefício conforme o fato ocorrido
                </p>
              </div>
            </div>

            <div className="w-full sm:w-72">
              <Select value={tipo} onValueChange={(val: BenefitRequestTipo) => setTipo(val)}>
                <SelectTrigger className="bg-white h-9 text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="funeral_conjuge">Auxílio Funeral do Cônjuge</SelectItem>
                  <SelectItem value="natalidade">Auxílio Natalidade</SelectItem>
                  <SelectItem value="solidariedade">Auxílio Solidariedade</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* SESSÃO 1: DADOS PESSOAIS DO ASSOCIADO SOLICITANTE (SOMENTE LEITURA) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <User className="h-4 w-4 text-teal-700" />
                1. Dados Pessoais do Associado Titular (Somente Leitura)
              </h3>
              <Badge variant="secondary" className="bg-slate-100 text-[10px]">
                {getCategoriaLabel(member.categoria, true)}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 p-3.5 rounded-lg border border-slate-200 text-xs">
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">Nome Completo:</span>
                <span className="font-bold text-slate-900">{member.nome}</span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">CPF:</span>
                <span className="font-mono font-semibold text-slate-900">
                  {formatCpf(member.cpf)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">
                  Data de Adesão:
                </span>
                <span className="font-semibold text-slate-900">
                  {member.adesao
                    ? new Date(member.adesao + 'T00:00:00').toLocaleDateString('pt-BR')
                    : 'Não informada'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">Nascimento:</span>
                <span className="text-slate-800">
                  {member.dtanasc
                    ? new Date(member.dtanasc + 'T00:00:00').toLocaleDateString('pt-BR')
                    : 'Não informado'}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">
                  Telefone / WhatsApp:
                </span>
                <span className="text-slate-800">{member.telefone || 'Não informado'}</span>
              </div>
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">E-mail:</span>
                <span className="text-slate-800 truncate block" title={member.email}>
                  {member.email || 'Não informado'}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Endereço Residencial:
                </span>
                <span className="text-slate-800 line-clamp-1" title={member.endereco}>
                  {member.endereco
                    ? `${member.endereco}, ${member.numero || 'S/N'} ${member.compl || ''} - ${member.cidade || ''}/${member.estado || ''}`
                    : 'Não informado'}
                </span>
              </div>
            </div>
          </div>

          {/* SESSÃO 2: DADOS BANCÁRIOS OU PIX */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <CreditCard className="h-4 w-4 text-teal-700" />
                2. Dados Bancários para Crédito do Benefício (Transferência ou PIX)
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Banco</label>
                <Input
                  value={banco}
                  onChange={(e) => setBanco(e.target.value)}
                  placeholder="Ex: Banco do Brasil"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Agência</label>
                <Input
                  value={agencia}
                  onChange={(e) => setAgencia(e.target.value)}
                  placeholder="Ex: 1234"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Conta Corrente</label>
                <Input
                  value={conta}
                  onChange={(e) => setConta(e.target.value)}
                  placeholder="Ex: 56789"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Dígito</label>
                <Input
                  value={dgconta}
                  onChange={(e) => setDgconta(e.target.value)}
                  placeholder="Ex: 0"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Tipo de Chave PIX</label>
                <Select value={tipoChavePix} onValueChange={setTipoChavePix}>
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cpf">CPF</SelectItem>
                    <SelectItem value="email">E-mail</SelectItem>
                    <SelectItem value="telefone">Telefone</SelectItem>
                    <SelectItem value="aleatoria">Chave Aleatória</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-3 lg:col-span-3">
                <label className="font-semibold text-slate-700 block mb-1">Chave PIX</label>
                <Input
                  value={chavePix}
                  onChange={(e) => setChavePix(e.target.value)}
                  placeholder="Informe a chave PIX para depósito"
                  className="h-9 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <label className="font-semibold text-slate-700 block mb-1">
                  Valor Solicitado (Opcional)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={valorSolicitado}
                  onChange={(e) => setValorSolicitado(e.target.value)}
                  placeholder="R$ Conforme regulamento"
                  className="h-9 text-xs"
                />
              </div>
            </div>
          </div>

          {/* SESSÃO 3: DADOS DO FATO E AUDITORIA DE PRAZOS */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-1.5 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-teal-700" />
                3. Dados do Fato Gerador e Verificação de Carência e Prazos
              </h3>
              <span className="text-[11px] text-slate-500">
                Regra: Carência 180 dias da adesão &bull; Prescrição: {metaTipo.prazoPrescricaoDesc}
              </span>
            </div>

            {/* Campo central: Data do Fato */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">
                  Data do Fato (Falecimento / Nascimento / Ocorrência){' '}
                  <span className="text-red-500">*</span>
                </label>
                <Input
                  type="date"
                  required
                  value={dataFato}
                  onChange={(e) => handleDataFatoChange(e.target.value)}
                  max={new Date().toISOString().split('T')[0]}
                  className="h-10 text-sm font-semibold"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  A data informada servirá de base para o teste de carência e prescrição.
                </p>
              </div>

              {/* Quadro Resumo Visual dos Prazos Calculados */}
              <div className="rounded-lg border p-3 text-xs bg-slate-50">
                <p className="font-bold text-slate-800 mb-1.5 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-teal-700" />
                  Auditoria Automática de Prazos Estatutários:
                </p>
                {!dataFato ? (
                  <p className="text-slate-500 italic">
                    Informe a data do fato para calcular o cumprimento da carência e da prescrição.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {/* Linha Carência */}
                    <div className="flex items-center justify-between">
                      <span>Carência (180 dias da adesão):</span>
                      {deadlineCheck.carenciaOk ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 gap-1 text-[10px]">
                          <CheckCircle2 className="h-3 w-3" />
                          Cumprida ({deadlineCheck.carenciaDiasCumpridos} dias filiado)
                        </Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800 border-red-300 gap-1 text-[10px]">
                          <XCircle className="h-3 w-3" />
                          Não Cumprida ({deadlineCheck.carenciaDiasCumpridos}/180 dias)
                        </Badge>
                      )}
                    </div>

                    {/* Linha Prescrição */}
                    <div className="flex items-center justify-between">
                      <span>Prescrição ({metaTipo.prazoPrescricaoDesc}):</span>
                      {deadlineCheck.prescricaoOk ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 gap-1 text-[10px]">
                          <CheckCircle2 className="h-3 w-3" />
                          Prazo Regular ({deadlineCheck.prescricaoDiasDecorridos} dias do fato)
                        </Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800 border-red-300 gap-1 text-[10px]">
                          <XCircle className="h-3 w-3" />
                          Prescrito ({deadlineCheck.prescricaoDiasDecorridos} dias do fato)
                        </Badge>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Alerta em vermelho se houver bloqueio de prazos */}
            {dataFato && !deadlineCheck.isValid && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-3.5 text-xs text-red-800 space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-red-900">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                  <span>BLOQUEIO ESTATUTÁRIO DE ENVIO:</span>
                </div>
                {deadlineCheck.errors.map((err, i) => (
                  <p key={i} className="pl-5 text-red-800">
                    &bull; {err}
                  </p>
                ))}
                <p className="pl-5 text-[11px] text-red-600 font-semibold pt-1">
                  O envio do requerimento está desabilitado até a regularização das datas
                  informadas.
                </p>
              </div>
            )}

            {/* Campos Específicos por Tipo de Benefício */}
            {tipo === 'funeral_conjuge' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-amber-50/50 rounded-lg border border-amber-200 text-xs">
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    Nome Completo do Cônjuge Falecido <span className="text-red-500">*</span>
                  </label>
                  <Input
                    required
                    value={nomeConjuge}
                    onChange={(e) => setNomeConjuge(e.target.value)}
                    placeholder="Nome do cônjuge/companheiro(a)"
                    className="h-9 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    CPF do Cônjuge (Opcional)
                  </label>
                  <Input
                    value={cpfConjuge}
                    onChange={(e) => setCpfConjuge(e.target.value)}
                    placeholder="000.000.000-00"
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    Data do Falecimento
                  </label>
                  <Input
                    type="date"
                    value={dataFalecimento || dataFato}
                    onChange={(e) => {
                      setDataFalecimento(e.target.value)
                      if (!dataFato) setDataFato(e.target.value)
                    }}
                    max={new Date().toISOString().split('T')[0]}
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}

            {tipo === 'natalidade' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-pink-50/50 rounded-lg border border-pink-200 text-xs">
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    Nome Completo do Recém-Nascido <span className="text-red-500">*</span>
                  </label>
                  <Input
                    required
                    value={nomeFilho}
                    onChange={(e) => setNomeFilho(e.target.value)}
                    placeholder="Nome do filho(a)"
                    className="h-9 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">Nome da Mãe</label>
                  <Input
                    value={nomeMae}
                    onChange={(e) => setNomeMae(e.target.value)}
                    placeholder="Nome da mãe constante na certidão"
                    className="h-9 text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    Data de Nascimento
                  </label>
                  <Input
                    type="date"
                    value={dataNascimentoFilho || dataFato}
                    onChange={(e) => {
                      setDataNascimentoFilho(e.target.value)
                      if (!dataFato) setDataFato(e.target.value)
                    }}
                    max={new Date().toISOString().split('T')[0]}
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            )}

            {tipo === 'solidariedade' && (
              <div className="space-y-3 p-3 bg-emerald-50/50 rounded-lg border border-emerald-200 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-800 block mb-1">
                      Tipo de Ocorrência / Sinistro
                    </label>
                    <Input
                      value={tipoOcorrencia}
                      onChange={(e) => setTipoOcorrencia(e.target.value)}
                      placeholder="Ex: Incêndio, Furto, Acidente, Enchente"
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-800 block mb-1">
                      Número do Boletim de Ocorrência (B.O.)
                    </label>
                    <Input
                      value={numeroBoletim}
                      onChange={(e) => setNumeroBoletim(e.target.value)}
                      placeholder="Ex: BO nº 1234/2025"
                      className="h-9 text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-800 block mb-1">
                    Descrição Detalhada do Fato / Ocorrência <span className="text-red-500">*</span>
                  </label>
                  <Textarea
                    required
                    rows={3}
                    value={descricaoFato}
                    onChange={(e) => setDescricaoFato(e.target.value)}
                    placeholder="Descreva o que aconteceu, data e hora, prejuízos sofridos e a necessidade do auxílio..."
                    className="text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* SESSÃO 4: DOCUMENTOS EXIGIDOS COM MARCA D'ÁGUA AUTOMÁTICA */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-1.5 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <Upload className="h-4 w-4 text-teal-700" />
                4. Anexos de Documentos (Fotos e PDFs)
              </h3>
              <span className="text-[11px] text-teal-800 font-medium">
                Marca d&apos;água institucional SACCAMPEC gravada automaticamente em fotos
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* Doc Solicitante (Sempre obrigatório) */}
              <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Doc. do Solicitante (RG/CPF) <span className="text-red-500">*</span>
                  </span>
                  {fileSolicitante && (
                    <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Anexado
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Documento oficial com foto do associado solicitante.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    id="doc-solicitante-input"
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) =>
                      handleFileUpload(e, setFileSolicitante, 'Documento do Solicitante')
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={processingFiles}
                    onClick={() => document.getElementById('doc-solicitante-input')?.click()}
                    className="w-full text-xs gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{fileSolicitante ? 'Substituir Arquivo' : 'Escolher Arquivo'}</span>
                  </Button>
                </div>
                {fileSolicitante && (
                  <p className="text-[11px] text-teal-800 truncate font-mono">
                    {fileSolicitante.name}
                  </p>
                )}
              </div>

              {/* Funeral: Certidão de Óbito */}
              {tipo === 'funeral_conjuge' && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Certidão de Óbito <span className="text-red-500">*</span>
                    </span>
                    {fileObito && (
                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Anexado
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Certidão de óbito do cônjuge/companheiro(a).
                  </p>
                  <input
                    id="doc-obito-input"
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, setFileObito, 'Certidão de Óbito')}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={processingFiles}
                    onClick={() => document.getElementById('doc-obito-input')?.click()}
                    className="w-full text-xs gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{fileObito ? 'Substituir Arquivo' : 'Escolher Arquivo'}</span>
                  </Button>
                  {fileObito && (
                    <p className="text-[11px] text-teal-800 truncate font-mono">{fileObito.name}</p>
                  )}
                </div>
              )}

              {/* Funeral: Certidão de Casamento ou União Estável */}
              {tipo === 'funeral_conjuge' && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Casamento / União Estável <span className="text-red-500">*</span>
                    </span>
                    {fileCasamento && (
                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Anexado
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Comprovação do vínculo matrimonial ou união pública.
                  </p>
                  <input
                    id="doc-casamento-input"
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, setFileCasamento, 'Certidão de Casamento')}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={processingFiles}
                    onClick={() => document.getElementById('doc-casamento-input')?.click()}
                    className="w-full text-xs gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{fileCasamento ? 'Substituir Arquivo' : 'Escolher Arquivo'}</span>
                  </Button>
                  {fileCasamento && (
                    <p className="text-[11px] text-teal-800 truncate font-mono">
                      {fileCasamento.name}
                    </p>
                  )}
                </div>
              )}

              {/* Natalidade: Certidão de Nascimento */}
              {tipo === 'natalidade' && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Certidão de Nascimento <span className="text-red-500">*</span>
                    </span>
                    {fileNascimento && (
                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Anexado
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Certidão de nascimento da criança constando a filiação.
                  </p>
                  <input
                    id="doc-nascimento-input"
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) =>
                      handleFileUpload(e, setFileNascimento, 'Certidão de Nascimento')
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={processingFiles}
                    onClick={() => document.getElementById('doc-nascimento-input')?.click()}
                    className="w-full text-xs gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{fileNascimento ? 'Substituir Arquivo' : 'Escolher Arquivo'}</span>
                  </Button>
                  {fileNascimento && (
                    <p className="text-[11px] text-teal-800 truncate font-mono">
                      {fileNascimento.name}
                    </p>
                  )}
                </div>
              )}

              {/* Solidariedade: Boletim de Ocorrência */}
              {tipo === 'solidariedade' && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">
                      Boletim de Ocorrência (B.O.) <span className="text-red-500">*</span>
                    </span>
                    {fileBoletim && (
                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                        <CheckCircle2 className="h-3 w-3" /> Anexado
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Registro policial ou laudo oficial comprobatório do sinistro.
                  </p>
                  <input
                    id="doc-boletim-input"
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, setFileBoletim, 'Boletim de Ocorrência')}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={processingFiles}
                    onClick={() => document.getElementById('doc-boletim-input')?.click()}
                    className="w-full text-xs gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{fileBoletim ? 'Substituir Arquivo' : 'Escolher Arquivo'}</span>
                  </Button>
                  {fileBoletim && (
                    <p className="text-[11px] text-teal-800 truncate font-mono">
                      {fileBoletim.name}
                    </p>
                  )}
                </div>
              )}

              {/* Documentos Complementares / Notas Fiscais */}
              <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Outros Anexos (Notas, Laudos)
                  </span>
                  {filesOutros.length > 0 && (
                    <Badge variant="secondary" className="text-[10px]">
                      {filesOutros.length} anexo(s)
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Notas fiscais de funerária, fotos de sinistro ou outros comprovantes.
                </p>
                <input
                  id="doc-outros-input"
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || [])
                    if (files.length === 0) return
                    setProcessingFiles(true)
                    try {
                      const processedList: File[] = []
                      for (const f of files) {
                        const p = await processDocumentWatermark(f)
                        processedList.push(p)
                      }
                      setFilesOutros((prev) => [...prev, ...processedList].slice(0, 5))
                    } finally {
                      setProcessingFiles(false)
                      e.target.value = ''
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={processingFiles}
                  onClick={() => document.getElementById('doc-outros-input')?.click()}
                  className="w-full text-xs gap-1.5"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Adicionar Anexo(s)</span>
                </Button>
                {filesOutros.length > 0 && (
                  <p className="text-[10px] text-slate-500">
                    {filesOutros.map((f) => f.name).join(', ')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <DialogFooter className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-500">
              Ao enviar, a solicitação ficará disponível na tela de Benefícios para aprovação da
              diretoria e os anexos serão arquivados na pasta do associado.
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting || processingFiles || !dataFato || !deadlineCheck.isValid}
                className="bg-teal-800 text-white hover:bg-teal-900 shadow-sm gap-2"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Gravando e Arquivando...</span>
                  </>
                ) : (
                  <>
                    <FileCheck className="h-4 w-4" />
                    <span>Enviar para Aprovação</span>
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
