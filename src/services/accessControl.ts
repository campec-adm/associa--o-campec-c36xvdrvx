import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import { nameMatches, nameServerFilter, normalizeText } from '@/services/accessSearch'

export interface AccessDestination {
  id: string
  codigo: string
  descricao: string
  agenda?: boolean
  operador?: string
  dataCadastro?: string
}

export interface AccessLog {
  id: string
  socio?: string | number // '1' = Sócio, '2' = Visitante
  cpf?: string
  nome?: string
  codigo?: string
  dataEntrada?: string
  horaEntrada?: string
  dataSaida?: string
  horaSaida?: string
  operador?: string
  dataCadastro?: string
  foto?: string
  collectionId?: string
  expand?: Record<string, unknown>
}

export interface AccessLogFilters {
  dataEntradaDe?: string
  dataEntradaAte?: string
  nome?: string
}

export interface AccessCandidate {
  source: 'access_log' | 'historico' | 'member' | 'excluido' | 'novo'
  socio: '1' | '2'
  cpf: string
  nome: string
  situacao: string // rótulo para a lista de correspondências
  situacaoTipo: 'dentro' | 'historico' | 'socio' | 'excluido' | 'visitante'
  destino?: string
  destinoCodigo?: string
  openLog?: AccessLog // quando source === 'access_log'
  lastLog?: AccessLog // último registro histórico fechado (source === 'historico')
  photoUrl?: string | null
}

export const SOCIO_LABEL: Record<string, string> = {
  '1': 'Sócio',
  '2': 'Visitante',
}

export function getAccessLogFileUrl(log: AccessLog): string | null {
  if (!log.foto || !log.collectionId) return null
  return pb.files.getUrl(log as unknown as Record<string, unknown>, log.foto, { thumb: '100x100' })
}

export async function listAccessDestinations(): Promise<AccessDestination[]> {
  try {
    const list = await pb.collection('access_destinations').getFullList({
      sort: 'codigo',
      requestKey: null,
    })
    return list as unknown as AccessDestination[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar destinos:', err)
    return []
  }
}

export async function listOpenAccessLogs(): Promise<AccessLog[]> {
  try {
    const list = await pb.collection('access_logs').getList(1, 200, {
      filter: "dataSaida = ''",
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    return list.items as unknown as AccessLog[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar entradas abertas:', err)
    return []
  }
}

export async function listAccessHistory(filters: AccessLogFilters): Promise<AccessLog[]> {
  const parts: string[] = []
  if (filters.dataEntradaDe) parts.push(`dataEntrada >= '${filters.dataEntradaDe} 00:00:00'`)
  if (filters.dataEntradaAte) parts.push(`dataEntrada <= '${filters.dataEntradaAte} 23:59:59'`)
  if (filters.nome) parts.push(nameServerFilter(filters.nome))
  try {
    const list = await pb.collection('access_logs').getList(1, 200, {
      filter: parts.join(' && '),
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    return list.items as unknown as AccessLog[]
  } catch (err) {
    console.warn('[accessControl] Erro ao listar histórico:', err)
    return []
  }
}

/** Candidatos por fonte (limite do servidor; a lista final é filtrada no cliente). */
const SEARCH_LIMIT = 500

function itemsOf<T>(r: PromiseSettledResult<{ items: unknown[] }>, label: string): T[] {
  if (r.status === 'fulfilled') return r.value.items as T[]
  console.warn(`[accessControl] Erro ao buscar ${label}:`, r.reason)
  return []
}

/**
 * Cascade de pesquisa do Controle de Acesso. As quatro buscas rodam EM PARALELO:
 * (a) entrada aberta em access_logs (botão SAÍDA)
 * (b) histórico em access_logs sem filtro de saída (cargas antigas)
 * (c) members
 * (d) excluidos
 * Por CPF exato: entrada aberta; senão histórico/sócios; senão excluídos.
 * Por nome: todas as fontes, na ordem de prioridade, sem acento e sem maiúsculas.
 * O chamador decide se abre formulário de novo cadastro quando vazio.
 * A busca por NOME ignora acentuação (JOAO acha JOÃO, AUIAR acha AUIÁR):
 * o filtro do servidor expande o prefixo nas variantes acentuadas (lower/upper)
 * e a filtragem final no cliente compara texto normalizado dos DOIS lados.
 */
export async function searchAccessCandidates(term: string): Promise<AccessCandidate[]> {
  const clean = term.trim()
  if (!clean) return []
  const digits = clean.replace(/\D/g, '')
  const isCpfSearch = digits.length >= 5 && !/[a-zA-Z]/.test(clean)
  const cpf = isCpfSearch ? normalizeCpf(clean) || '' : ''
  const byCpf = !!cpf
  const scope = byCpf ? `cpf = '${cpf}'` : nameServerFilter(clean)
  const keep = (nome?: string) => byCpf || nameMatches(nome, clean)

  const [openRes, histRes, memRes, excRes] = await Promise.allSettled([
    pb.collection('access_logs').getList(1, SEARCH_LIMIT, {
      filter: `(${scope}) && dataSaida = ''`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    }),
    pb.collection('access_logs').getList(1, SEARCH_LIMIT, {
      filter: scope,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    }),
    pb.collection('members').getList(1, SEARCH_LIMIT, {
      filter: scope,
      sort: 'nome',
      requestKey: null,
    }),
    pb.collection('excluidos').getList(1, SEARCH_LIMIT, {
      filter: `(${scope}) && data_exclusao != ''`,
      sort: 'nome',
      requestKey: null,
    }),
  ])

  // (a) entradas abertas
  const open: AccessCandidate[] = itemsOf<AccessLog>(openRes, 'entradas abertas')
    .filter((log) => keep(log.nome))
    .map((log) => ({
      source: 'access_log',
      socio: log.socio === '2' || log.socio === 2 ? '2' : '1',
      cpf: log.cpf ? formatCpf(log.cpf) : '',
      nome: log.nome || '',
      situacao: 'Entrada aberta no prédio',
      situacaoTipo: 'dentro',
      openLog: log,
      photoUrl: getAccessLogFileUrl(log),
    }))

  // (b) histórico — registro mais recente de cada pessoa (dedupe por CPF/nome)
  const hist: AccessCandidate[] = itemsOf<AccessLog>(histRes, 'histórico de acessos')
    .filter((log) => keep(log.nome))
    .map((log) => {
      const dataEntrada = log.dataEntrada ? log.dataEntrada.slice(0, 10) : ''
      return {
        source: 'historico',
        socio: log.socio === '2' || log.socio === 2 ? '2' : '1',
        cpf: log.cpf ? formatCpf(log.cpf) : '',
        nome: log.nome || '',
        situacao: `Última visita: ${dataEntrada.split('-').reverse().join('/')} às ${
          log.horaEntrada || '—'
        }${log.codigo ? ` • Destino: ${log.codigo}` : ''}`,
        situacaoTipo: 'historico',
        destinoCodigo: log.codigo || undefined,
        lastLog: log,
        photoUrl: getAccessLogFileUrl(log),
      }
    })

  // (c) sócios
  const members: AccessCandidate[] = itemsOf<{ cpf?: string; nome?: string }>(memRes, 'members')
    .filter((m) => keep(m.nome))
    .map((m) => ({
      source: 'member',
      socio: '1',
      cpf: m.cpf ? formatCpf(m.cpf) : '',
      nome: m.nome || '',
      situacao: 'Sócio ativo',
      situacaoTipo: 'socio',
      photoUrl: null,
    }))

  // (d) excluídos
  const excluidos: AccessCandidate[] = itemsOf<{ cpf?: string; nome?: string }>(excRes, 'excluídos')
    .filter((e) => keep(e.nome))
    .map((e) => ({
      source: 'excluido',
      socio: '1',
      cpf: e.cpf ? formatCpf(e.cpf) : '',
      nome: e.nome || '',
      situacao: 'Associado excluído',
      situacaoTipo: 'excluido',
      photoUrl: null,
    }))

  const results = byCpf
    ? open.length > 0
      ? open
      : [...hist, ...members].length > 0
        ? [...hist, ...members]
        : excluidos
    : [...open, ...hist, ...members, ...excluidos]

  const final = dedupe(results)

  // Fotos arquivadas por CPF (access_logs.foto) para candidatos que saíram de
  // members/excluidos — o card e a lista exibem o thumbnail da última entrada.
  const missing = final.filter((c) => !c.photoUrl && normalizeCpf(c.cpf || ''))
  if (missing.length > 0) {
    const photos = await fetchLatestPhotosByCpf(missing.map((c) => c.cpf))
    if (photos.size > 0) {
      for (const c of final) {
        if (!c.photoUrl) {
          const url = photos.get(normalizeCpf(c.cpf || ''))
          if (url) c.photoUrl = url
        }
      }
    }
  }
  return final
}

/**
 * Busca EM LOTE a foto mais recente arquivada por CPF nos access_logs
 * (uma única consulta com filtro IN, ordenada da mais recente para a mais
 * antiga — primeiro registro com foto de cada CPF vence). Evita N+1: a lista
 * de candidatos tem até ~15 pessoas. Retorna mapa cpf normalizado → URL.
 */
const PHOTO_BATCH_LIMIT = 300

async function fetchLatestPhotosByCpf(cpfs: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const unique = [...new Set(cpfs.map((c) => normalizeCpf(c || '')).filter(Boolean))]
  if (unique.length === 0) return map
  const inFilter = `cpf IN (${unique.map((c) => `'${c}'`).join(',')})`
  try {
    const list = await pb.collection('access_logs').getList(1, PHOTO_BATCH_LIMIT, {
      filter: `${inFilter} && foto != ''`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    for (const log of list.items as unknown as AccessLog[]) {
      const key = normalizeCpf(log.cpf || '')
      if (!key || map.has(key)) continue
      const url = getAccessLogFileUrl(log)
      if (url) map.set(key, url)
    }
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar fotos arquivadas por CPF:', err)
  }
  return map
}

/** Remove duplicados por cpf normalizado (mesma pessoa achada em mais de uma base). */
function dedupe(candidates: AccessCandidate[]): AccessCandidate[] {
  const seen = new Set<string>()
  return candidates.filter((c) => {
    const key = normalizeCpf(c.cpf || '') || `nome:${c.nome.toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export interface RegisterEntradaInput {
  socio: '1' | '2'
  cpf: string
  nome: string
  codigo: string
  operador: string
  fotoFile?: File | null
}

const todayIso = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const nowHHmm = () => {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/**
 * Baixa a foto arquivada mais recente do CPF (registro com foto != '') como
 * File, para reaproveitá-la na nova entrada — a foto segue a pessoa. Retorna
 * null quando a pessoa nunca fotografou ou em caso de falha de rede.
 */
async function fetchArchivedPhotoFile(cpf: string): Promise<File | null> {
  try {
    const rec = await pb.collection('access_logs').getList(1, 1, {
      filter: `cpf = '${cpf}' && foto != ''`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    const log = rec.items[0] as unknown as AccessLog | undefined
    if (!log?.foto) return null
    const url = pb.files.getUrl(log as unknown as Record<string, unknown>, log.foto)
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return new File([blob], log.foto, { type: blob.type || 'image/jpeg' })
  } catch (err) {
    console.warn('[accessControl] Erro ao reaproveitar foto arquivada:', err)
    return null
  }
}

/**
 * Registra a entrada da pessoa (data/hora atuais + operador logado).
 * Sem captura ao vivo (fotoFile), a foto arquivada por CPF é reaproveitada:
 * o novo registro nasce com a última foto da pessoa. A captura ao vivo
 * prevalece quando houver.
 */
export async function registrarEntrada(input: RegisterEntradaInput): Promise<AccessLog> {
  const nowIso = new Date().toISOString()
  const cpf = normalizeCpf(input.cpf || '')
  const payload: Record<string, unknown> = {
    socio: input.socio,
    cpf,
    nome: input.nome.trim(),
    codigo: input.codigo,
    dataEntrada: `${todayIso()} 00:00:00.000Z`,
    horaEntrada: nowHHmm(),
    operador: input.operador,
    dataCadastro: nowIso,
  }
  const foto = input.fotoFile || (cpf ? await fetchArchivedPhotoFile(cpf) : null)
  const created = await pb.collection('access_logs').create(payload)
  if (foto) {
    const form = new FormData()
    form.append('foto', foto)
    const updated = await pb
      .collection('access_logs')
      .update((created as unknown as AccessLog).id, form)
    return updated as unknown as AccessLog
  }
  return created as unknown as AccessLog
}

/** Grava a saída (dataSaida/horaSaida atuais) de uma entrada aberta. */
export async function registrarSaida(logId: string): Promise<AccessLog> {
  const nowIso = new Date().toISOString()
  const updated = await pb.collection('access_logs').update(logId, {
    dataSaida: `${todayIso()} 00:00:00.000Z`,
    horaSaida: nowHHmm(),
  })
  void nowIso
  return updated as unknown as AccessLog
}

/**
 * Último destino registrado para o CPF em access_logs (registro mais recente
 * por dataEntrada/horaEntrada). Retorna '' quando a pessoa nunca entrou —
 * usado para pré-selecionar o campo Destino ao registrar nova entrada.
 */
export async function getLastDestinoByCpf(cpf: string): Promise<string> {
  const clean = normalizeCpf(cpf || '')
  if (!clean) return ''
  try {
    const rec = await pb.collection('access_logs').getList(1, 1, {
      filter: `cpf = '${clean}' && codigo != ''`,
      sort: '-dataEntrada,-horaEntrada',
      requestKey: null,
    })
    const log = rec.items[0] as unknown as AccessLog | undefined
    return log?.codigo || ''
  } catch (err) {
    console.warn('[accessControl] Erro ao buscar último destino:', err)
    return ''
  }
}

/** Anexa/atualiza a foto de um registro de acesso existente (arquivada por CPF). */
export async function anexarFotoAcesso(logId: string, file: File): Promise<AccessLog> {
  const form = new FormData()
  form.append('foto', file)
  const updated = await pb.collection('access_logs').update(logId, form)
  return updated as unknown as AccessLog
}
