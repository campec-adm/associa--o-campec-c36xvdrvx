import pb from '@/lib/pocketbase/client'

export interface CheckoutConsultarResponse {
  success: boolean
  error?: string
  member?: {
    id: string
    nome: string
    cpf: string
    email?: string
    telefone?: string
    endereco?: string
    numero?: string
    compl?: string
    bairro?: string
    cidade?: string
    estado?: string
    cep?: string
    valormensal?: number
    vinculo?: string
  }
  openPayments?: Array<{
    id: string
    mes_referencia: string
    valor: number
    desconto: number
    valorFinal: number
    status: 'pendente' | 'atrasado' | 'pago'
    forma_cobranca: string
    asaas_payment_id?: string
  }>
  defaultMonthlyValue?: number
}

export interface CheckoutCreateInput {
  cpf: string
  forma: 'PIX' | 'BOLETO'
  nome?: string
  email?: string
  telefone?: string
  valor?: number
  mes_referencia?: string
  paymentId?: string
}

export interface CheckoutCreateResponse {
  success: boolean
  error?: string
  billingType: 'PIX' | 'BOLETO'
  paymentId: string
  localPaymentId: string
  member: {
    id: string
    nome: string
    cpf: string
    email?: string
  }
  valor: number
  dueDate: string
  description: string
  mesReferencia?: string
  // Pix
  pixCopiaECola?: string
  pixQrCode?: string
  pixExpirationDate?: string
  // Boleto
  boletoUrl?: string
  linhaDigitavel?: string
  codigoBarras?: string
  invoiceUrl?: string
}

/**
 * Consulta os dados do associado e mensalidades em aberto para o checkout pelo CPF
 */
export async function consultarAssociadoCheckout(cpf: string): Promise<CheckoutConsultarResponse> {
  const cleanCpf = cpf.replace(/\D/g, '').trim()
  return await pb.send<CheckoutConsultarResponse>('/backend/v1/checkout/consultar', {
    method: 'GET',
    query: { cpf: cleanCpf },
  })
}

/**
 * Envia os dados para criação da cobrança no Asaas e geração do Pix Copia e Cola / Boleto
 */
export async function criarCheckoutAsaas(
  data: CheckoutCreateInput,
): Promise<CheckoutCreateResponse> {
  return await pb.send<CheckoutCreateResponse>('/backend/v1/checkout/asaas', {
    method: 'POST',
    body: {
      cpf: data.cpf.replace(/\D/g, '').trim(),
      forma: data.forma,
      nome: data.nome,
      email: data.email,
      telefone: data.telefone,
      valor: data.valor,
      mes_referencia: data.mes_referencia,
      paymentId: data.paymentId,
    },
  })
}
