import React, { useState, useEffect, useMemo } from 'react'
import {
  FileText,
  Printer,
  Camera,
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
  Lock,
} from 'lucide-react'
import { BenefitDocumentPhotoCapture } from '@/components/BenefitDocumentPhotoCapture'
import { SignatureCanvas } from '@/components/SignatureCanvas'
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
  const [fileOutrosFoto, setFileOutrosFoto] = useState<File | null>(null)

  // Assinatura desenhada obrigatória do solicitante
  const [assinaturaDataUrl, setAssinaturaDataUrl] = useState<string | null>(null)

  const [showValidationErrors, setShowValidationErrors] = useState(false)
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
      setFileOutrosFoto(null)
      setAssinaturaDataUrl(null)
      setShowValidationErrors(false)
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

  // Cálculo dinâmico dos documentos obrigatórios conforme o tipo de auxílio
  const docStatus = useMemo(() => {
    const reqList: Array<{
      id: string
      label: string
      attached: boolean
    }> = []

    // 1. Documento do Solicitante (sempre obrigatório em todos)
    reqList.push({
      id: 'doc_solicitante',
      label: 'Foto do Documento de Identificação do Solicitante (RG/CPF)',
      attached: !!fileSolicitante,
    })

    if (tipo === 'funeral_conjuge') {
      reqList.push({
        id: 'doc_obito',
        label: 'Foto da Certidão de Óbito do Cônjuge',
        attached: !!fileObito,
      })
      reqList.push({
        id: 'doc_casamento_uniao',
        label: 'Foto da Certidão de Casamento ou Declaração de União Estável',
        attached: !!fileCasamento,
      })
    } else if (tipo === 'natalidade') {
      reqList.push({
        id: 'doc_nascimento',
        label: 'Foto da Certidão de Nascimento do Filho(a)',
        attached: !!fileNascimento,
      })
    } else if (tipo === 'solidariedade') {
      reqList.push({
        id: 'doc_boletim_ocorrencia',
        label: 'Foto do Boletim de Ocorrência Policial (B.O.) / Laudo',
        attached: !!fileBoletim,
      })
    }

    const total = reqList.length
    const attachedCount = reqList.filter((d) => d.attached).length
    const missingDocs = reqList.filter((d) => !d.attached)
    const isComplete = missingDocs.length === 0

    return {
      list: reqList,
      total,
      attachedCount,
      missingDocs,
      isComplete,
    }
  }, [tipo, fileSolicitante, fileObito, fileCasamento, fileNascimento, fileBoletim])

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
              <h3 class="print-card-title">2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)</h3>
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
    if (!docStatus.isComplete) {
      setShowValidationErrors(true)
      const missingNames = docStatus.missingDocs.map((d) => d.label).join(', ')
      toast({
        title: 'Documentos Obrigatórios Pendentes',
        description: `Tire a foto de todos os documentos exigidos para liberar o envio. Faltam: ${missingNames}`,
        variant: 'destructive',
      })
      return false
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

    // Validação estrita de documentos: Todos são obrigatórios e por foto
    if (!validateRequiredDocs()) {
      return
    }

    // Validação estrita da assinatura desenhada obrigatória
    if (!assinaturaDataUrl) {
      toast({
        title: 'Assinatura Obrigatória',
        description:
          'A assinatura do associado solicitante é obrigatória para protocolar o pedido.',
        variant: 'destructive',
      })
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
      // Converte a assinatura em base64 DataURL para um arquivo File PNG
      let assinaturaFile: File | undefined
      if (assinaturaDataUrl) {
        const res = await fetch(assinaturaDataUrl)
        const blob = await res.blob()
        const cleanNome = member.nome
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '_')
          .slice(0, 30)
        assinaturaFile = new File([blob], `assinatura_${cleanNome}_${Date.now()}.png`, {
          type: 'image/png',
        })
      }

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
        doc_outros: fileOutrosFoto ? [fileOutrosFoto] : undefined,
        assinatura_solicitante: assinaturaFile,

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
                2. DADOS BANCÁRIOS DO ASSOCIADO PARA CRÉDITO DO BENEFÍCIO (TRANSFERÊNCIA OU PIX)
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

          {/* SESSÃO 4: DOCUMENTOS EXIGIDOS OBRIGATÓRIOS EXCLUSIVAMENTE POR FOTO */}
          <div className="space-y-4">
            <div className="border-b border-slate-200 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                  <Camera className="h-4 w-4 text-teal-700" />
                  4. Documentos Obrigatórios — Captura Exclusiva por Foto da Câmera
                </h3>
                <p className="text-[11px] text-slate-500">
                  Regra institucional: todos os documentos são obrigatórios e devem ser fotografados
                  pela câmera. Seleção de arquivos do dispositivo não é permitida.
                </p>
              </div>

              {/* Contador de Documentos Anexados / Faltantes */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-semibold text-slate-700">Progresso:</span>
                <Badge
                  className={`text-xs px-2.5 py-0.5 gap-1.5 font-bold ${
                    docStatus.isComplete
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  {docStatus.isComplete ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {docStatus.attachedCount} de {docStatus.total} documentos anexados
                  </span>
                </Badge>
              </div>
            </div>

            {/* Alerta de Documentos Faltantes quando o usuário tentar enviar ou houver pendência */}
            {!docStatus.isComplete && (
              <div
                className={`rounded-lg p-3 text-xs border transition-colors ${
                  showValidationErrors
                    ? 'border-rose-400 bg-rose-50 text-rose-900'
                    : 'border-amber-200 bg-amber-50/70 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold mb-1">
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      showValidationErrors ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <span>
                    {showValidationErrors
                      ? 'ENVIO BLOQUEADO — FALTAM DOCUMENTOS OBRIGATÓRIOS:'
                      : 'DOCUMENTOS OBRIGATÓRIOS PENDENTES PARA ESTE AUXÍLIO:'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Para enviar este Requerimento de {metaTipo.nomeCurto}, fotografe com a câmera os
                  seguintes documentos pendentes:{' '}
                  <strong>{docStatus.missingDocs.map((d) => d.label).join(' · ')}</strong>.
                </p>
              </div>
            )}

            {/* Grid de captura dos documentos por foto */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {/* Doc Solicitante (Sempre obrigatório) */}
              <BenefitDocumentPhotoCapture
                label="Doc. de Identificação do Titular"
                description="RG ou CNH com foto do associado solicitante."
                file={fileSolicitante}
                onChange={setFileSolicitante}
                disabled={submitting}
                required
                filePrefix="doc_solicitante"
                hasErrorHighlight={showValidationErrors && !fileSolicitante}
              />

              {/* Funeral: Certidão de Óbito */}
              {tipo === 'funeral_conjuge' && (
                <BenefitDocumentPhotoCapture
                  label="Certidão de Óbito do Cônjuge"
                  description="Certidão de óbito expedida pelo cartório de registro civil."
                  file={fileObito}
                  onChange={setFileObito}
                  disabled={submitting}
                  required
                  filePrefix="doc_certidao_obito"
                  hasErrorHighlight={showValidationErrors && !fileObito}
                />
              )}

              {/* Funeral: Certidão de Casamento ou União Estável */}
              {tipo === 'funeral_conjuge' && (
                <BenefitDocumentPhotoCapture
                  label="Certidão de Casamento / União Estável"
                  description="Comprovação do vínculo conjugal ou declaração formal de união estável."
                  file={fileCasamento}
                  onChange={setFileCasamento}
                  disabled={submitting}
                  required
                  filePrefix="doc_casamento_uniao"
                  hasErrorHighlight={showValidationErrors && !fileCasamento}
                />
              )}

              {/* Natalidade: Certidão de Nascimento */}
              {tipo === 'natalidade' && (
                <BenefitDocumentPhotoCapture
                  label="Certidão de Nascimento do Filho(a)"
                  description="Certidão de nascimento da criança constando o associado na filiação."
                  file={fileNascimento}
                  onChange={setFileNascimento}
                  disabled={submitting}
                  required
                  filePrefix="doc_certidao_nascimento"
                  hasErrorHighlight={showValidationErrors && !fileNascimento}
                />
              )}

              {/* Solidariedade: Boletim de Ocorrência */}
              {tipo === 'solidariedade' && (
                <BenefitDocumentPhotoCapture
                  label="Boletim de Ocorrência Policial (B.O.)"
                  description="Registro policial oficial (B.O.) ou Laudo comprobatório do sinistro/fato."
                  file={fileBoletim}
                  onChange={setFileBoletim}
                  disabled={submitting}
                  required
                  filePrefix="doc_boletim_ocorrencia"
                  hasErrorHighlight={showValidationErrors && !fileBoletim}
                />
              )}

              {/* Anexo Complementar Opcional por Foto (ex: notas funerárias, fotos do sinistro) */}
              <BenefitDocumentPhotoCapture
                label="Comprovante Complementar (Opcional)"
                description="Nota fiscal, laudo médico ou foto adicional relacionada ao fato."
                file={fileOutrosFoto}
                onChange={setFileOutrosFoto}
                disabled={submitting}
                required={false}
                filePrefix="doc_complementar"
              />
            </div>
          </div>

          {/* SESSÃO 5: ASSINATURA OBRIGATÓRIA DO SOLICITANTE */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-1.5 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <FileCheck className="h-4 w-4 text-teal-700" />
                5. Termo de Declaração e Assinatura Obrigatória do Solicitante
              </h3>
              <Badge
                variant={assinaturaDataUrl ? 'default' : 'destructive'}
                className={
                  assinaturaDataUrl ? 'bg-emerald-600 text-white text-[10px]' : 'text-[10px]'
                }
              >
                {assinaturaDataUrl ? 'Assinatura Coletada' : 'Assinatura Obrigatória'}
              </Badge>
            </div>

            <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3 text-xs text-amber-900 leading-relaxed">
              <p className="font-semibold mb-1">Declaração de Veracidade e Responsabilidade:</p>
              <p className="text-[11px] text-amber-800">
                Eu, <strong>{member.nome}</strong>, CPF <strong>{formatCpf(member.cpf)}</strong>,
                declaro para os devidos fins que as informações prestadas e os documentos
                comprobatórios anexados a este requerimento são autênticos e expressam a verdade,
                estando ciente das penalidades estatutárias e legais aplicáveis em caso de
                declaração inverídica.
              </p>
            </div>

            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
              <SignatureCanvas
                onSaveSignature={(_blob, dataUrl) => setAssinaturaDataUrl(dataUrl || '')}
                disabled={submitting}
              />
            </div>
          </div>

          <DialogFooter className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-500">
              {docStatus.isComplete ? (
                <span className="text-emerald-700 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Todos os documentos exigidos foram fotografados com a marca d&apos;água oficial.
                </span>
              ) : (
                <span className="text-amber-800 font-medium flex items-center gap-1">
                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                  Botão de envio bloqueado enquanto faltar qualquer documento (
                  {docStatus.attachedCount} de {docStatus.total} anexados).
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  submitting ||
                  !dataFato ||
                  !deadlineCheck.isValid ||
                  !docStatus.isComplete ||
                  !assinaturaDataUrl
                }
                title={
                  !docStatus.isComplete
                    ? `Anexe todos os ${docStatus.total} documentos obrigatórios por foto para liberar o envio.`
                    : !assinaturaDataUrl
                      ? 'Desenhe sua assinatura no campo acima para liberar o envio.'
                      : undefined
                }
                className="bg-teal-800 text-white hover:bg-teal-900 shadow-sm gap-2 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed"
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
