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
 */
export async function changeOwnPassword(userId: string, oldPassword: string, newPassword: string) {
  return await pb.collection('users').update<User>(userId, {
    oldPassword,
    password: newPassword,
    passwordConfirm: newPassword,
  })
}

/**
 * Permite que um administrador redefina a senha de qualquer usuário sem precisar saber a senha atual.
 */
export async function adminResetUserPassword(userId: string, newPassword: string) {
  return await pb.collection('users').update<User>(userId, {
    password: newPassword,
    passwordConfirm: newPassword,
  })
}

export async function createUser(data: {
  email: string
  password?: string
  passwordConfirm?: string
  nome_completo: string
  perfil: PerfilType | string
  usuario_sistema?: boolean
  member_id?: string
  member_cpf?: string
  member_nome?: string
  service_id?: string
}) {
  return await pb.collection('users').create<User>({
    ...data,
    usuario_sistema: data.usuario_sistema !== false,
    name: data.nome_completo,
    password: data.password || 'Skip@Pass',
    passwordConfirm: data.passwordConfirm || 'Skip@Pass',
  })
}

export async function deleteUser(id: string) {
  return await pb.collection('users').delete(id)
}
