/**
 * Histórico agregado de um associado EXCLUÍDO.
 *
 * payments.member aponta para o id ORIGINAL em `members` (que sai da base na
 * exclusão), e payments.cpf costuma vir vazio nos registros importados — por
 * isso a ficha do excluído usa o endpoint dedicado, que cruza o registro de
 * `excluidos` com payments por cpf OU nome. Somente leitura: a ficha do
 * excluído não permite baixa manual (canRegistrarPagamento bloqueia).
 *
 * beneficios/agendamentos voltam vazios: member_benefits e appointments só
 * têm relação com members (sem cpf/nome pesquisável) e o associado original
 * não existe mais após a exclusão.
 */
import pb from '../lib/pocketbase/client'
import type { Appointment, MemberBenefit, Payment } from '../types/association'

export interface ExcluidoHistoricoResponse {
  success: boolean
  excluido: {
    id: string
    nome: string
    cpf: string
    controle: number
  }
  pagamentos: Payment[]
  beneficios: MemberBenefit[]
  agendamentos: Appointment[]
}

export async function getExcluidoHistorico(excluidoId: string): Promise<ExcluidoHistoricoResponse> {
  return await pb.send<ExcluidoHistoricoResponse>(
    `/backend/v1/mensalidades/por-excluido/${encodeURIComponent(excluidoId)}`,
    {
      method: 'GET',
    },
  )
}
