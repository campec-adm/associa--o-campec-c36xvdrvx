import pb from '@/lib/pocketbase/client'
import { User, Member, PerfilType } from '@/types/association'

export async function getUsers() {
  return await pb.collection('users').getFullList<User>({
    sort: '-created',
  })
}

export async function updateUser(id: string, data: Partial<User>) {
  return await pb.collection('users').update<User>(id, data)
}

/**
 * Troca a senha do próprio usuário autenticado.
 * PocketBase valida oldPassword para garantir que apenas quem sabe a senha atual possa alterá-la.
 * Limpa a flag must_change_password para false após a troca.
 */
export async function changeOwnPassword(userId: string, oldPassword: string, newPassword: string) {
  return await pb.collection('users').update<User>(userId, {
    oldPassword,
    password: newPassword,
    passwordConfirm: newPassword,
    must_change_password: false,
  })
}

/**
 * Permite que um administrador redefina a senha de qualquer usuário sem precisar saber a senha atual.
 * Ao redefinir, marca must_change_password = true para exigir troca no próximo acesso do operador.
 */
export async function adminResetUserPassword(userId: string, newPassword: string) {
  return await pb.collection('users').update<User>(userId, {
    password: newPassword,
    passwordConfirm: newPassword,
    must_change_password: true,
  })
}

export async function createUser(data: {
  email: string
  password?: string
  passwordConfirm?: string
  nome_completo: string
  perfil: PerfilType | string
  usuario_sistema?: boolean
  must_change_password?: boolean
  member_id?: string
  member_cpf?: string
  member_nome?: string
  service_id?: string
}) {
  return await pb.collection('users').create<User>({
    ...data,
    usuario_sistema: data.usuario_sistema !== false,
    must_change_password: data.must_change_password ?? true,
    name: data.nome_completo,
    password: data.password || 'Skip@Pass',
    passwordConfirm: data.passwordConfirm || 'Skip@Pass',
  })
}

export async function deleteUser(id: string) {
  return await pb.collection('users').delete(id)
}
