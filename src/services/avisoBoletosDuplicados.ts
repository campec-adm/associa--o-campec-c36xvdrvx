import pb from '@/lib/pocketbase/client'

/**
 * Aviso por e-mail sobre boletos duplicados (dezembro/2026).
 * Rota: POST /backend/v1/mensalidades/email-boletos-duplicados (pb_hooks)
 * Guarda: admin/diretoria. Envio único por CPF (idempotência no backend).
 */

const ROTA = '/backend/v1/mensalidades/email-boletos-duplicados'

export interface SemEmailItem {
  nome: string
  cpf: string
}

export interface FalhaItem {
  cpf: string
  nome: string
  erro: string
}

export interface PrevisaoAviso {
  success: boolean
  modo: 'pre-visualizacao'
  total_boletos: number
  total_cpfs: number
  a_enviar: number
  ja_enviados: number
  sem_email: SemEmailItem[]
  sem_member: SemEmailItem[]
}

export interface ResultadoDisparo {
  success: boolean
  modo: 'disparo'
  enviados: number
  sem_email: SemEmailItem[]
  falhas: FalhaItem[]
  ja_enviados_antes: number
  total_cpfs: number
}

/** Pré-visualização: quantos associados receberiam / sem e-mail (NÃO envia). */
export async function preverAvisoBoletosDuplicados(): Promise<PrevisaoAviso> {
  return await pb.send(ROTA, { method: 'POST', body: { confirmar: false } })
}

/** Dispara o envio de fato (o backend não remete para quem já recebeu). */
export async function dispararAvisoBoletosDuplicados(): Promise<ResultadoDisparo> {
  return await pb.send(ROTA, { method: 'POST', body: { confirmar: true } })
}
