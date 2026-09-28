/**
 * Helper para formatação amigável do motivo de exclusão.
 * Regra do negócio:
 * 1. Se motivo_exclusao for vazio, nulo ou consistir apenas em espaços: retorna 'motivo não informado' (ou fallback customizado).
 * 2. Se for uma string de data compacta de 8 dígitos (aaaammdd): NUNCA exibir números sem sentido — retorna 'motivo não informado'.
 * 3. Se for um motivo/descrição legítimo: retorna o texto original limpo.
 */
export function formatMotivoExclusao(
  motivo?: string | null,
  options?: { capitalize?: boolean; fallback?: string },
): string {
  const fallback =
    options?.fallback ?? (options?.capitalize ? 'Motivo não informado' : 'motivo não informado')

  if (!motivo) return fallback

  const trimmed = String(motivo).trim()
  if (!trimmed) return fallback

  // Se for uma string de 8 dígitos numéricos (como datas 20021220, 19610728 etc.), nunca exibir como motivo
  if (/^\d{8}$/.test(trimmed)) {
    return fallback
  }

  return trimmed
}
