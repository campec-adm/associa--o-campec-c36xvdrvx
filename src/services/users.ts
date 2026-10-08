import pb from '@/lib/pocketbase/client'
import { RecordModel } from 'pocketbase'
import { User, Member, PerfilType } from '@/types/association'

export async function getUsers() {
  return await pb.collection('users').getFullList<User>({
    sort: '-created',
  })
}

export async function updateUser(id: string, data: Partial<User>) {
  const updated = await pb.collection('users').update<User>(id, data)

  // Se o usuário editado for o próprio usuário autenticado no cliente,
  // renova a sessão para refletir os dados atualizados (nome, perfil, etc.) no authStore.
  if (pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id === id) {
    try {
      await pb.collection('users').authRefresh<User>()
    } catch {
      // Se não conseguiu dar authRefresh mas a atualização de dados foi 200,
      // salva o record atualizado no authStore mantendo o token atual.
      pb.authStore.save(pb.authStore.token, updated as unknown as RecordModel)
    }
  }

  return updated
}

/**
 * Troca a senha do próprio usuário autenticado.
 * PocketBase valida oldPassword para garantir que apenas quem sabe a senha atual possa alterá-la.
 * Limpa a flag must_change_password para false após a troca.
 */
export async function changeOwnPassword(userId: string, oldPassword: string, newPassword: string) {
  const updated = await pb.collection('users').update<User>(userId, {
    oldPassword,
    password: newPassword,
    passwordConfirm: newPassword,
    must_change_password: false,
  })

  // Se o usuário que teve a senha alterada for o usuário atualmente autenticado no cliente,
  // o PocketBase invalida o tokenKey anterior. Reautenticamos imediatamente com a nova senha
  // para que o cliente receba um novo JWT válido e continue na mesma tela sem 404/401 nem logout.
  if (pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id === userId) {
    const authEmail = pb.authStore.record.email || updated.email
    if (authEmail) {
      try {
        await pb.collection('users').authWithPassword<User>(authEmail, newPassword)
      } catch (authErr) {
        console.warn('[changeOwnPassword] Falha ao reautenticar automaticamente:', authErr)
      }
    }
  }

  return updated
}

/**
 * Permite que um administrador redefina a senha de qualquer usuário sem precisar saber a senha atual.
 * Ao redefinir, marca must_change_password = true para exigir troca no próximo acesso do operador.
 */
export async function adminResetUserPassword(
  userId: string,
  newPassword: string,
  mustChangePassword: boolean = true,
) {
  let updated: User

  // 1. Tenta via endpoint administrativo dedicado primeiro (executado no servidor com $app.save)
  let hookSuccess = false
  try {
    const response = await pb.send<{
      success: boolean
      message?: string
      user?: { id: string; email: string; name: string }
    }>('/backend/v1/users/admin-reset-password', {
      method: 'POST',
      body: {
        userId,
        newPassword,
        mustChangePassword,
      },
    })

    if (response && response.success) {
      hookSuccess = true
      // Carrega o registro atualizado
      updated = await pb.collection('users').getOne<User>(userId)
    }
  } catch (hookErr: unknown) {
    console.warn(
      '[adminResetUserPassword] Endpoint dedicado retornou erro, tentando fallback SDK:',
      hookErr,
    )
  }

  // 2. Se o endpoint dedicado não concluiu com sucesso, tenta fallback direto via SDK com manageRule
  if (!hookSuccess) {
    updated = await pb.collection('users').update<User>(userId, {
      password: newPassword,
      passwordConfirm: newPassword,
      must_change_password: mustChangePassword,
    })
  }

  // 3. Se o admin estiver redefinindo a senha da sua própria conta logada,
  // reautentica para não invalidar a sessão do próprio admin.
  // Se for de outro usuário, a sessão do admin permanece intacta.
  if (pb.authStore.isValid && pb.authStore.record && pb.authStore.record.id === userId) {
    const authEmail = pb.authStore.record.email || updated!.email
    if (authEmail) {
      try {
        await pb.collection('users').authWithPassword<User>(authEmail, newPassword)
      } catch (authErr) {
        console.warn('[adminResetUserPassword] Falha ao reautenticar sessão própria:', authErr)
      }
    }
  }

  return updated!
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
