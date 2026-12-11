/**
 * dtanasc é gravado como meia-noite UTC (ex.: "1997-12-11 00:00:00.000Z").
 * Converter com new Date() e ler em horário local (Brasil, UTC−3) desloca a data
 * para o dia anterior (10/12). Extrair as partes DIRETO da string evita o bug —
 * mesma abordagem do backend (substr(dtanasc, 9, 2) em dashboard_stats.js).
 */

const REGEX_ISO_DATA = /^(\d{4})-(\d{2})-(\d{2})/

export interface PartesDataNascimento {
  ano: string
  mes: string
  dia: string
}

/** Extrai ano/mês/dia direto da string ISO de nascimento; null se inválida. */
export function partesDataNascimento(
  valor: string | undefined | null,
): PartesDataNascimento | null {
  if (!valor) return null
  const match = REGEX_ISO_DATA.exec(String(valor).trim())
  if (!match) return null
  return { ano: match[1], mes: match[2], dia: match[3] }
}

/** Dia de nascimento com 2 dígitos ('--' quando a data não é parseável). */
export function diaNascimento(valor: string | undefined | null): string {
  return partesDataNascimento(valor)?.dia ?? '--'
}

/** Mês de nascimento (1..12) a partir da string ISO; null quando inválida. */
export function mesNascimento(valor: string | undefined | null): number | null {
  const partes = partesDataNascimento(valor)
  if (!partes) return null
  return Number(partes.mes)
}

/** Formata como dd/mm/aaaa a partir da string ISO, sem criar Date. */
export function formatarDataNascimento(valor: string | undefined | null): string {
  const partes = partesDataNascimento(valor)
  if (!partes) return '-'
  return `${partes.dia}/${partes.mes}/${partes.ano}`
}
