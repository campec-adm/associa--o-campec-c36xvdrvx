import React from 'react'
import SemPermissaoPage from '@/pages/SemPermissaoPage'
import { usePermissoes } from '@/hooks/usePermissoes'
import { PermissaoMenuKey } from '@/lib/menuPermissions'

/**
 * Guarda de rota pela Matriz de Permissões:
 * a rota só renderiza se o menu correspondente estiver liberado para o usuário.
 * Admin (e usuários sem registro na matriz = comportamento atual por perfil) passam.
 */
export const MenuGuard: React.FC<{ menuKey: PermissaoMenuKey; children: React.ReactNode }> = ({
  menuKey,
  children,
}) => {
  const { menusPermitidos } = usePermissoes()

  if (menusPermitidos === null) {
    // admin, ou usuário sem registro na matriz: comportamento atual (por perfil)
    return <>{children}</>
  }
  if (menusPermitidos.includes(menuKey)) {
    return <>{children}</>
  }
  return <SemPermissaoPage />
}
