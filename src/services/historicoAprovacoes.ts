import { AdhesionRequest, BenefitRequest, SolicitacaoExclusao } from '@/types/association'
import {
  getFichaPdfUrl,
  getHistoricoPdfUrl,
  type ImpressaoColecao,
} from '@/services/impressaoArquivo'

/**
 * Histórico de Aprovações — dados estruturados para as telas de detalhe (v0.0.344).
 *
 * O hook servidor (pocketbase/hooks/historico_aprovacoes_pdf.js) arquiva a cada
 * aprovação (1ª e 2ª) um PDF complementar "Histórico de Aprovações" no próprio
 * registro (campos historico_pdf / historico_pdf_dados / historico_pdf_gerada_em,
 * migration 0174). O snapshot imutável do envio (ficha_pdf) não é alterado.
 *
 * Aqui concentramos: o parse do JSON de dados (lista de aprovações) e as URLs
 * do PDF de histórico e do snapshot do envio, para exibição/download na tela
 * de detalhe de cada pedido.
 */

export interface HistoricoAprovacaoItem {
  chave?: string
  estagio: string
  aprovado_por: string
  perfil: string
  data: string
  observacao: string
}

export interface HistoricoPdfDados {
  protocolo: string
  gerado_em: string
  aprovacoes: HistoricoAprovacaoItem[]
}

/** Coleções com histórico de aprovações (mesmas do sino de impressão) */
export type HistoricoColecao = ImpressaoColecao

/** Faz o parse de historico_pdf_dados (JSON string ou objeto já parseado). */
export function parseHistoricoDados(raw: unknown): HistoricoPdfDados | null {
  if (!raw) return null
  let dados: unknown = raw
  if (typeof raw === 'string') {
    try {
      dados = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof dados !== 'object' || dados === null) return null
  const obj = dados as Record<string, unknown>
  if (!Array.isArray(obj.aprovacoes) || obj.aprovacoes.length === 0) return null
  return {
    protocolo: typeof obj.protocolo === 'string' ? obj.protocolo : '',
    gerado_em: typeof obj.gerado_em === 'string' ? obj.gerado_em : '',
    aprovacoes: obj.aprovacoes as HistoricoAprovacaoItem[],
  }
}

/** URL do PDF do Histórico de Aprovações ('' quando inexistente). */
export function getHistoricoUrl(
  colecao: HistoricoColecao,
  record: unknown,
  filename?: string,
): string {
  if (!filename) return ''
  return getHistoricoPdfUrl(colecao, record, filename)
}

/** Helper específico de adesão/recadastramento (AdhesionDetailModal). */
export function getAdhesionHistoricoPdfUrl(record: AdhesionRequest, filename?: string): string {
  if (!filename) return ''
  return getHistoricoPdfUrl('adhesion_requests', record, filename)
}

/** Helper específico de benefícios (BenefitApprovalModal / triagem). */
export function getBenefitHistoricoPdfUrl(record: BenefitRequest, filename?: string): string {
  if (!filename) return ''
  return getHistoricoPdfUrl('benefit_requests', record, filename)
}

/** Helper específico de exclusão (FilaSolicitacoesExclusaoSection). */
export function getExclusaoHistoricoPdfUrl(record: SolicitacaoExclusao, filename?: string): string {
  if (!filename) return ''
  return getHistoricoPdfUrl('solicitacoes_exclusao', record, filename)
}

/** URL do snapshot do envio (ficha_pdf). */
export function getSnapshotUrl(
  colecao: HistoricoColecao,
  record: unknown,
  filename?: string,
): string {
  if (!filename) return ''
  return getFichaPdfUrl(colecao, record, filename)
}

/** Campos de snapshot/histórico lidos genericamente de qualquer pedido. */
export interface FichaArquivadaInfo {
  fichaPdf: string
  historicoPdf: string
  historicoDados: HistoricoPdfDados | null
}

export function extractFichaArquivadaInfo(record: Record<string, unknown>): FichaArquivadaInfo {
  const fichaPdf = typeof record.ficha_pdf === 'string' ? record.ficha_pdf : ''
  const historicoPdf = typeof record.historico_pdf === 'string' ? record.historico_pdf : ''
  return {
    fichaPdf,
    historicoPdf,
    historicoDados: parseHistoricoDados(record.historico_pdf_dados),
  }
}
