/**
 * Bola de adimplência da tela /pilates (0.0.372) — ponto colorido à esquerda do
 * nome do aluno, em toda a tela (Grade do dia, Pesquisa de aluno e Lista de
 * Espera) e também na lista em linha dos faltosos.
 *
 * Regra: usa a MESMA lógica de adimplência da Agenda de Serviços
 * (checkMemberAdimplencia, de services.ts — verde = adimplente, vermelho =
 * inadimplente). Exibição:
 *  - 🟢 verde    = adimplente (ou isento por vínculo — não há mensalidade em atraso)
 *  - 🔴 vermelho = inadimplente (competência vencida em aberto)
 *  - ⚪ cinza    = pretendente não sócio / sem vínculo de mensalidade
 */
import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { checkMemberAdimplencia } from '@/services/services'
import type { AdimplenciaStatus } from '@/services/legalCases'

export type BolaAdimplenciaNivel = 'verde' | 'vermelho' | 'cinza'

export function bolaDeStatus(
  status: AdimplenciaStatus['status'] | undefined,
): BolaAdimplenciaNivel {
  switch (status) {
    case 'inadimplente':
      return 'vermelho'
    case 'adimplente':
    case 'isento':
      return 'verde'
    default:
      // nao_socio, nao_calculado ou ausente
      return 'cinza'
  }
}

const CORES: Record<BolaAdimplenciaNivel, string> = {
  verde: 'bg-emerald-500',
  vermelho: 'bg-red-500',
  cinza: 'bg-slate-300',
}

const TITULOS: Record<BolaAdimplenciaNivel, string> = {
  verde: 'Adimplente',
  vermelho: 'Inadimplente',
  cinza: 'Não sócio / sem vínculo de mensalidade',
}

/**
 * Carrega o mapa member_id → nível da bola, com a lógica de adimplência da
 * Agenda (checkMemberAdimplencia). Sócios sem mensalidade registrada (caso de
 * isento por vínculo sem flag no cadastro) ficam verdes: sem pagamento vencido.
 */
export function useBolasAdimplencia(
  targets: Array<{ key: string; memberId?: string | null }>,
  deps: unknown[],
): Record<string, BolaAdimplenciaNivel> {
  const [map, setMap] = useState<Record<string, BolaAdimplenciaNivel>>({})

  const chave = targets.map((t) => `${t.key}:${t.memberId || ''}`).join('|')

  useEffect(() => {
    let active = true
    if (!chave) return
    const lista = chave
      .split('|')
      .filter(Boolean)
      .map((s) => {
        const [k, ...rest] = s.split(':')
        const memberId = rest.join(':')
        return { key: k, memberId: memberId || null }
      })
    const faltando = lista.filter((t) => map[t.key] === undefined)
    if (faltando.length === 0) return // eslint-disable-next-line react-hooks/exhaustive-deps
    ;(async () => {
      const novos: Record<string, BolaAdimplenciaNivel> = {}
      await Promise.all(
        faltando.map(async (t) => {
          if (!t.memberId) {
            novos[t.key] = 'cinza'
            return
          }
          try {
            const res = await checkMemberAdimplencia(t.memberId)
            novos[t.key] = res.atrasadosCount > 0 ? 'vermelho' : 'verde'
          } catch {
            novos[t.key] = 'cinza'
          }
        }),
      )
      if (active && Object.keys(novos).length > 0) {
        setMap((prev) => ({ ...prev, ...novos }))
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave])

  return map
}

/** O ponto colorido em si. */
export default function BolaAdimplencia({
  nivel,
  className = '',
}: {
  nivel: BolaAdimplenciaNivel
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      title={TITULOS[nivel]}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${CORES[nivel]} ${className}`}
    />
  )
}

/** Busca pontual (fora de React) do nível da bola de um member. */
export async function bolaNivelPorMember(memberId?: string | null): Promise<BolaAdimplenciaNivel> {
  if (!memberId) return 'cinza'
  try {
    const res = await checkMemberAdimplencia(memberId)
    return res.atrasadosCount > 0 ? 'vermelho' : 'verde'
  } catch {
    return 'cinza'
  }
}

/** Verificação auxiliar usada pelo PilatesEsperaTab (consulta members por CPF). */
export async function memberIdPorCpf(cpf: string): Promise<string | null> {
  const digits = (cpf || '').replace(/\D/g, '')
  if (!digits) return null
  try {
    const list = await pb.collection('members').getList(1, 1, {
      filter: `cpf = '${digits}'`,
      requestKey: null,
    })
    return list.items[0]?.id || null
  } catch {
    return null
  }
}
