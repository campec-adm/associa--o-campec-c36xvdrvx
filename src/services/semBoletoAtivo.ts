import pb from '@/lib/pocketbase/client'

/**
 * Relatório "Sem boleto ativo" (competência dez/2026 — 0.0.440).
 * Rotas pb_hooks:
 *   GET  /backend/v1/mensalidades/sem-boleto-ativo?mes=2026-12
 *   POST /backend/v1/mensalidades/sem-boleto-ativo/regenerar
 *        { cpf?: string, todos?: boolean, confirmar?: boolean }
 * A classificação "sem_boleto_ativo" é feita pelo backend (mesma conferência
 * da reconciliação asaas_reconcilio_oneshot.js) e o envio por cpf/todos é o
 * fluxo canônico do asaas_boleto_mensal_exec.js, com blindagem anti-duplicação
 * (vincula PENDING existente do mesmo CPF+dueDate; nunca toca em pagas).
 */

const BASE = '/backend/v1/mensalidades/sem-boleto-ativo'

export interface SemBoletoAtivoItem {
  payment_id: string
  member_id: string
  nome: string
  cpf: string
  controle: string
  valor: number
  email: string
  motivo: 'sem_asaas_payment_id' | 'asaas_cancelada'
  asaas_payment_id?: string
  mes_referencia: string
}

export interface SemBoletoAtivoResponse {
  success: boolean
  mes: string
  total: number
  itens: SemBoletoAtivoItem[]
}

export interface RegenerarResultadoItem {
  payment_id: string
  nome: string
  cpf: string
  status: 'criado' | 'vinculado' | 'ignorado' | 'erro'
  asaas_payment_id?: string
  mensagem?: string
}

export interface RegenerarResponse {
  success: boolean
  processados: number
  criados: number
  vinculados: number
  ignorados: number
  erros: number
  resultados: RegenerarResultadoItem[]
}

/** Lista os pagamentos da competência sem cobrança ativa no Asaas. */
export async function listarSemBoletoAtivo(mes = '2026-12'): Promise<SemBoletoAtivoResponse> {
  return await pb.send(`${BASE}?mes=${encodeURIComponent(mes)}`, { method: 'GET' })
}

/** Regenera o boleto de um associado (por CPF) — anti-duplicação no backend. */
export async function regenerarBoletoIndividual(
  cpf: string,
  paymentId?: string,
): Promise<RegenerarResponse> {
  return await pb.send(`${BASE}/regenerar`, {
    method: 'POST',
    body: { cpf, payment_id: paymentId, confirmar: true },
  })
}

/** Regenera todos os boletos da lista — anti-duplicação no backend. */
export async function regenerarBoletosTodos(mes = '2026-12'): Promise<RegenerarResponse> {
  return await pb.send(`${BASE}/regenerar`, {
    method: 'POST',
    body: { todos: true, mes, confirmar: true },
  })
}
