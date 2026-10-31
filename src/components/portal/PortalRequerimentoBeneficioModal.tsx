import React, { useState } from 'react'
import {
  FileText,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Cross,
  Baby,
  HeartHandshake,
  DollarSign,
  PenTool,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SignatureCanvas } from '@/components/SignatureCanvas'
import { BenefitRequestTipo } from '@/types/association'
import { submitBenefitPortal } from '@/services/portalServices'

interface PortalRequerimentoBeneficioModalProps {
  isOpen: boolean
  onClose: () => void
  member: {
    id: string
    nome: string
    cpf: string
    adesao?: string
  }
  initialTipo?: BenefitRequestTipo
}

export function PortalRequerimentoBeneficioModal({
  isOpen,
  onClose,
  member,
  initialTipo = 'funeral_conjuge',
}: PortalRequerimentoBeneficioModalProps) {
  const [tipo, setTipo] = useState<BenefitRequestTipo>(initialTipo)
  const [dataFato, setDataFato] = useState('')
  const [descricaoFato, setDescricaoFato] = useState('')
  const [valorSolicitado, setValorSolicitado] = useState('')

  // Funeral cônjuge
  const [nomeConjuge, setNomeConjuge] = useState('')
  const [cpfConjuge, setCpfConjuge] = useState('')
  const [dataFalecimento, setDataFalecimento] = useState('')

  // Natalidade
  const [nomeFilho, setNomeFilho] = useState('')
  const [nomeMae, setNomeMae] = useState('')
  const [dataNascimentoFilho, setDataNascimentoFilho] = useState('')

  // Solidariedade
  const [tipoOcorrencia, setTipoOcorrencia] = useState('')
  const [numeroBoletim, setNumeroBoletim] = useState('')

  // Dados bancários / PIX
  const [chavePix, setChavePix] = useState('')
  const [tipoChavePix, setTipoChavePix] = useState('cpf')
  const [banco, setBanco] = useState('')
  const [agencia, setAgencia] = useState('')
  const [conta, setConta] = useState('')

  // Arquivos
  const [docSolicitante, setDocSolicitante] = useState<File | null>(null)
  const [docObito, setDocObito] = useState<File | null>(null)
  const [docCasamento, setDocCasamento] = useState<File | null>(null)
  const [docNascimento, setDocNascimento] = useState<File | null>(null)
  const [docBoletim, setDocBoletim] = useState<File | null>(null)

  // Assinatura
  const [signatureBlob, setSignatureBlob] = useState<Blob | null>(null)
  const [signatureEmpty, setSignatureEmpty] = useState(true)

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successProtocolo, setSuccessProtocolo] = useState<string | null>(null)

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!dataFato) {
      setErrorMsg('Informe a data da ocorrência/fato.')
      return
    }

    if (!docSolicitante) {
      setErrorMsg('Foto do documento de identificação (RG/CNH) com foto é obrigatória.')
      return
    }

    if (signatureEmpty || !signatureBlob) {
      setErrorMsg('A assinatura digital do solicitante é obrigatória.')
      return
    }

    if (tipo === 'funeral_conjuge') {
      if (!nomeConjuge.trim()) {
        setErrorMsg('Informe o nome do cônjuge falecido.')
        return
      }
      if (!docObito) {
        setErrorMsg('Foto da Certidão de Óbito é obrigatória.')
        return
      }
      if (!docCasamento) {
        setErrorMsg('Foto da Certidão de Casamento ou Declaração de União Estável é obrigatória.')
        return
      }
    } else if (tipo === 'natalidade') {
      if (!nomeFilho.trim()) {
        setErrorMsg('Informe o nome da criança.')
        return
      }
      if (!docNascimento) {
        setErrorMsg('Foto da Certidão de Nascimento é obrigatória.')
        return
      }
    } else if (tipo === 'solidariedade') {
      if (!docBoletim) {
        setErrorMsg('Foto do Boletim de Ocorrência (B.O.) ou Laudo Oficial é obrigatória.')
        return
      }
    }

    setSubmitting(true)
    try {
      const created = await submitBenefitPortal({
        tipo,
        memberId: member.id,
        memberCpf: member.cpf,
        memberNome: member.nome,
        memberAdesao: member.adesao,
        dataFato,
        descricaoFato: descricaoFato.trim(),
        valorSolicitado: valorSolicitado ? parseFloat(valorSolicitado) : undefined,
        nomeConjuge: nomeConjuge.trim(),
        cpfConjuge: cpfConjuge.trim(),
        dataFalecimento: dataFalecimento || dataFato,
        nomeFilho: nomeFilho.trim(),
        nomeMae: nomeMae.trim(),
        dataNascimentoFilho: dataNascimentoFilho || dataFato,
        tipoOcorrencia: tipoOcorrencia.trim(),
        numeroBoletim: numeroBoletim.trim(),
        chavePix: chavePix.trim(),
        tipoChavePix,
        banco: banco.trim(),
        agencia: agencia.trim(),
        conta: conta.trim(),
        docSolicitante,
        docObito: docObito || undefined,
        docCasamentoUniao: docCasamento || undefined,
        docNascimento: docNascimento || undefined,
        docBoletimOcorrencia: docBoletim || undefined,
        assinaturaFile: signatureBlob,
      })

      setSuccessProtocolo(created.id)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar requerimento.'
      setErrorMsg(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-teal-800 to-teal-900 px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-white/10 p-2">
              <FileText className="h-6 w-6 text-teal-200" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Requerimento de Benefício</h2>
              <p className="text-xs text-teal-100">
                Funeral Cônjuge • Auxílio Natalidade • Solidariedade
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-teal-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Conteúdo com scroll */}
        <div className="flex-1 overflow-y-auto p-6">
          {successProtocolo ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-10 w-10" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">Requerimento Protocolado!</h3>
                <p className="text-sm text-slate-600 mt-1">
                  Seu pedido de benefício foi enviado com sucesso e encaminhado para a fila de{' '}
                  <span className="font-semibold text-teal-800">Triagem Documental</span> com origem
                  Portal.
                </p>
              </div>

              <div className="mx-auto max-w-sm rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
                <p className="text-xs text-emerald-800 uppercase font-semibold">
                  Número de Protocolo
                </p>
                <p className="font-mono text-base font-bold text-slate-900 mt-1">
                  {successProtocolo}
                </p>
                <p className="text-[11px] text-slate-500 mt-2">
                  A equipe da Associação revisará os documentos para encaminhamento à aprovação da
                  Diretoria.
                </p>
              </div>

              <Button type="button" onClick={onClose} className="bg-teal-800 text-white">
                Fechar
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Associado Identificado (Apenas Nome e CPF, sem dados sensíveis) */}
              <div className="rounded-lg border border-teal-100 bg-teal-50/60 p-3 text-xs text-teal-900">
                <span>
                  Requerente Titular: <strong>{member.nome}</strong> • CPF: {member.cpf}
                </span>
              </div>

              {/* Escolha do Benefício */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Modalidade do Benefício <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setTipo('funeral_conjuge')}
                    className={`p-2.5 rounded-xl border text-left text-xs flex items-center gap-2 transition-all ${
                      tipo === 'funeral_conjuge'
                        ? 'border-teal-700 bg-teal-50 text-teal-900 font-bold ring-2 ring-teal-700/20'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <Cross className="h-4 w-4 text-teal-700 shrink-0" />
                    <span>Funeral Cônjuge</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipo('natalidade')}
                    className={`p-2.5 rounded-xl border text-left text-xs flex items-center gap-2 transition-all ${
                      tipo === 'natalidade'
                        ? 'border-pink-600 bg-pink-50 text-pink-900 font-bold ring-2 ring-pink-600/20'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <Baby className="h-4 w-4 text-pink-600 shrink-0" />
                    <span>Auxílio Natalidade</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTipo('solidariedade')}
                    className={`p-2.5 rounded-xl border text-left text-xs flex items-center gap-2 transition-all ${
                      tipo === 'solidariedade'
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900 font-bold ring-2 ring-emerald-700/20'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <HeartHandshake className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span>Solidariedade</span>
                  </button>
                </div>
              </div>

              {/* Data do Fato / Ocorrência */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Data do Fato / Ocorrência <span className="text-red-500">*</span>
                  </label>
                  <Input
                    type="date"
                    value={dataFato}
                    onChange={(e) => setDataFato(e.target.value)}
                    max={new Date().toISOString().substring(0, 10)}
                    className="h-9 text-xs"
                    required
                  />
                  <span className="text-[10px] text-slate-500">
                    Carência: 180 dias • Prescrição: 12 meses (30 dias Solidariedade)
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Valor de Referência Pretendido (R$)
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    placeholder="0,00 (Definido na aprovação)"
                    value={valorSolicitado}
                    onChange={(e) => setValorSolicitado(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
              </div>

              {/* Campos específicos: Funeral Cônjuge */}
              {tipo === 'funeral_conjuge' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                  <h4 className="text-xs font-bold text-slate-800">Dados do Cônjuge Falecido</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Nome do Cônjuge <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="text"
                        placeholder="Nome completo do cônjuge"
                        value={nomeConjuge}
                        onChange={(e) => setNomeConjuge(e.target.value)}
                        className="h-9 text-xs"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">CPF do Cônjuge</label>
                      <Input
                        type="text"
                        placeholder="000.000.000-00"
                        value={cpfConjuge}
                        onChange={(e) => setCpfConjuge(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Campos específicos: Natalidade */}
              {tipo === 'natalidade' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                  <h4 className="text-xs font-bold text-slate-800">Dados do Filho(a)</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Nome da Criança <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="text"
                        placeholder="Nome completo do recém-nascido"
                        value={nomeFilho}
                        onChange={(e) => setNomeFilho(e.target.value)}
                        className="h-9 text-xs"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Nome da Mãe</label>
                      <Input
                        type="text"
                        placeholder="Nome completo da mãe"
                        value={nomeMae}
                        onChange={(e) => setNomeMae(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Campos específicos: Solidariedade */}
              {tipo === 'solidariedade' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                  <h4 className="text-xs font-bold text-slate-800">Dados da Ocorrência</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Tipo de Ocorrência / Sinistro
                      </label>
                      <Input
                        type="text"
                        placeholder="Ex: Incêndio, desastre natural, etc."
                        value={tipoOcorrencia}
                        onChange={(e) => setTipoOcorrencia(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">
                        Número do B.O. / Laudo
                      </label>
                      <Input
                        type="text"
                        placeholder="Nº Boletim de Ocorrência"
                        value={numeroBoletim}
                        onChange={(e) => setNumeroBoletim(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Dados para Recebimento (PIX / Bancário) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  Dados para Crédito do Benefício (se aprovado)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Chave PIX</label>
                    <Input
                      type="text"
                      placeholder="Chave PIX do associado"
                      value={chavePix}
                      onChange={(e) => setChavePix(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Tipo da Chave</label>
                    <select
                      value={tipoChavePix}
                      onChange={(e) => setTipoChavePix(e.target.value)}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs"
                    >
                      <option value="cpf">CPF</option>
                      <option value="email">E-mail</option>
                      <option value="telefone">Telefone</option>
                      <option value="aleatoria">Chave Aleatória</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Upload de Documentos com Marca d'Água */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  Documentação Obrigatória (Fotos ou PDF)
                </h4>
                <p className="text-[11px] text-slate-500">
                  Fotos recebem marca d&apos;água de segurança automaticamente antes do envio.
                </p>

                <div className="space-y-2 pt-1">
                  <div>
                    <label className="block text-xs text-slate-700 mb-1">
                      1. Documento de Identificação com foto (RG/CNH){' '}
                      <span className="text-red-500">*</span>
                    </label>
                    <Input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setDocSolicitante(e.target.files?.[0] || null)}
                      className="text-xs"
                      required
                    />
                  </div>

                  {tipo === 'funeral_conjuge' && (
                    <>
                      <div>
                        <label className="block text-xs text-slate-700 mb-1">
                          2. Certidão de Óbito do Cônjuge <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={(e) => setDocObito(e.target.files?.[0] || null)}
                          className="text-xs"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-700 mb-1">
                          3. Certidão de Casamento ou Declaração de União Estável{' '}
                          <span className="text-red-500">*</span>
                        </label>
                        <Input
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={(e) => setDocCasamento(e.target.files?.[0] || null)}
                          className="text-xs"
                          required
                        />
                      </div>
                    </>
                  )}

                  {tipo === 'natalidade' && (
                    <div>
                      <label className="block text-xs text-slate-700 mb-1">
                        2. Certidão de Nascimento da Criança <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={(e) => setDocNascimento(e.target.files?.[0] || null)}
                        className="text-xs"
                        required
                      />
                    </div>
                  )}

                  {tipo === 'solidariedade' && (
                    <div>
                      <label className="block text-xs text-slate-700 mb-1">
                        2. Boletim de Ocorrência (B.O.) ou Laudo Oficial{' '}
                        <span className="text-red-500">*</span>
                      </label>
                      <Input
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={(e) => setDocBoletim(e.target.files?.[0] || null)}
                        className="text-xs"
                        required
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Assinatura do Requerente */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <PenTool className="h-3.5 w-3.5 text-teal-700" />
                    Assinatura Digital do Associado Titular <span className="text-red-500">*</span>
                  </h4>
                </div>
                <p className="text-[11px] text-slate-500">
                  Assine com o dedo ou mouse no quadro abaixo para validar o requerimento.
                </p>

                <div className="border border-slate-300 rounded-lg overflow-hidden bg-white p-2">
                  <SignatureCanvas
                    onSaveSignature={(blob) => {
                      setSignatureBlob(blob)
                      setSignatureEmpty(!blob)
                    }}
                  />
                </div>
              </div>

              {/* Observações Complementares */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Relato ou Informações Adicionais
                </label>
                <Textarea
                  placeholder="Acrescente detalhes sobre o fato, se necessário..."
                  value={descricaoFato}
                  onChange={(e) => setDescricaoFato(e.target.value)}
                  className="text-xs resize-none h-16"
                />
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="bg-teal-800 hover:bg-teal-900 text-white min-w-[140px]"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Enviando Requerimento...
                    </>
                  ) : (
                    'Protocolar Requerimento'
                  )}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
