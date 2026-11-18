/**
 * EXCLUSÃO — snapshot IMUTÁVEL da Ficha de Pedido de Exclusão (v0.0.333).
 *
 * Gerado e arquivado NO ENVIO do pedido no portal (com assinatura e
 * selfie/documento originais embutidos, protocolo e data/hora do envio). A
 * efetivação usa o snapshot já arquivado — nada de gerar na efetivação, nada de
 * regerar sob demanda (regerar é indício de fraude, decisão da Diretoria).
 *
 * Registros antigos sem snapshot: rotina one-shot reconstrói UMA vez com a marca
 * "Reconstrução do original — gerado em DD/MM/AAAA por <usuário>" e trava.
 */
import { Excluido, SolicitacaoExclusao } from '@/types/association'
import {
  buildSnapshotDescricao,
  buildSnapshotFile,
  getSnapshotAutorFromAuth,
  recordHasArquivo,
  registrarSnapshotNotificacao,
  snapshotErrorMessage,
  type SnapshotArchiveResult,
} from './formSnapshotCore'

/** Nome de arquivo estável da ficha (sem timestamp — evita nomes divergentes). */
export function getExcluidoFichaFileName(excluido: Excluido): string {
  const cpf = String(excluido?.cpf || '').replace(/\D/g, '')
  const controle = String(excluido?.controle || '').replace(/\D/g, '')
  const base = cpf || controle || 'excluido'
  return `ficha_exclusao_${base}.pdf`
}

/**
 * Gera o PDF da Ficha de Pedido de Exclusão e arquiva (update idempotente) no
 * campo file `ficha_pdf` da própria ficha do excluído. NUNCA substitui um
 * snapshot existente: se `ficha_pdf` já tem arquivo, é no-op.
 */
export async function archiveExcluidoFichaSnapshot(input: {
  excluido: Excluido
  excluidoId: string
  solicitacao?: SolicitacaoExclusao | null
  reconstrucao?: boolean
  autorNome?: string
}): Promise<SnapshotArchiveResult> {
  const { excluido, excluidoId } = input
  if (!excluidoId) {
    return { ok: false, message: 'ID do excluído não informado.' }
  }

  // Trava de imutabilidade: snapshot já arquivado não é regerado.
  if (recordHasArquivo(excluido as unknown as Record<string, unknown>, 'ficha_pdf')) {
    return {
      ok: true,
      jaArquivado: true,
      message: 'Snapshot já arquivado — nada alterado (imutável).',
    }
  }

  const { generateExcluidoFichaPdfBlob } = await import('./excluidoPdfService')
  const pdfBlob = await generateExcluidoFichaPdfBlob(excluido, input.solicitacao || null)
  const pdfFile = buildSnapshotFile(pdfBlob, getExcluidoFichaFileName(excluido))

  const descricao = buildSnapshotDescricao({
    tipoLabel: 'Ficha de Pedido de Exclusão',
    protocolo: input.solicitacao?.id || excluidoId,
    reconstrucao: input.reconstrucao,
    autorNome: input.autorNome || getSnapshotAutorFromAuth().nome,
  })

  const formData = new FormData()
  formData.append('ficha_pdf', pdfFile)
  formData.append('ficha_pdf_descricao', descricao)
  formData.append('ficha_pdf_gerada_em', new Date().toISOString())
  formData.append('ficha_pdf_reconstruida', input.reconstrucao ? 'true' : 'false')

  try {
    await pb.collection('excluidos').update(excluidoId, formData)
    await registrarSnapshotNotificacao({
      tipo: 'exclusao',
      recordId: excluidoId,
      titulo: input.reconstrucao
        ? 'Ficha de Exclusão RECONSTRUÍDA (registro antigo sem snapshot)'
        : 'Ficha de Exclusão arquivada como enviada',
      mensagem: descricao,
      reconstrucao: !!input.reconstrucao,
    })
    return {
      ok: true,
      reconstruido: !!input.reconstrucao,
      message: input.reconstrucao
        ? 'Reconstrução arquivada uma única vez (registro travado).'
        : 'Snapshot arquivado como enviado (imutável).',
    }
  } catch (err: unknown) {
    return { ok: false, message: `Falha ao arquivar snapshot: ${snapshotErrorMessage(err)}` }
  }
}
