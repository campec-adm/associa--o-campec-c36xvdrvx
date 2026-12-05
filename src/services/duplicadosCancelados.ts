/**
 * 0.0.419 — Relatório de Duplicados Cancelados (Asaas)
 * Consome a rota GET /backend/v1/asaas/dedup-relatorio (hook
 * pocketbase/hooks/asaas_dedup_relatorio.js), que lê a trilha da dedup em
 * system_notifications e serve os detalhes das cobranças canceladas
 * (cache asaas_dedup_detalhes + busca incremental no Asaas).
 */
import pb from '@/lib/pocketbase/client'

export interface DuplicadoCanceladoItem {
  cobranca_id: string
  nome: string
  cpf_cnpj: string
  valor: number
  vencimento: string
  status_asaas: string
  data_criacao: string
  origem: 'cache' | 'asaas' | 'pendente'
}

export interface DuplicadosTrilha {
  competencia: string
  concluido: boolean
  cancelados_total: number
  erros_total: number
  erros_detalhe: string[]
  ultima_execucao: string
  registros_trilha: number
}

export interface DuplicadosRelatorio {
  success: boolean
  trilha: DuplicadosTrilha
  itens: DuplicadoCanceladoItem[]
  totalizadores: {
    total: number
    soma_valores: number
    com_detalhe: number
    sem_detalhe: number
  }
  aviso_parcial?: string
  error?: string
}

export async function getDuplicadosCanceladosRelatorio(): Promise<DuplicadosRelatorio> {
  const res = await pb.send<DuplicadosRelatorio>('/backend/v1/asaas/dedup-relatorio', {
    method: 'GET',
  })
  return res
}
