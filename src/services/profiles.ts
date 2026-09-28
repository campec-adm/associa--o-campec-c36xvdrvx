import pb from '@/lib/pocketbase/client'
import { ProfileRecord } from '@/types/association'

export const SYSTEM_PROTECTED_PROFILES = ['admin', 'analista', 'atendente'] as const

/**
 * Normaliza perfil para formato padrão (código / chave em minúsculas)
 */
export function normalizeProfileCode(val?: string): string {
  const s = (val || '').trim().toLowerCase()
  if (s === 'administrador' || s === 'admin') return 'admin'
  if (s === 'analista') return 'analista'
  if (s === 'atendente') return 'atendente'
  return s
}

/**
 * Verifica se um perfil é um dos perfis nativos essenciais do sistema
 */
export function isBasicSystemProfile(
  profile: ProfileRecord | { codigo?: string; nome?: string },
): boolean {
  const cod = normalizeProfileCode(profile.codigo || profile.nome)
  return cod === 'admin' || cod === 'analista' || cod === 'atendente'
}

/**
 * Retorna todos os perfis cadastrados
 */
export async function getAllProfiles(): Promise<ProfileRecord[]> {
  try {
    const records = await pb.collection('profiles').getFullList<ProfileRecord>({
      sort: 'nome',
    })
    return records
  } catch (err) {
    console.error('Erro ao buscar perfis:', err)
    return []
  }
}

/**
 * Cria um novo perfil com validação de nome único
 */
export async function createProfile(data: {
  nome: string
  codigo?: string
  descricao?: string
}): Promise<ProfileRecord> {
  const cleanNome = data.nome.trim()
  const cleanCodigo = normalizeProfileCode(data.codigo || cleanNome)

  const payload = {
    nome: cleanNome,
    codigo: cleanCodigo,
    descricao: (data.descricao || '').trim(),
  }

  return await pb.collection('profiles').create<ProfileRecord>(payload)
}

/**
 * Atualiza um perfil existente
 */
export async function updateProfile(
  id: string,
  data: {
    nome?: string
    codigo?: string
    descricao?: string
  },
): Promise<ProfileRecord> {
  const payload: Record<string, unknown> = {}
  if (data.nome !== undefined) {
    payload.nome = data.nome.trim()
  }
  if (data.codigo !== undefined) {
    payload.codigo = normalizeProfileCode(data.codigo)
  }
  if (data.descricao !== undefined) {
    payload.descricao = data.descricao.trim()
  }
  return await pb.collection('profiles').update<ProfileRecord>(id, payload)
}

/**
 * Exclui um perfil (com bloqueio para os perfis básicos)
 */
export async function deleteProfile(id: string): Promise<boolean> {
  return await pb.collection('profiles').delete(id)
}

/**
 * Conta quantos usuários utilizam um determinado perfil
 */
export async function countUsersByProfile(profile: ProfileRecord): Promise<number> {
  try {
    const cod = normalizeProfileCode(profile.codigo || profile.nome)
    const nome = profile.nome.trim().replace(/'/g, "\\'")

    const filters: string[] = []
    if (cod) {
      filters.push(`perfil = '${cod}'`)
    }
    if (nome && nome.toLowerCase() !== cod.toLowerCase()) {
      filters.push(`perfil = '${nome}'`)
    }

    if (filters.length === 0) return 0

    const result = await pb.collection('users').getList(1, 1, {
      filter: filters.join(' || '),
      fields: 'id',
    })
    return result.totalItems
  } catch (err) {
    console.error('Erro ao contar usuários do perfil:', err)
    return 0
  }
}

/**
 * Retorna mapa de contagem de usuários para uma lista de perfis
 */
export async function getProfilesUsageCounts(
  profiles: ProfileRecord[],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  if (!profiles.length) return counts

  await Promise.all(
    profiles.map(async (p) => {
      counts[p.id] = await countUsersByProfile(p)
    }),
  )
  return counts
}

/**
 * Checa duplicidade de nome
 */
export async function checkDuplicateProfileName(
  nome: string,
  excludeId?: string,
): Promise<boolean> {
  try {
    const clean = nome.trim().toLowerCase().replace(/'/g, "\\'")
    if (!clean) return false

    const list = await pb.collection('profiles').getFullList<ProfileRecord>({
      filter: `nome ~ '${clean}'`,
    })
    return list.some((item) => item.id !== excludeId && item.nome.trim().toLowerCase() === clean)
  } catch (err) {
    console.error('Erro ao verificar duplicidade de perfil:', err)
    return false
  }
}
