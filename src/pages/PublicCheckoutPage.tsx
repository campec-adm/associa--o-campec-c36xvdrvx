import React, { useState, useEffect, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  CreditCard,
  QrCode,
  FileText,
  Copy,
  Check,
  ExternalLink,
  Search,
  Loader2,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Calendar,
  User,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  Building2,
  Clock,
  Sparkles,
  Phone,
  Mail,
  Zap,
} from 'lucide-react'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import {
  consultarAssociadoCheckout,
  criarCheckoutAsaas,
  criarCheckoutStripe,
  consultarSessaoStripe,
  CheckoutConsultarResponse,
  CheckoutCreateResponse,
  StripeCheckoutCreateResponse,
  StripeSessionCheckResponse,
} from '@/services/checkout'
import { formatMotivoExclusao } from '@/lib/constants/exclusions'

export default function PublicCheckoutPage() {
  const [searchParams] = useSearchParams()

  // Passo ativo: 1 (identificação e seleção da mensalidade), 2 (forma de pagamento e confirmação), 3 (resultado Pix/Boleto)
  const [step, setStep] = useState<1 | 2 | 3>(1)

  // Step 1: Consulta de CPF
  const [cpfInput, setCpfInput] = useState('')
  const [isConsulting, setIsConsulting] = useState(false)
  const [consultError, setConsultError] = useState<string | null>(null)
  const [consultData, setConsultData] = useState<CheckoutConsultarResponse | null>(null)
  const [selectedPaymentId, setSelectedPaymentId] = useState<string>('auto')

  // Step 2: Dados e Forma de Pagamento
  const [billingType, setBillingType] = useState<'PIX' | 'BOLETO' | 'CARD'>('PIX')
  const [payerNome, setPayerNome] = useState('')
  const [payerEmail, setPayerEmail] = useState('')
  const [payerTelefone, setPayerTelefone] = useState('')
  const [isCreatingPayment, setIsCreatingPayment] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)

  // Step 3: Cobrança gerada
  const [createdPayment, setCreatedPayment] = useState<CheckoutCreateResponse | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedLinha, setCopiedLinha] = useState(false)

  // Estado do retorno Stripe (?stripe_status=success|cancel)
  const [stripeReturnState, setStripeReturnState] = useState<StripeSessionCheckResponse | null>(
    null,
  )
  const [stripeReturnCpf, setStripeReturnCpf] = useState<string>('')
  const [stripeCancel, setStripeCancel] = useState(false)

  // Preencher CPF se passado por URL (?cpf=...) e tratar retorno do Stripe
  useEffect(() => {
    const urlCpf = searchParams.get('cpf')
    const stripeStatusParam = searchParams.get('stripe_status')
    const sessionIdParam = searchParams.get('session_id')
    const paymentIdParam = searchParams.get('payment_id')

    if (stripeStatusParam) {
      const clean = urlCpf ? normalizeCpf(urlCpf) : ''

      if (stripeStatusParam === 'cancel') {
        setStripeCancel(true)
        if (clean && clean.length === 11) {
          setCpfInput(formatCpf(clean))
          setStripeReturnCpf(clean)
        }
      } else {
        setStripeCancel(false)
        consultarSessaoStripe(sessionIdParam || '', paymentIdParam || '')
          .then((res) => {
            setStripeReturnState(res)
            if (clean && clean.length === 11) {
              setCpfInput(formatCpf(clean))
              setStripeReturnCpf(clean)
            }
          })
          .catch((err) => {
            console.error('Erro ao consultar retorno Stripe:', err)
          })
      }
    } else if (urlCpf) {
      const clean = normalizeCpf(urlCpf)
      if (clean && clean.length === 11) {
        setCpfInput(formatCpf(clean))
        handleAutoConsult(clean)
      }
    }
  }, [searchParams])

  const handleAutoConsult = async (cleanCpf: string) => {
    setIsConsulting(true)
    setConsultError(null)
    try {
      const res = await consultarAssociadoCheckout(cleanCpf)
      setConsultData(res)
      if (res.member) {
        setPayerNome(res.member.nome || '')
        setPayerEmail(res.member.email || '')
        setPayerTelefone(res.member.telefone || '')
      }
      if (res.openPayments && res.openPayments.length > 0) {
        setSelectedPaymentId(res.openPayments[0].id)
      } else {
        setSelectedPaymentId('auto')
      }
    } catch (err: any) {
      setConsultError(
        err?.message || 'Associado não encontrado ou falha na consulta. Verifique o CPF digitado.',
      )
    } finally {
      setIsConsulting(false)
    }
  }

  // Manipulador da consulta por CPF (Passo 1)
  const handleConsultSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setConsultError(null)
    setConsultData(null)

    const clean = normalizeCpf(cpfInput)
    if (!clean) {
      setConsultError('Por favor, digite o seu CPF.')
      return
    }
    if (!isValidCpf(clean)) {
      setConsultError('CPF inválido. Verifique os números e tente novamente.')
      return
    }

    setIsConsulting(true)
    try {
      const res = await consultarAssociadoCheckout(clean)
      setConsultData(res)
      if (res.member) {
        setPayerNome(res.member.nome || '')
        setPayerEmail(res.member.email || '')
        setPayerTelefone(res.member.telefone || '')
      }
      if (res.openPayments && res.openPayments.length > 0) {
        setSelectedPaymentId(res.openPayments[0].id)
      } else {
        setSelectedPaymentId('auto')
      }
    } catch (err: any) {
      setConsultError(
        err?.message ||
          'Associado não encontrado com este CPF. Confira os números ou procure a secretaria da associação.',
      )
    } finally {
      setIsConsulting(false)
    }
  }

  // Avançar para o passo 2
  const handleGoToStep2 = () => {
    const isExcluido =
      consultData?.excluido ||
      Boolean(consultData?.motivo_exclusao || consultData?.data_exclusao) ||
      Boolean(consultData?.member?.motivo_exclusao || consultData?.member?.data_exclusao)
    if (isExcluido) return

    setPaymentError(null)
    setStep(2)
  }

  // Voltar para o passo 1
  const handleBackToStep1 = () => {
    setStep(1)
  }

  // Obter detalhes da mensalidade selecionada
  const selectedPaymentObj = consultData?.openPayments?.find((p) => p.id === selectedPaymentId)
  const amountToPay = selectedPaymentObj
    ? selectedPaymentObj.valorFinal
    : consultData?.defaultMonthlyValue || 105

  // Gerar cobrança (Passo 2 -> Passo 3)
  const handleCreatePayment = async () => {
    const isExcluido =
      consultData?.excluido ||
      Boolean(consultData?.motivo_exclusao || consultData?.data_exclusao) ||
      Boolean(consultData?.member?.motivo_exclusao || consultData?.member?.data_exclusao)
    if (isExcluido) {
      setPaymentError('Associado excluído. Emissão de cobrança bloqueada.')
      return
    }

    if (!consultData?.member?.cpf) return

    setIsCreatingPayment(true)
    setPaymentError(null)

    try {
      if (billingType === 'CARD') {
        // Fluxo Stripe: criar Checkout Session e redirecionar usuário para url de pagamento seguro
        const stripePayload: any = {
          cpf: consultData.member.cpf,
          nome: payerNome || consultData.member.nome,
          email: payerEmail || consultData.member.email,
          telefone: payerTelefone || consultData.member.telefone,
          valor: amountToPay,
          origin: window.location.origin,
        }

        if (selectedPaymentId && selectedPaymentId !== 'auto') {
          stripePayload.paymentId = selectedPaymentId
        }

        const res = await criarCheckoutStripe(stripePayload)
        if (res.success && res.url) {
          window.location.href = res.url
          return
        }
        setPaymentError(res.error || 'Não foi possível iniciar o pagamento com o Stripe.')
        return
      }

      const payload: any = {
        cpf: consultData.member.cpf,
        forma: billingType,
        nome: payerNome || consultData.member.nome,
        email: payerEmail || consultData.member.email,
        telefone: payerTelefone || consultData.member.telefone,
        valor: amountToPay,
      }

      if (selectedPaymentId && selectedPaymentId !== 'auto') {
        payload.paymentId = selectedPaymentId
      }

      const res = await criarCheckoutAsaas(payload)
      setCreatedPayment(res)
      setStep(3)
    } catch (err: any) {
      console.error('Erro ao gerar cobrança:', err)
      setPaymentError(
        err?.message ||
          'Falha ao gerar o código de pagamento com a operadora. Tente novamente em instantes.',
      )
    } finally {
      setIsCreatingPayment(false)
    }
  }

  // Copiar Pix Copia e Cola
  const handleCopyPix = () => {
    if (!createdPayment?.pixCopiaECola) return
    navigator.clipboard.writeText(createdPayment.pixCopiaECola)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2500)
  }

  // Copiar Linha Digitável do Boleto
  const handleCopyBoletoLine = () => {
    if (!createdPayment?.linhaDigitavel) return
    navigator.clipboard.writeText(createdPayment.linhaDigitavel)
    setCopiedLinha(true)
    setTimeout(() => setCopiedLinha(false), 2500)
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between font-sans text-slate-800">
      {/* Topo Público Oficial - Padrão CAMPEC */}
      <header className="bg-[#0F3A4D] border-b border-teal-900/30 text-white shadow-sm sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-3 sm:py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-lg bg-white/10 p-1 flex items-center justify-center backdrop-blur-sm border border-white/10 shadow-inner">
              <img
                src="/logo-campec.png"
                alt="Logo CAMPEC"
                className="h-full w-auto object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-wide text-sm sm:text-base text-white">
                  SACCAMPEC
                </span>
                <span className="hidden sm:inline-block text-[11px] font-semibold bg-[#2E9E6B] text-white px-2 py-0.5 rounded-full">
                  Pagamento Online
                </span>
              </div>
              <p className="text-[11px] text-teal-200/80 leading-none mt-0.5">
                Associação Beneficente dos Policiais Militares
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/adesao"
              className="text-xs text-teal-100 hover:text-white underline hidden sm:inline-block"
            >
              Ficha de Adesão
            </Link>
            <Link
              to="/login"
              className="text-xs bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-md border border-white/20 transition-colors"
            >
              Acesso Restrito
            </Link>
          </div>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="max-w-3xl w-full mx-auto px-4 py-6 sm:py-10 flex-1">
        {/* Banner Informativo */}
        <div className="mb-6 text-center">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200 mb-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Checkout Seguro &bull; Baixa Automática Instantânea
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F3A4D] tracking-tight">
            Pagamento de Mensalidade
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto mt-1">
            Consulte sua mensalidade pelo CPF e pague com rapidez e total segurança via Pix, Boleto
            Bancário ou Cartão de Crédito (Stripe).
          </p>
        </div>

        {/* Indicador de Passos */}
        <div className="mb-8 max-w-md mx-auto">
          <div className="flex items-center justify-between relative">
            <div className="absolute left-6 right-6 top-1/2 -translate-y-1/2 h-0.5 bg-slate-200 z-0" />
            <div
              className="absolute left-6 top-1/2 -translate-y-1/2 h-0.5 bg-[#2E9E6B] transition-all duration-300 z-0"
              style={{
                width: step === 1 ? '0%' : step === 2 ? '50%' : '100%',
              }}
            />

            {/* Passo 1 */}
            <div className="relative z-10 flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-colors shadow-sm ${
                  step >= 1
                    ? 'bg-[#0F3A4D] text-white ring-4 ring-teal-50'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                1
              </div>
              <span className="text-[11px] font-medium text-slate-700 mt-1.5">Identificação</span>
            </div>

            {/* Passo 2 */}
            <div className="relative z-10 flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-colors shadow-sm ${
                  step >= 2
                    ? 'bg-[#0F3A4D] text-white ring-4 ring-teal-50'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                2
              </div>
              <span className="text-[11px] font-medium text-slate-700 mt-1.5">Pagamento</span>
            </div>

            {/* Passo 3 */}
            <div className="relative z-10 flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-colors shadow-sm ${
                  step === 3
                    ? 'bg-[#2E9E6B] text-white ring-4 ring-emerald-50'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                3
              </div>
              <span className="text-[11px] font-medium text-slate-700 mt-1.5">Conclusão</span>
            </div>
          </div>
        </div>

        {/* ========================================================
            PASSO 1: CONSULTA DE CPF E SELEÇÃO DE MENSALIDADE
           ======================================================== */}
        {step === 1 && (
          <div className="space-y-6">
            {/* Card de Busca de CPF */}
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                  <User className="h-5 w-5 text-teal-600" />
                  1. Localize seu cadastro de associado
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Informe o CPF do titular para consultar as mensalidades e gerar a cobrança.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-4">
                <form onSubmit={handleConsultSubmit} className="space-y-4">
                  {/* Mensagem de retorno do Stripe: cancelamento */}
                  {stripeCancel && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800 flex items-start gap-2.5">
                      <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      <div>
                        <p className="font-semibold">Pagamento via Stripe cancelado</p>
                        <p>
                          O checkout do cartão de crédito foi interrompido antes da conclusão.
                          Nenhuma cobrança foi processada. Você pode tentar novamente abaixo.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Mensagem de retorno do Stripe: sucesso / status da mensalidade */}
                  {stripeReturnState && !stripeCancel && (
                    <div
                      className={`rounded-lg border p-3.5 text-xs flex items-start gap-2.5 ${
                        stripeReturnState.payment?.status === 'pago'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      {stripeReturnState.payment?.status === 'pago' ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      )}
                      <div>
                        {stripeReturnState.payment?.status === 'pago' ? (
                          <>
                            <p className="font-bold text-sm text-emerald-900">
                              Pagamento confirmado com sucesso via Stripe!
                            </p>
                            <p className="mt-0.5">
                              A mensalidade{' '}
                              {stripeReturnState.payment?.mes_referencia
                                ? new Date(
                                    stripeReturnState.payment.mes_referencia,
                                  ).toLocaleDateString('pt-BR', {
                                    month: 'long',
                                    year: 'numeric',
                                    timeZone: 'UTC',
                                  })
                                : ''}{' '}
                              no valor de{' '}
                              <strong>
                                R$ {(stripeReturnState.payment?.valor || 0).toFixed(2)}
                              </strong>{' '}
                              foi baixada automaticamente e consta como <strong>PAGA</strong> no
                              sistema.
                            </p>
                            {stripeReturnState.payment?.data_pagamento && (
                              <p className="mt-1 text-[11px] text-emerald-700">
                                Data do pagamento:{' '}
                                {new Date(stripeReturnState.payment.data_pagamento).toLocaleString(
                                  'pt-BR',
                                )}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <p className="font-semibold text-amber-900">
                              Retorno do Stripe recebido, aguardando confirmação
                            </p>
                            <p className="mt-0.5">
                              Sua sessão de pagamento foi encontrada (status:{' '}
                              {stripeReturnState.stripeSession?.paymentStatus || 'processando'}),
                              mas a baixa ainda não foi confirmada. A confirmação ocorre
                              automaticamente em instantes via webhook do Stripe.
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="cpfInput" className="text-xs font-semibold text-slate-700">
                      CPF do Associado Titular <span className="text-red-500">*</span>
                    </Label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        id="cpfInput"
                        placeholder="000.000.000-00"
                        value={cpfInput}
                        maxLength={14}
                        onChange={(e) => setCpfInput(formatCpf(e.target.value))}
                        disabled={isConsulting}
                        className="h-11 font-mono text-base tracking-wider"
                      />
                      <Button
                        type="submit"
                        disabled={isConsulting || !cpfInput.trim()}
                        className="h-11 bg-[#0F3A4D] hover:bg-[#154e66] text-white px-6 font-semibold shrink-0 gap-2"
                      >
                        {isConsulting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Consultando...
                          </>
                        ) : (
                          <>
                            <Search className="h-4 w-4" />
                            Consultar Débitos
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {consultError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-start gap-2.5">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-500 mt-0.5" />
                      <div>
                        <p className="font-semibold">Não foi possível localizar:</p>
                        <p>{consultError}</p>
                      </div>
                    </div>
                  )}
                </form>
              </CardContent>
            </Card>

            {/* Resultado da Consulta: Dados do Associado e Mensalidades */}
            {consultData?.member &&
              (() => {
                const isExcluido =
                  consultData.excluido ||
                  Boolean(consultData.motivo_exclusao || consultData.data_exclusao) ||
                  Boolean(consultData.member.motivo_exclusao || consultData.member.data_exclusao)

                const rawMotivo = consultData.motivo_exclusao || consultData.member.motivo_exclusao
                const motivoStr = formatMotivoExclusao(rawMotivo)

                const rawDate = consultData.data_exclusao || consultData.member.data_exclusao
                let dataExclusaoFormatada = ''
                if (rawDate) {
                  const parsedDate = new Date(rawDate)
                  if (!isNaN(parsedDate.getTime())) {
                    dataExclusaoFormatada = parsedDate.toLocaleDateString('pt-BR')
                  }
                }

                return (
                  <div className="space-y-4">
                    {/* Banner de Associado Excluído (mesmo padrão da ficha de detalhes) */}
                    {isExcluido && (
                      <div className="rounded-xl border-2 border-rose-400 bg-rose-50/90 p-4 shadow-sm flex items-start gap-3.5 animate-in fade-in-50 duration-300">
                        <div className="rounded-full bg-rose-200/80 p-2 text-rose-700 shrink-0 mt-0.5">
                          <AlertCircle className="h-5 w-5" />
                        </div>
                        <div className="space-y-1">
                          <h3 className="text-sm font-bold text-rose-900">
                            Associado Excluído por {motivoStr}
                            {dataExclusaoFormatada ? ` em ${dataExclusaoFormatada}` : ''}
                          </h3>
                          <p className="text-xs text-rose-700">
                            Este associado encontra-se desvinculado do quadro associativo ativo. Não
                            é permitida a emissão de cobranças ou quitação de mensalidades pelo
                            portal público. Em caso de dúvidas ou para regularização do vínculo,
                            entre em contato com a secretaria da SACCAMPEC.
                          </p>
                        </div>
                      </div>
                    )}

                    <Card
                      className={`${isExcluido ? 'border-rose-200' : 'border-teal-200'} shadow-md bg-white animate-in fade-in-50 duration-300`}
                    >
                      <CardHeader
                        className={`${isExcluido ? 'bg-gradient-to-r from-rose-50/70 to-red-50/40 border-rose-100' : 'bg-gradient-to-r from-teal-50/70 to-emerald-50/40 border-teal-100'} pb-3 border-b`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {isExcluido ? (
                              <AlertCircle className="h-5 w-5 text-rose-600" />
                            ) : (
                              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                            )}
                            <div>
                              <CardTitle className="text-base text-[#0F3A4D]">
                                {consultData.member.nome}
                              </CardTitle>
                              <p className="text-xs text-slate-500 font-mono mt-0.5">
                                CPF: {formatCpf(consultData.member.cpf)} &bull; Vínculo:{' '}
                                <span className="capitalize">
                                  {consultData.member.vinculo || 'Associado'}
                                </span>
                              </p>
                            </div>
                          </div>
                          {isExcluido ? (
                            <Badge className="bg-rose-100 text-rose-800 border-rose-300 hover:bg-rose-100 font-bold">
                              ● Excluído
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-emerald-100 font-semibold">
                              ● Cadastro Ativo
                            </Badge>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="pt-4 space-y-4">
                        {isExcluido ? (
                          <div className="py-6 text-center space-y-3">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                              <AlertTriangle className="h-6 w-6" />
                            </div>
                            <div className="max-w-md mx-auto space-y-1">
                              <p className="font-bold text-sm text-slate-800">
                                Emissão de Pagamento Bloqueada
                              </p>
                              <p className="text-xs text-slate-500">
                                Como o associado está registrado como excluído no quadro
                                associativo, as mensalidades em aberto estão ocultas e as opções de
                                pagamento (Pix, Boleto Bancário e Cartão de Crédito) foram
                                desabilitadas.
                              </p>
                            </div>
                            <div className="pt-2">
                              <Link
                                to="/login"
                                className="text-xs text-teal-800 hover:text-teal-950 font-semibold underline inline-block"
                              >
                                Acessar área administrativa ou contatar a secretaria &rarr;
                              </Link>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Lista de Mensalidades em Aberto */}
                            <div>
                              <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2">
                                Selecione a mensalidade que deseja quitar:
                              </Label>

                              {consultData.openPayments && consultData.openPayments.length > 0 ? (
                                <div className="space-y-2.5">
                                  {consultData.openPayments.map((pay) => {
                                    const isSelected = selectedPaymentId === pay.id
                                    const dateObj = pay.mes_referencia
                                      ? new Date(pay.mes_referencia)
                                      : null
                                    const monthStr = dateObj
                                      ? dateObj.toLocaleDateString('pt-BR', {
                                          month: 'long',
                                          year: 'numeric',
                                        })
                                      : 'Mensalidade em aberto'

                                    return (
                                      <div
                                        key={pay.id}
                                        onClick={() => setSelectedPaymentId(pay.id)}
                                        className={`p-3.5 rounded-lg border cursor-pointer transition-all flex items-center justify-between ${
                                          isSelected
                                            ? 'border-[#2E9E6B] bg-[#E6F7EF]/40 ring-2 ring-[#2E9E6B]/30'
                                            : 'border-slate-200 hover:border-teal-300 bg-slate-50/50'
                                        }`}
                                      >
                                        <div className="flex items-center gap-3">
                                          <input
                                            type="radio"
                                            name="paymentRadio"
                                            checked={isSelected}
                                            onChange={() => setSelectedPaymentId(pay.id)}
                                            className="h-4 w-4 text-[#2E9E6B] focus:ring-[#2E9E6B] border-slate-300"
                                          />
                                          <div>
                                            <div className="font-semibold text-sm text-slate-800 capitalize flex items-center gap-2">
                                              <Calendar className="h-3.5 w-3.5 text-teal-600" />
                                              {monthStr}
                                            </div>
                                            <div className="text-xs text-slate-500 mt-0.5">
                                              Forma cadastrada: {pay.forma_cobranca || 'Boleto'}
                                            </div>
                                          </div>
                                        </div>

                                        <div className="text-right">
                                          <div className="text-base font-extrabold text-[#0F3A4D]">
                                            R$ {pay.valorFinal.toFixed(2)}
                                          </div>
                                          <div>
                                            {pay.status === 'atrasado' ? (
                                              <Badge className="bg-red-100 text-red-800 text-[10px] px-1.5 py-0">
                                                Atrasada
                                              </Badge>
                                            ) : (
                                              <Badge className="bg-amber-100 text-amber-800 text-[10px] px-1.5 py-0">
                                                Pendente
                                              </Badge>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              ) : (
                                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                                  <div className="flex items-start gap-2.5">
                                    <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                                    <div>
                                      <p className="font-bold text-sm text-emerald-900 mb-0.5">
                                        Nenhuma mensalidade vencida ou pendente no momento!
                                      </p>
                                      <p className="text-slate-600">
                                        Seus pagamentos anteriores estão em dia. Deseja antecipar ou
                                        emitir a mensalidade do mês vigente?
                                      </p>
                                      <div className="mt-3 p-3 bg-white rounded border border-emerald-200 flex items-center justify-between">
                                        <span className="font-semibold text-slate-700">
                                          Mensalidade Corrente SACCAMPEC
                                        </span>
                                        <span className="text-base font-bold text-[#0F3A4D]">
                                          R$ {(consultData.defaultMonthlyValue || 105).toFixed(2)}
                                        </span>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Botão de Prosseguir */}
                            <div className="pt-2 flex justify-end">
                              <Button
                                onClick={handleGoToStep2}
                                className="h-11 bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold px-8 shadow gap-2 text-sm w-full sm:w-auto"
                              >
                                Avançar para Pagamento
                                <ArrowRight className="h-4 w-4" />
                              </Button>
                            </div>
                          </>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                )
              })()}
          </div>
        )}

        {/* ========================================================
            PASSO 2: ESCOLHA DA FORMA DE PAGAMENTO E DADOS
           ======================================================== */}
        {step === 2 && consultData?.member && (
          <div className="space-y-6">
            <Card className="border-slate-200 shadow-sm bg-white">
              <CardHeader className="pb-3 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base text-slate-800 flex items-center gap-2">
                      <CreditCard className="h-5 w-5 text-teal-600" />
                      2. Escolha como deseja pagar
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Cobrança em nome de{' '}
                      <strong className="text-slate-700">{consultData.member.nome}</strong> &bull;
                      Total a pagar:{' '}
                      <strong className="text-[#2E9E6B] font-extrabold text-sm">
                        R$ {amountToPay.toFixed(2)}
                      </strong>
                    </CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleBackToStep1}
                    className="text-xs text-slate-500 hover:text-slate-800 gap-1"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Alterar
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-5 space-y-6">
                {/* Seleção do Método: Pix, Boleto ou Cartão de Crédito Stripe */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Opção PIX */}
                  <div
                    onClick={() => setBillingType('PIX')}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      billingType === 'PIX'
                        ? 'border-[#2E9E6B] bg-[#E6F7EF]/30 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`p-2.5 rounded-lg ${
                            billingType === 'PIX'
                              ? 'bg-[#2E9E6B] text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <QrCode className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-800">Pix Instantâneo</div>
                          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full inline-block mt-0.5">
                            Recomendado &bull; Baixa Imediata
                          </span>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="billingType"
                        checked={billingType === 'PIX'}
                        onChange={() => setBillingType('PIX')}
                        className="h-4 w-4 text-[#2E9E6B] focus:ring-[#2E9E6B]"
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-3">
                      Gera QR Code e Pix Copia e Cola para pagamento em qualquer aplicativo de
                      banco.
                    </p>
                  </div>

                  {/* Opção BOLETO */}
                  <div
                    onClick={() => setBillingType('BOLETO')}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      billingType === 'BOLETO'
                        ? 'border-[#0F3A4D] bg-teal-50/30 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`p-2.5 rounded-lg ${
                            billingType === 'BOLETO'
                              ? 'bg-[#0F3A4D] text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <FileText className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-800">Boleto Bancário</div>
                          <span className="text-[11px] text-slate-500 block mt-0.5">
                            Compensação em até 2 dias úteis
                          </span>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="billingType"
                        checked={billingType === 'BOLETO'}
                        onChange={() => setBillingType('BOLETO')}
                        className="h-4 w-4 text-[#0F3A4D] focus:ring-[#0F3A4D]"
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-3">
                      Gera linha digitável para pagamento no app ou arquivo para impressão física.
                    </p>
                  </div>

                  {/* Opção CARTÃO DE CRÉDITO (STRIPE) */}
                  <div
                    onClick={() => setBillingType('CARD')}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      billingType === 'CARD'
                        ? 'border-purple-600 bg-purple-50/40 shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`p-2.5 rounded-lg ${
                            billingType === 'CARD'
                              ? 'bg-purple-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <CreditCard className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="font-bold text-sm text-slate-800">Cartão de Crédito</div>
                          <span className="text-[11px] font-semibold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full inline-flex items-center gap-1 mt-0.5">
                            <Zap className="h-3 w-3" />
                            Via Stripe &bull; Confirmação imediata
                          </span>
                        </div>
                      </div>
                      <input
                        type="radio"
                        name="billingType"
                        checked={billingType === 'CARD'}
                        onChange={() => setBillingType('CARD')}
                        className="h-4 w-4 text-purple-600 focus:ring-purple-600"
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-3">
                      Pagamento seguro com crédito em um clique, na página protegida do Stripe
                      Checkout.
                    </p>
                  </div>
                </div>

                {/* Conferência dos dados de contato para notificação */}
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-700">
                      Dados para emissão do comprovante:
                    </Label>
                    <span className="text-[11px] text-slate-400">Campos opcionais</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label
                        htmlFor="emailPayer"
                        className="text-[11px] text-slate-600 flex items-center gap-1"
                      >
                        <Mail className="h-3 w-3 text-slate-400" />
                        E-mail
                      </Label>
                      <Input
                        id="emailPayer"
                        placeholder="seuemail@exemplo.com"
                        value={payerEmail}
                        onChange={(e) => setPayerEmail(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label
                        htmlFor="telPayer"
                        className="text-[11px] text-slate-600 flex items-center gap-1"
                      >
                        <Phone className="h-3 w-3 text-slate-400" />
                        Telefone / WhatsApp
                      </Label>
                      <Input
                        id="telPayer"
                        placeholder="(11) 99999-9999"
                        value={payerTelefone}
                        onChange={(e) => setPayerTelefone(e.target.value)}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>
                </div>

                {paymentError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-500 mt-0.5" />
                    <div>
                      <p className="font-semibold">Erro ao gerar cobrança:</p>
                      <p>{paymentError}</p>
                    </div>
                  </div>
                )}

                {/* Botões de Ação */}
                <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-3 pt-2">
                  <Button
                    variant="outline"
                    onClick={handleBackToStep1}
                    disabled={isCreatingPayment}
                    className="w-full sm:w-auto text-xs"
                  >
                    Voltar
                  </Button>

                  <Button
                    onClick={handleCreatePayment}
                    disabled={isCreatingPayment}
                    className="w-full sm:w-auto h-11 bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold px-8 shadow gap-2 text-sm"
                  >
                    {isCreatingPayment ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {billingType === 'CARD' ? 'Conectando ao Stripe...' : 'Gerando cobrança...'}
                      </>
                    ) : (
                      <>
                        {billingType === 'CARD' ? (
                          <CreditCard className="h-4 w-4" />
                        ) : billingType === 'PIX' ? (
                          <QrCode className="h-4 w-4" />
                        ) : (
                          <FileText className="h-4 w-4" />
                        )}
                        {billingType === 'CARD'
                          ? 'PAGAR COM CARTÃO (STRIPE)'
                          : billingType === 'PIX'
                            ? 'GERAR CÓDIGO PIX'
                            : 'GERAR BOLETO BANCÁRIO'}{' '}
                        (R$ {amountToPay.toFixed(2)})
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ========================================================
            PASSO 3: RESULTADO - PIX (QR CODE) OU BOLETO GERADO
           ======================================================== */}
        {step === 3 && createdPayment && (
          <div className="space-y-6">
            <Card className="border-emerald-200 shadow-md bg-white">
              <CardHeader className="bg-gradient-to-r from-emerald-50 to-teal-50/50 pb-4 border-b border-emerald-100 text-center">
                <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <CardTitle className="text-lg text-[#0F3A4D]">
                  Cobrança Gerada com Sucesso!
                </CardTitle>
                <CardDescription className="text-xs text-slate-600 max-w-md mx-auto">
                  {createdPayment.billingType === 'PIX'
                    ? 'Leia o QR Code ou copie a chave Pix Copia e Cola abaixo para efetuar o pagamento.'
                    : 'Acesse o boleto ou copie a linha digitável para pagamento no seu banco.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-6 space-y-6">
                {/* Resumo da Cobrança */}
                <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 text-xs grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-slate-500 block">Titular</span>
                    <span className="font-semibold text-slate-800">
                      {createdPayment.member.nome}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Valor</span>
                    <span className="font-extrabold text-[#2E9E6B] text-sm">
                      R$ {createdPayment.valor.toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Vencimento</span>
                    <span className="font-semibold text-slate-800">
                      {createdPayment.dueDate
                        ? new Date(createdPayment.dueDate + 'T00:00:00').toLocaleDateString('pt-BR')
                        : 'A vista'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Identificador</span>
                    <span className="font-mono text-slate-600 truncate block">
                      {createdPayment.paymentId}
                    </span>
                  </div>
                </div>

                {/* Exibição específica para PIX */}
                {createdPayment.billingType === 'PIX' && (
                  <div className="space-y-5 text-center">
                    {/* Imagem do QR Code */}
                    {createdPayment.pixQrCode ? (
                      <div className="inline-block p-4 bg-white rounded-xl border-2 border-emerald-300 shadow-sm">
                        <img
                          src={`data:image/png;base64,${createdPayment.pixQrCode}`}
                          alt="QR Code Pix"
                          className="w-48 h-48 sm:w-56 sm:h-56 mx-auto object-contain"
                        />
                        <p className="text-[11px] text-slate-500 mt-2 flex items-center justify-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-teal-600" />
                          Abra o app do seu banco &gt; Escolha Pix &gt; Pagar com QR Code
                        </p>
                      </div>
                    ) : (
                      <div className="p-4 bg-amber-50 border border-amber-200 text-xs text-amber-800 rounded-lg">
                        Use o código Pix Copia e Cola abaixo para concluir seu pagamento no
                        aplicativo bancário.
                      </div>
                    )}

                    {/* Pix Copia e Cola */}
                    {createdPayment.pixCopiaECola && (
                      <div className="space-y-2 text-left max-w-lg mx-auto">
                        <Label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>Pix Copia e Cola:</span>
                          <span className="text-[11px] text-teal-700 font-normal">
                            Clique para copiar o código
                          </span>
                        </Label>
                        <div className="flex items-center gap-2">
                          <Input
                            readOnly
                            value={createdPayment.pixCopiaECola}
                            className="font-mono text-xs bg-slate-50 h-10 select-all"
                          />
                          <Button
                            type="button"
                            onClick={handleCopyPix}
                            className={`h-10 px-4 shrink-0 font-bold text-xs gap-1.5 transition-all ${
                              copiedCode
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#0F3A4D] hover:bg-[#154e66] text-white'
                            }`}
                          >
                            {copiedCode ? (
                              <>
                                <Check className="h-4 w-4" />
                                Copiado!
                              </>
                            ) : (
                              <>
                                <Copy className="h-4 w-4" />
                                Copiar Código
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Exibição específica para BOLETO */}
                {createdPayment.billingType === 'BOLETO' && (
                  <div className="space-y-5">
                    {/* Botão de abrir PDF do boleto */}
                    {createdPayment.boletoUrl && (
                      <div className="p-5 bg-teal-50/50 rounded-xl border border-teal-200 text-center space-y-3">
                        <h4 className="font-bold text-sm text-[#0F3A4D]">
                          Boleto Bancário Pronto para Visualização
                        </h4>
                        <p className="text-xs text-slate-600 max-w-md mx-auto">
                          Você pode abrir o PDF do boleto para impressão ou pagamento no
                          caixa/lotérica.
                        </p>
                        <div>
                          <a
                            href={createdPayment.boletoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 bg-[#0F3A4D] hover:bg-[#154e66] text-white px-6 py-2.5 rounded-lg text-xs font-bold shadow transition-colors"
                          >
                            <ExternalLink className="h-4 w-4" />
                            ABRIR BOLETO BANCÁRIO (PDF)
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Linha Digitável do Boleto */}
                    {createdPayment.linhaDigitavel && (
                      <div className="space-y-2 text-left max-w-lg mx-auto">
                        <Label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>Linha Digitável do Boleto:</span>
                          <span className="text-[11px] text-teal-700 font-normal">
                            Copie para colar no internet banking
                          </span>
                        </Label>
                        <div className="flex items-center gap-2">
                          <Input
                            readOnly
                            value={createdPayment.linhaDigitavel}
                            className="font-mono text-xs bg-slate-50 h-10 select-all"
                          />
                          <Button
                            type="button"
                            onClick={handleCopyBoletoLine}
                            className={`h-10 px-4 shrink-0 font-bold text-xs gap-1.5 transition-all ${
                              copiedLinha
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#0F3A4D] hover:bg-[#154e66] text-white'
                            }`}
                          >
                            {copiedLinha ? (
                              <>
                                <Check className="h-4 w-4" />
                                Copiada!
                              </>
                            ) : (
                              <>
                                <Copy className="h-4 w-4" />
                                Copiar Linha
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Aviso sobre Baixa Automática */}
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900 flex items-start gap-3">
                  <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold">Baixa Automática no Sistema SACCAMPEC</p>
                    <p className="text-slate-600 leading-relaxed">
                      Assim que o seu banco confirmar o pagamento, nossa integração com o Asaas
                      realizará a <strong>baixa automática instantânea</strong> do seu registro de
                      mensalidade, sem necessidade de envio manual de comprovante.
                    </p>
                  </div>
                </div>

                {/* Opções de navegação final */}
                <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setStep(1)
                      setCreatedPayment(null)
                    }}
                    className="w-full sm:w-auto text-xs gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Pagar Outra Mensalidade
                  </Button>

                  <Link
                    to="/adesao"
                    className="text-xs text-teal-800 hover:text-teal-950 font-semibold"
                  >
                    Ir para Ficha de Adesão &rarr;
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </main>

      {/* Footer simples público */}
      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500 mt-12">
        <div className="flex items-center justify-center gap-2 mb-2">
          <img
            src="/logo-campec.png"
            alt="Logo CAMPEC"
            className="h-6 w-auto object-contain inline-block"
            onError={(e) => {
              e.currentTarget.style.display = 'none'
            }}
          />
          <span className="font-semibold text-slate-700">
            SACCAMPEC - Associação Beneficente dos Policiais Militares
          </span>
        </div>
        <p>
          Sistema Integrado de Gestão &bull; Portal de Pagamentos Online &bull; Asaas &bull; Stripe
        </p>
      </footer>
    </div>
  )
}
