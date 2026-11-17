import React, { useState } from 'react'
import {
  FileEdit,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  Upload,
  PenTool,
  Users2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SignatureCanvas } from '@/components/SignatureCanvas'
import { submitAtualizacaoCadastralPortal } from '@/services/portalServices'
import { normalizeCpf } from '@/lib/cpf'
import { fetchAddressByCep } from '@/services/viacep'

interface PortalAtualizacaoCadastralModalProps {
  isOpen: boolean
  onClose: () => void
  member: {
    id: string
    nome: string
    cpf: string
    categoria?: number
    valormensal?: number
  }
}

interface NovoDependenteItem {
  nome: string
  cpf_dep: string
  data_nascimento: string
  grau_parentesco: string
  situacao: string
  telefone: string
  email: string
}

export function PortalAtualizacaoCadastralModal({
  isOpen,
  onClose,
  member,
}: PortalAtualizacaoCadastralModalProps) {
  // Pré-preenchido SOMENTE com nome e CPF (sem expor endereço, telefone ou dependentes prévios)
  const [telefone, setTelefone] = useState('')
  const [email, setEmail] = useState('')
  const [cep, setCep] = useState('')
  const [endereco, setEndereco] = useState('')
  const [numero, setNumero] = useState('')
  const [compl, setCompl] = useState('')
  const [bairro, setBairro] = useState('')
  const [cidade, setCidade] = useState('')
  const [estado, setEstado] = useState('')

  // Forma de desconto e dados bancários opcionais
  const [formadesconto, setFormadesconto] = useState('1')
  const [banco, setBanco] = useState('')
  const [agencia, setAgencia] = useState('')
  const [dgagen, setDgagen] = useState('')
  const [conta, setConta] = useState('')
  const [dgconta, setDgconta] = useState('')

  // Dependentes a atualizar/adicionar
  const [dependentes, setDependentes] = useState<NovoDependenteItem[]>([])

  // Documentos anexados
  const [documentoFoto, setDocumentoFoto] = useState<File | null>(null)
  const [selfieDocumento, setSelfieDocumento] = useState<File | null>(null)

  // Assinatura
  const [signatureBlob, setSignatureBlob] = useState<Blob | null>(null)
  const [signatureEmpty, setSignatureEmpty] = useState(true)

  const [searchingCep, setSearchingCep] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successProtocolo, setSuccessProtocolo] = useState<string | null>(null)

  if (!isOpen) return null

  const handleCepLookup = async (cepInput: string) => {
    const cleanCep = cepInput.replace(/\D/g, '')
    setCep(cleanCep)
    if (cleanCep.length === 8) {
      setSearchingCep(true)
      try {
        const addr = await fetchAddressByCep(cleanCep)
        if (addr) {
          setEndereco(addr.logradouro || '')
          setBairro(addr.bairro || '')
          setCidade(addr.localidade || '')
          setEstado(addr.uf || '')
        }
      } catch {
        /* intentionally ignored */
      } finally {
        setSearchingCep(false)
      }
    }
  }

  const handleAddDependente = () => {
    setDependentes((prev) => [
      ...prev,
      {
        nome: '',
        cpf_dep: '',
        data_nascimento: '',
        grau_parentesco: 'C', // Cônjuge padrão
        situacao: 'D',
        telefone: '',
        email: '',
      },
    ])
  }

  const handleUpdateDependente = (index: number, field: keyof NovoDependenteItem, val: string) => {
    setDependentes((prev) => {
      const copy = [...prev]
      copy[index] = { ...copy[index], [field]: val }
      return copy
    })
  }

  const handleRemoveDependente = (index: number) => {
    setDependentes((prev) => prev.filter((_, i) => i !== index))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (signatureEmpty || !signatureBlob) {
      setErrorMsg('A assinatura digital é obrigatória para protocolar a atualização.')
      return
    }

    setSubmitting(true)
    try {
      const created = await submitAtualizacaoCadastralPortal({
        cpf: member.cpf,
        nome: member.nome,
        categoria: member.categoria,
        valormensal: member.valormensal,
        telefone: telefone.trim(),
        email: email.trim(),
        cep: cep.trim(),
        endereco: endereco.trim(),
        numero: numero.trim(),
        compl: compl.trim(),
        bairro: bairro.trim(),
        cidade: cidade.trim(),
        estado: estado.trim(),
        formadesconto: formadesconto ? parseInt(formadesconto, 10) : 1,
        banco: banco.trim(),
        agencia: agencia.trim(),
        dgagen: dgagen.trim(),
        conta: conta.trim(),
        dgconta: dgconta.trim(),
        dependentes: dependentes.filter((d) => d.nome.trim().length > 0),
        assinaturaFile: signatureBlob,
        documentoFotoFile: documentoFoto || undefined,
        selfieDocumentoFile: selfieDocumento || undefined,
      })

      setSuccessProtocolo(created.id)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar atualização cadastral.'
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
              <FileEdit className="h-6 w-6 text-teal-200" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Atualização Cadastral</h2>
              <p className="text-xs text-teal-100">
                Formulário oficial para análise da equipe de atendimento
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
                <h3 className="text-xl font-bold text-slate-900">
                  Solicitação de Atualização Enviada!
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  Seu pedido foi registrado na fila de{' '}
                  <span className="font-semibold text-teal-800">Adesões e Atualizações</span> com
                  origem Portal.
                </p>
              </div>

              <div className="mx-auto max-w-sm rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-center">
                <p className="text-xs text-emerald-800 uppercase font-semibold">
                  Protocolo da Ficha
                </p>
                <p className="font-mono text-base font-bold text-slate-900 mt-1">
                  {successProtocolo}
                </p>
                <p className="text-[11px] text-slate-500 mt-2">
                  Por segurança e conformidade estatutária, a alteração cadastral passará por
                  revisão documental antes de ser homologada.
                </p>
              </div>

              <Button type="button" onClick={onClose} className="bg-teal-800 text-white">
                Fechar
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Associado Identificado (Apenas Nome e CPF pré-preenchidos) */}
              <div className="rounded-lg border border-teal-100 bg-teal-50/60 p-3 text-xs text-teal-900">
                <span>
                  Associado Titular: <strong>{member.nome}</strong> • CPF: {member.cpf}
                </span>
              </div>

              {/* Contatos Atualizados */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">Contatos Atualizados</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      Telefone / Celular (WhatsApp)
                    </label>
                    <Input
                      type="tel"
                      placeholder="(00) 00000-0000"
                      value={telefone}
                      onChange={(e) => setTelefone(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">E-mail Principal</label>
                    <Input
                      type="email"
                      placeholder="seu.email@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Endereço Atualizado */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-800">Endereço Residencial</h4>
                  {searchingCep && (
                    <span className="text-[10px] text-teal-700 flex items-center gap-1">
                      <Loader2 className="h-3 w-3 animate-spin" /> Buscando CEP...
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1">
                    <label className="block text-xs text-slate-600 mb-1">CEP</label>
                    <Input
                      type="text"
                      placeholder="00000-000"
                      value={cep}
                      maxLength={9}
                      onChange={(e) => handleCepLookup(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs text-slate-600 mb-1">Logradouro / Rua</label>
                    <Input
                      type="text"
                      placeholder="Rua, Avenida, Praça..."
                      value={endereco}
                      onChange={(e) => setEndereco(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Número</label>
                    <Input
                      type="text"
                      placeholder="Nº"
                      value={numero}
                      onChange={(e) => setNumero(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Complemento</label>
                    <Input
                      type="text"
                      placeholder="Apto, Bloco..."
                      value={compl}
                      onChange={(e) => setCompl(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Bairro</label>
                    <Input
                      type="text"
                      placeholder="Bairro"
                      value={bairro}
                      onChange={(e) => setBairro(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-xs text-slate-600 mb-1">Cidade</label>
                    <Input
                      type="text"
                      placeholder="Cidade"
                      value={cidade}
                      onChange={(e) => setCidade(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">UF</label>
                    <Input
                      type="text"
                      placeholder="SP"
                      maxLength={2}
                      value={estado}
                      onChange={(e) => setEstado(e.target.value.toUpperCase())}
                      className="h-9 text-xs uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* Dependentes / Beneficiários a Atualizar ou Incluir */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Users2 className="h-3.5 w-3.5 text-teal-700" />
                      Dependentes e Beneficiários (Cônjuge / Filhos &lt; 18)
                    </h4>
                    <p className="text-[10px] text-slate-500">
                      Informe dependentes que deseja cadastrar ou atualizar.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddDependente}
                    className="text-xs gap-1 border-teal-700 text-teal-800 hover:bg-teal-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Adicionar Dependente
                  </Button>
                </div>

                {dependentes.length === 0 ? (
                  <p className="text-xs text-slate-500 italic bg-white p-3 rounded border text-center">
                    Nenhum dependente informado para inclusão/alteração.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {dependentes.map((dep, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs relative"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-700">
                            Dependente #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveDependente(idx)}
                            className="text-red-500 hover:text-red-700 p-1"
                            title="Remover dependente"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              Nome Completo <span className="text-red-500">*</span>
                            </label>
                            <Input
                              type="text"
                              value={dep.nome}
                              onChange={(e) =>
                                handleUpdateDependente(idx, 'nome', e.target.value.toUpperCase())
                              }
                              className="h-8 text-xs"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              CPF do Dependente
                            </label>
                            <Input
                              type="text"
                              value={dep.cpf_dep}
                              onChange={(e) =>
                                handleUpdateDependente(idx, 'cpf_dep', normalizeCpf(e.target.value))
                              }
                              placeholder="000.000.000-00"
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              Data de Nascimento <span className="text-red-500">*</span>
                            </label>
                            <Input
                              type="date"
                              value={dep.data_nascimento}
                              onChange={(e) =>
                                handleUpdateDependente(idx, 'data_nascimento', e.target.value)
                              }
                              className="h-8 text-xs"
                              required
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-slate-500 mb-0.5">
                              Grau de Parentesco
                            </label>
                            <select
                              value={dep.grau_parentesco}
                              onChange={(e) =>
                                handleUpdateDependente(idx, 'grau_parentesco', e.target.value)
                              }
                              className="h-8 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                            >
                              <option value="C">Cônjuge / Companheiro(a)</option>
                              <option value="F">Filho(a) menor de 18</option>
                              <option value="O">Outro</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Documento de Identificação */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <h4 className="text-xs font-bold text-slate-800">
                  Comprovante de Identificação (Opcional, agiliza a aprovação)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">Foto do Documento</label>
                    <Input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={(e) => setDocumentoFoto(e.target.files?.[0] || null)}
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      Selfie com Documento
                    </label>
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setSelfieDocumento(e.target.files?.[0] || null)}
                      className="text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Assinatura Digital Obrigatória */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <PenTool className="h-3.5 w-3.5 text-teal-700" />
                  Assinatura do Associado Titular <span className="text-red-500">*</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Assine abaixo para autenticar as declarações e alterações solicitadas.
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
                      Enviando Solicitação...
                    </>
                  ) : (
                    'Enviar Atualização Cadastral'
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
