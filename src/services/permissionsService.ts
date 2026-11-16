import pb from '@/lib/pocketbase/client'
import { MENU_PERMISSIONS, PermissaoMenuKey, perfisDefault } from '@/lib/menuPermissions'

/**
 * Serviço da Matriz de Permissões (acesso POR USUÁRIO aos menus do sistema).
 *
 * Estrutura no banco: coleção "user_menu_permissions" com um registro por usuário,
 * campo JSON "menus" = array de chaves de menu liberadas (ver src/lib/menuPermissions.ts).
 * Sem registro => fallback para o comportamento atual derivado do perfil (perfisDefault).
 */

export const PERMISSOES_COLLECTION = 'user_menu_permissions'

export interface UserMenuPermissionRecord {
  id: string
  user: string
  menus: PermissaoMenuKey[] | string
  updated_by?: string
  created: string
  updated: string
}

export interface UsuarioPermissoes {
  userId: string
  menus: PermissaoMenuKey[]
}

/** Carrega todas as permissões de menu existentes (um registro por usuário) */
export async function getAllUserMenuPermissions(): Promise<UserMenuPermissionRecord[]> {
  try {
    return await pb.collection(PERMISSOES_COLLECTION).getFullList<UserMenuPermissionRecord>({
      sort: '-updated',
    })
  } catch (err) {
    // 404 = coleção ainda não migrada; outros erros são logados
    console.warn('[permissionsService] Erro ao carregar permissões de menu:', err)
    return []
  }
}

/** Carrega as permissões de um único usuário */
export async function getUserMenuPermissions(
  userId: string,
): Promise<UserMenuPermissionRecord | null> {
  try {
    const list = await pb
      .collection(PERMISSOES_COLLECTION)
      .getList<UserMenuPermissionRecord>(1, 1, {
        filter: `user = "${userId}"`,
      })
    return list.items[0] || null
  } catch {
    return null
  }
}

/** Salva (create ou update) a matriz de menus de um usuário */
export async function saveUserMenuPermissions(
  userId: string,
  menus: PermissaoMenuKey[],
  updatedBy?: string,
): Promise<UserMenuPermissionRecord> {
  const existing = await getUserMenuPermissions(userId)
  if (existing) {
    return await pb
      .collection(PERMISSOES_COLLECTION)
      .update<UserMenuPermissionRecord>(existing.id, {
        menus,
        updated_by: updatedBy || '',
      })
  }
  return await pb.collection(PERMISSOES_COLLECTION).create<UserMenuPermissionRecord>({
    user: userId,
    menus,
    updated_by: updatedBy || '',
  })
}

/** Normaliza o campo menus (pode vir string JSON do backend) para array de chaves válidas */
export function parseMenusField(
  raw: PermissaoMenuKey[] | string | null | undefined,
): PermissaoMenuKey[] {
  if (!raw) return []
  let arr: unknown = raw
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(arr)) return []
  const valid = new Set<string>(MENU_PERMISSIONS.map((m) => m.key))
  return (arr as string[]).filter((k): k is PermissaoMenuKey => valid.has(k))
}

/**
 * Resolve as chaves de menu liberadas para um usuário.
 * Admin sempre tem tudo. Sem registro salvo => comportamento atual (derivado do perfil + diretoria).
 */
export async function resolveMenusParaUsuario(
  userId: string,
  perfil: string,
  isDiretoria: boolean,
): Promise<PermissaoMenuKey[]> {
  if (perfil === 'admin') {
    return MENU_PERMISSIONS.map((m) => m.key)
  }
  try {
    const rec = await getUserMenuPermissions(userId)
    if (rec) {
      const menus = parseMenusField(rec.menus)
      // Admin (defesa extra): se o registro existir, garante pelo menos o que o perfil já tinha
      // Regra mantida: atendente nunca ganha menus de Administração por seed — mas se o admin
      // marcar manualmente, respeitamos. Aqui retornamos exatamente o que está na matriz.
      return menus
    }
  } catch (err) {
    console.warn('[permissionsService] Erro ao resolver permissões do usuário:', err)
  }
  // Sem registro: comportamento atual
  return perfisDefault(perfil, isDiretoria)
}
