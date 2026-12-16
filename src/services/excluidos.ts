import pb from '@/lib/pocketbase/client'
import { Excluido, SolicitacaoExclusao } from '@/types/association'
import { normalizeCpf, normalizeControle } from '@/lib/cpf'
import { toPublicBackendUrl } from '@/lib/publicUrls'

export interface GetExcluidosParams {
  page?: number
  perPage?: number
  search?: string
  motivo?: string
  dataInicio?: string
  dataFim?: string
  sort?: string
}

export interface ExcluidosSummary {
  total: number
  mesAtual: number
  anoAtual: number
  motivoCounts: { motivo: string; count: number; pct: number }[]
}

/**
 * Lista registros da coleção `excluidos` com suporte a paginação, busca e filtros avançados.
 */
export async function getExcluidos(
  page = 1,
  perPage = 25,
  search = '',
  sort = '-data_exclusao',
  motivo = '',
  dataInicio = '',
  dataFim = '',
) {
  const filters: string[] = []

  if (search && search.trim()) {
    const s = search.trim().replace(/'/g, "\\'")
    filters.push(
      `(nome ~ '${s}' || cpf ~ '${s}' || email ~ '${s}' || operador ~ '${s}' || motivo ~ '${s}')`,
    )
  }

  if (motivo && motivo.trim() && motivo !== 'todos') {
    const m = motivo.trim().replace(/'/g, "\\'")
    filters.push(`motivo ~ '${m}'`)
  }

  if (dataInicio && dataInicio.trim()) {
    filters.push(`data_exclusao >= '${dataInicio.trim()} 00:00:00.000Z'`)
  }

  if (dataFim && dataFim.trim()) {
    filters.push(`data_exclusao <= '${dataFim.trim()} 23:59:59.999Z'`)
  }

  const filter = filters.length > 0 ? filters.join(' && ') : ''

  return await pb.collection('excluidos').getList<Excluido>(page, perPage, {
    filter,
    sort,
  })
}

/**
 * Computa resumo estatístico da base de excluídos:
 * total geral, exclusões no mês atual, exclusões no ano atual e distribuição por motivo oficial.
 */
export async function getExcluidosSummary(): Promise<ExcluidosSummary> {
  const allExcluidos = await pb.collection('excluidos').getFullList<Excluido>({
    sort: '-data_exclusao',
    fields: 'id,motivo,data_exclusao',
  })

  const now = new Date()
  const currentYear = now.getUTCFullYear()
  const currentMonth = now.getUTCMonth()

  let mesAtual = 0
  let anoAtual = 0
  const motivoRawMap = new Map<string, number>()

  allExcluidos.forEach((exc) => {
    // Cálculo por data
    if (exc.data_exclusao) {
      let d: Date | null = null
      const raw = String(exc.data_exclusao).trim()
      if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
        d = new Date(
          raw.includes('T') || raw.includes(' ') ? raw.replace(' ', 'T') : `${raw}T00:00:00.000Z`,
        )
      } else if (/^\d{8}$/.test(raw)) {
        const y = raw.substring(0, 4)
        const mo = raw.substring(4, 6)
        const dy = raw.substring(6, 8)
        d = new Date(`${y}-${mo}-${dy}T00:00:00.000Z`)
      } else {
        const parsed = new Date(raw)
        if (!isNaN(parsed.getTime())) d = parsed
      }

      if (d && !isNaN(d.getTime())) {
        if (d.getUTCFullYear() === currentYear) {
          anoAtual++
          if (d.getUTCMonth() === currentMonth) {
            mesAtual++
          }
        }
      }
    }

    // Contagem de motivo
    const rawMotivo = (exc.motivo || '').trim()
    const chave = rawMotivo || 'NÃO INFORMADO'
    motivoRawMap.set(chave, (motivoRawMap.get(chave) || 0) + 1)
  })

  const total = allExcluidos.length
  const motivoCounts = Array.from(motivoRawMap.entries())
    .map(([motivo, count]) => ({
      motivo,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)

  return {
    total,
    mesAtual,
    anoAtual,
    motivoCounts,
  }
}

/**
 * Busca registro de excluído por ID.
 */
export async function getExcluidoById(id: string): Promise<Excluido> {
  return await pb.collection('excluidos').getOne<Excluido>(id)
}

/**
 * URL pública (backend) do arquivo de assinatura ou documento arquivado na ficha do excluído
 * (copiado do pedido de exclusão do portal na efetivação).
 */
export function getExcluidoFileUrl(record: Excluido, field: 'assinatura' | 'documento'): string {
  const filename = record[field]
  if (!filename) return ''
  return toPublicBackendUrl(pb.files.getURL(record as unknown as Record<string, unknown>, filename))
}

/**
 * Carrega o pedido de exclusão original arquivado (solicitacoes_exclusao) de um excluído,
 * a partir do solicitacao_id gravado na efetivação. Retorna null quando não há pedido vínculado.
 */
export async function getSolicitacaoDoExcluido(
  solicitacaoId: string,
): Promise<SolicitacaoExclusao | null> {
  if (!solicitacaoId) return null
  try {
    return await pb.collection('solicitacoes_exclusao').getOne<SolicitacaoExclusao>(solicitacaoId)
  } catch (err) {
    console.warn('[getSolicitacaoDoExcluido] Pedido não encontrado:', solicitacaoId, err)
    return null
  }
}

/**
 * Busca registro em `excluidos` por CPF exato ou normalizado.
 */
export async function findExcluidoByCpf(cpf: string): Promise<Excluido | null> {
  const cleanCpf = normalizeCpf(cpf)
  if (!cleanCpf) return null
  try {
    return await pb.collection('excluidos').getFirstListItem<Excluido>(`cpf = '${cleanCpf}'`)
  } catch {
    // Tenta busca flexível
    try {
      const list = await pb.collection('excluidos').getList<Excluido>(1, 1, {
        filter: `cpf ~ '${cleanCpf}'`,
        sort: '-created',
      })
      return list.items[0] || null
    } catch {
      return null
    }
  }
}

/**
 * Busca registro em `excluidos` por código de controle.
 */
export async function findExcluidoByControle(controle: number): Promise<Excluido | null> {
  if (!controle) return null
  try {
    return await pb.collection('excluidos').getFirstListItem<Excluido>(`controle = ${controle}`)
  } catch {
    return null
  }
}

/**
 * Busca híbrida em `excluidos` por termo de pesquisa (CPF, nome ou e-mail).
 * Retorna os primeiros registros correspondentes para fallback na busca de associados.
 */
export async function searchExcluidos(query: string, limit = 5): Promise<Excluido[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const cleanCpf = normalizeCpf(trimmed)
  const filters: string[] = []

  if (cleanCpf && cleanCpf.length >= 8) {
    filters.push(`cpf ~ '${cleanCpf}'`)
  }

  const s = trimmed.replace(/'/g, "\\'")
  filters.push(`nome ~ '${s}'`)

  const num = Number(trimmed)
  if (!isNaN(num) && num > 0) {
    filters.push(`controle = ${num}`)
  }

  try {
    const res = await pb.collection('excluidos').getList<Excluido>(1, limit, {
      filter: filters.join(' || '),
      sort: '-data_exclusao',
    })
    return res.items
  } catch (err) {
    console.warn('Erro ao pesquisar excluídos:', err)
    return []
  }
}

/**
 * Cria diretamente um registro em `excluidos` (utilizado pelo importador CSV).
 */
export async function createExcluido(data: Partial<Excluido>): Promise<Excluido> {
  const payload: Record<string, unknown> = { ...data }
  if (data.cpf !== undefined) {
    payload.cpf = normalizeCpf(data.cpf)
  }
  if (data.controle !== undefined) {
    payload.controle = normalizeControle(data.controle)
  }
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim().toUpperCase()
  }
  if (data.motivo !== undefined) {
    payload.motivo = data.motivo.trim().toUpperCase()
  }
  return await pb.collection('excluidos').create<Excluido>(payload)
}

/**
 * Transferência de associado para a coleção de excluídos.
 * v0.0.463: movida para src/services/excluidosTransfer.ts — a cópia em excluidos
 * é SEMPRE um registro NOVO (create puro, sem upsert por controle/CPF). Este
 * reexport mantém os importadores existentes.
 */
export { transferMemberToExcluidos, revertExclusao } from './excluidosTransfer'
/*
 * (antigas implementações de transferMemberToExcluidos/revertExclusao removidas em
 * v0.0.463 — vivem em src/services/excluidosTransfer.ts)
 */
