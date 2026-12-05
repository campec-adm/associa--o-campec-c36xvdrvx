/**
 * 0.0.421 — Relatório de Duplicados Cancelados (Asaas) + diagnóstico.
 *
 * Consumo das rotas do hook pocketbase/hooks/:
 *  - GET /backend/v1/asaas/dedup-relatorio            (relatório de cancelados)
 *  - GET /backend/v1/asaas/dedup-relatorio/diagnostico (modo diagnóstico —
 *    LISTA SEM CANCELAR: cobranças PENDING de 12/2026 cujo id não consta nos
 *    payments locais, gravadas em asaas_dedup_detalhes c/ status PENDING_ORFÃ)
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

export interface PendenteOrfaoItem {
  cobranca_id: string
  customer: string
  nome: string
  cpf_cnpj: string
  valor: number
  vencimento: string
  status_asaas: string
  data_criacao: string
  origem: string
}

export interface DiagnosticoPendentes {
  success: boolean
  diagnostico: {
    competencia: string
    em_andamento: boolean
    finalizada: boolean
    offset: number
    total_count_asaas: number
    varridas_esta_requisicao: number
    novos_orfaos: number
  }
  pendentes: PendenteOrfaoItem[]
  totalizadores_pendentes: {
    total: number
    soma_valores: number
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

export async function getDuplicadosDiagnostico(): Promise<DiagnosticoPendentes> {
  const res = await pb.send<DiagnosticoPendentes>('/backend/v1/asaas/dedup-relatorio/diagnostico', {
    method: 'GET',
  })
  return res
}
