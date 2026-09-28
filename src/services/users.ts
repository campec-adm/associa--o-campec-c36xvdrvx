import pb from '@/lib/pocketbase/client'
import { User, Member, PerfilType } from '@/types/association'

export async function getUsers() {
  return await pb.collection('users').getFullList<User>({
    sort: '-created',
  })
}

export async function getSystemMembers() {
  return await pb.collection('members').getFullList<Member>({
    filter: 'usuario_sistema = true',
    sort: 'nome',
  })
}

export async function updateMemberSystemAccess(
  id: string,
  data: { usuario_sistema?: boolean; perfil?: PerfilType },
) {
  return await pb.collection('members').update<Member>(id, data)
}

export async function updateUser(id: string, data: Partial<User>) {
  return await pb.collection('users').update<User>(id, data)
}

export async function createUser(data: {
  email: string
  password?: string
  passwordConfirm?: string
  nome_completo: string
  perfil: PerfilType
  usuario_sistema: boolean
}) {
  return await pb.collection('users').create<User>({
    ...data,
    name: data.nome_completo,
    password: data.password || 'Skip@Pass',
    passwordConfirm: data.passwordConfirm || 'Skip@Pass',
  })
}

export async function deleteUser(id: string) {
  return await pb.collection('users').delete(id)
}
