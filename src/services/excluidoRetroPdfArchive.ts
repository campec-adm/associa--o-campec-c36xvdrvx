/**
 * Rotina retroativa de arquivamento da Ficha de Pedido de Exclusão em PDF
 * (v0.0.326): percorre TODOS os excluídos efetivados e arquiva a ficha em PDF
 * de cada um no campo `ficha_pdf` da própria ficha (padrão adesões).
 *
 * Idempotente: rodar 2× NÃO duplica — a ficha é arquivada por UPDATE no mesmo
 * registro do excluído (regenerar substitui, com marcador [REGERADA v0.0.326]).
 * Usa os arquivos arquivados na própria ficha (assinatura/documento), que cobrem
 * tanto os casos com pedido vinculado (cópia feita na efetivação) quanto os
 * efetivados pela retaguarda sem pedido (ex.: João Brizoti).
 */
import { Excluido, SolicitacaoExclusao } from '@/types/association'
import pb from '@/lib/pocketbase/client'
import { archiveExcluidoFichaPdf } from './excluidoPdfService'
import { getSolicitacaoDoExcluido } from './excluidos'

export interface RetroFichaPdfProgress {
  processados: number
  ok: number
  semPdf: number
  falhas: number
  ultimaFicha?: string
}

export interface RetroFichaPdfResult extends RetroFichaPdfProgress {
  sucesso: boolean
  message: string
}

const PAGE_SIZE = 25
const MAX_PAGES = 40 // guarda de segurança: 1000 fichas

/**
 * Percorre a base de excluídos (paginada, mais recentes primeiro) e arquiva a
 * ficha em PDF de cada registro. `onProgress` é chamado após cada ficha.
 * Para no primeiro erro fatal de rede/autenticação (result.sucesso = false).
 */
export async function runRetroactiveExcluidoPdfArchive(
  onProgress?: (p: RetroFichaPdfProgress) => void,
): Promise<RetroFichaPdfResult> {
  const progress: RetroFichaPdfProgress = {
    processados: 0,
    ok: 0,
    semPdf: 0,
    falhas: 0,
  }

  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await pb.collection('excluidos').getList<Excluido>(page, PAGE_SIZE, {
        sort: '-data_exclusao,-created',
      })
      const items = res.items || []
      if (items.length === 0) break

      for (const exc of items) {
        progress.processados++
        progress.ultimaFicha = exc.nome

        try {
          // Pedido vinculado (quando existir) — usado para trilha de revisão/
          // aprovações no formulário; ausente => status "Efetivada pela retaguarda".
          let solicitacao: SolicitacaoExclusao | null = null
          if (exc.solicitacao_id) {
            solicitacao = await getSolicitacaoDoExcluido(exc.solicitacao_id).catch(() => null)
          }

          const resultado = await archiveExcluidoFichaPdf(exc, solicitacao, exc.id)
          if (resultado.ok) {
            progress.ok++
          } else {
            progress.falhas++
          }
        } catch (err) {
          console.warn(`[retroExcluidoPdf] Falha na ficha ${exc.nome} (${exc.id}):`, err)
          progress.falhas++
        }

        onProgress?.({ ...progress })
      }

      if (page >= res.totalPages) break
    }

    return {
      ...progress,
      sucesso: true,
      message: `Rotina concluída: ${progress.ok} ficha(s) arquivada(s), ${progress.falhas} falha(s).`,
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    return {
      ...progress,
      sucesso: false,
      message: `Rotina interrompida após ${progress.processados} ficha(s): ${msg}`,
    }
  }
}
