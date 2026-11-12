import pb from '@/lib/pocketbase/client'

/**
 * Contadores numéricos persistentes no PocketBase (coleção `app_counters`).
 *
 * Cada contador é um registro com `chave` única e `valor` inteiro. O
 * incremento é "ler + gravar valor+1" pelo SDK; em caso de colisão concorrente
 * o valor é relido e o incremento refeito (até 3 tentativas). Reimpressão de
 * recibo NÃO chama o incremento — só a emissão original.
 */

export const CONTADOR_RECIBO_PAGAMENTO = 'recibo_pagamento'

interface AppCounterRecord {
  id: string
  chave: string
  valor: number
}

/** Garante que o registro do contador exista (cria com valor 0 se faltar). */
async function ensureCounter(chave: string): Promise<AppCounterRecord> {
  try {
    return await pb.collection('app_counters').getFirstListItem(`chave = "${chave}"`)
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status
    if (status === 404) {
      // cria se ainda não existe (auto-recuperação, ex. banco novo)
      return await pb.collection('app_counters').create({ chave, valor: 0 })
    }
    throw err
  }
}

/**
 * Incrementa o contador e devolve o novo valor (1, 2, 3, ...).
 * Persistido no backend — reimpressões NÃO incrementam, apenas novas emissões.
 */
export async function incrementarContador(chave: string): Promise<number> {
  let rec = await ensureCounter(chave)
  let attempts = 0
  while (attempts < 3) {
    attempts++
    const novoValor = (Number(rec.valor) || 0) + 1
    try {
      rec = await pb.collection('app_counters').update(rec.id, { valor: novoValor })
      return Number(rec.valor) || novoValor
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status
      // 404 = registro sumiu (banco restaurado); recria e tenta de novo
      if (status === 404) {
        rec = await ensureCounter(chave)
        continue
      }
      // conflito de atualização concorrente: relê e tenta novamente
      if (attempts < 3) {
        rec = await ensureCounter(chave)
        continue
      }
      throw err
    }
  }
  throw new Error('Não foi possível obter o número do recibo (contador).')
}

/** Número formatado do recibo: RC-0001, RC-0002, ... */
export function formatarNumeroRecibo(seq: number): string {
  return `RC-${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`
}
