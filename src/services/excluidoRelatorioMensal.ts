import pb from '@/lib/pocketbase/client'
import { Excluido } from '@/types/association'
import { formatCpf } from '@/lib/cpf'
import { formatMotivoExclusao } from '@/lib/constants/exclusions'
import { parsePbDate } from '@/services/excluidoPdfService'
import { printDedicatedHtml } from '@/lib/printHelper'

/**
 * Relatório Mensal de Exclusões (gestão/DIRETORIA, "MANIF"):
 * lista as exclusões efetivadas NO mês escolhido (por data_exclusao) e imprime
 * um PDF A4 retrato com cabeçalho institucional CAMPEC — mesmo padrão visual da
 * Ficha de Pedido de Exclusão (excluidoPdfService). Impressão via printHelper
 * (janela/iframe isolado, CSS A4 estrito) — NUNCA @media print em modal.
 */

export const MESES_RELATORIO = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const

/** Competência "MM/AAAA" — puro texto, sem objeto Date: imune a deslocamento de fuso. */
export function competenciaRelatorio(ano: number, mes: number): string {
  return `${String(mes).padStart(2, '0')}/${ano}`
}

/** "novembro de 2025" — para o subtítulo do relatório. */
export function competenciaExtensoRelatorio(ano: number, mes: number): string {
  return `${MESES_RELATORIO[mes - 1]} de ${ano}`
}

/**
 * Exclusões efetivadas no mês/ano (por data_exclusao). O filtro do PocketBase já
 * restringe à janela UTC do mês; a conferência final usa parsePbDate (tolerante ao
 * formato '2025-11-24 00:00:00.000Z', com espaço) contando o mês calendário em UTC —
 * datas gravadas à meia-noite Z, portanto sem deslocamento UTC vs Brasil.
 */
export async function listarExclusoesDoMes(ano: number, mes: number): Promise<Excluido[]> {
  const pad = String(mes).padStart(2, '0')
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const ini = `${ano}-${pad}-01 00:00:00.000Z`
  const fim = `${ano}-${pad}-${String(ultimoDia).padStart(2, '0')} 23:59:59.999Z`

  const records = await pb.collection('excluidos').getFullList<Excluido>({
    filter: `data_exclusao >= '${ini}' && data_exclusao <= '${fim}'`,
    sort: 'data_exclusao',
  })

  return records.filter((exc) => {
    const d = parsePbDate(exc.data_exclusao)
    return Boolean(d && d.getUTCFullYear() === ano && d.getUTCMonth() + 1 === mes)
  })
}

function escapeHtml(s?: string | null): string {
  if (s === undefined || s === null || s === '') return '—'
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtDataBr(valor?: string | null): string {
  const d = parsePbDate(valor)
  if (!d) return '—'
  return d.toLocaleDateString('pt-BR')
}

export interface RelatorioMensalExclusoesDados {
  ano: number
  mes: number
  exclusoes: Excluido[]
  responsavel: string
}

/** HTML institucional A4 retrato do Relatório Mensal de Exclusões. */
export function getRelatorioMensalExclusoesHtml(dados: RelatorioMensalExclusoesDados): string {
  const { ano, mes, exclusoes, responsavel } = dados
  const agora = new Date()
  const emitidoEm = agora.toLocaleDateString('pt-BR')
  const emitidoAs = agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const compet = competenciaRelatorio(ano, mes)
  const competExtenso = competenciaExtensoRelatorio(ano, mes)

  const linhas = exclusoes
    .map(
      (exc, i) => `
      <tr style="background: ${i % 2 === 0 ? '#ffffff' : '#f8fafc'};">
        <td style="padding: 5px 8px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-size: 8.5pt; white-space: nowrap;">${escapeHtml(
          exc.controle !== undefined && exc.controle !== null ? String(exc.controle) : '',
        )}</td>
        <td style="padding: 5px 8px; border: 1px solid #cbd5e1; font-size: 8.5pt; text-transform: uppercase;">${escapeHtml(
          exc.nome,
        )}</td>
        <td style="padding: 5px 8px; border: 1px solid #cbd5e1; text-align: center; font-family: monospace; font-size: 8.5pt; white-space: nowrap;">${escapeHtml(
          exc.cpf ? formatCpf(exc.cpf) : '',
        )}</td>
        <td style="padding: 5px 8px; border: 1px solid #cbd5e1; font-size: 8pt;">${escapeHtml(
          formatMotivoExclusao(exc.motivo, { fallback: 'NÃO INFORMADO' }),
        )}</td>
        <td style="padding: 5px 8px; border: 1px solid #cbd5e1; text-align: center; font-size: 8.5pt; white-space: nowrap;">${escapeHtml(
          fmtDataBr(exc.data_exclusao),
        )}</td>
      </tr>`,
    )
    .join('')

  return `
    <div class="print-container" style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.35;">
      <!-- Cabeçalho Institucional -->
      <div style="border-bottom: 2px solid #0f3a4d; padding-bottom: 8px; margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between; gap: 16px;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <img src="/logo-campec.png" alt="Logo CAMPEC" style="height: 48px; width: auto; max-width: 110px; object-fit: contain;" />
          <div>
            <h1 style="margin: 0; font-size: 13pt; font-weight: 800; text-transform: uppercase; color: #0f3a4d; line-height: 1.2;">CAMPEC &bull; Associação dos Policiais Militares</h1>
            <p style="margin: 2px 0 0 0; font-size: 7.5pt; color: #475569;">Sistema Integrado de Gestão &bull; Relatório Gerencial</p>
            <h2 style="margin: 3px 0 0 0; font-size: 10.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #9f1239;">RELATÓRIO MENSAL DE EXCLUSÕES</h2>
          </div>
        </div>
        <div style="text-align: right; font-size: 8pt; color: #475569; line-height: 1.35;">
          <div>Competência: <strong style="color: #0f172a;">${escapeHtml(compet)}</strong></div>
          <div>Emissão: <strong style="color: #0f172a;">${escapeHtml(emitidoEm)} ${escapeHtml(emitidoAs)}</strong></div>
          <div>Responsável: <strong style="color: #0f172a;">${escapeHtml(responsavel)}</strong></div>
        </div>
      </div>

      <!-- Subtítulo -->
      <p style="margin: 0 0 10px 0; font-size: 9pt; color: #334155;">
        Exclusões efetivadas em <strong>${escapeHtml(competExtenso)}</strong>, ordenadas pela data de efetivação.
      </p>

      <!-- Tabela de Exclusões -->
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px;">
        <thead>
          <tr style="background: #0f3a4d; color: #ffffff;">
            <th style="padding: 6px 8px; border: 1px solid #0f3a4d; text-align: center; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.03em; width: 70px;">Controle</th>
            <th style="padding: 6px 8px; border: 1px solid #0f3a4d; text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.03em;">Nome</th>
            <th style="padding: 6px 8px; border: 1px solid #0f3a4d; text-align: center; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.03em; width: 110px;">CPF</th>
            <th style="padding: 6px 8px; border: 1px solid #0f3a4d; text-align: left; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.03em;">Motivo</th>
            <th style="padding: 6px 8px; border: 1px solid #0f3a4d; text-align: center; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.03em; width: 80px;">Data</th>
          </tr>
        </thead>
        <tbody>
          ${linhas}
        </tbody>
        <tfoot>
          <tr style="background: #ecfdf5;">
            <td colspan="4" style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: right; font-size: 9pt; font-weight: 800; color: #065f46; text-transform: uppercase;">Total de exclusões no mês:</td>
            <td style="padding: 7px 8px; border: 1px solid #cbd5e1; text-align: center; font-size: 10pt; font-weight: 800; color: #065f46;">${exclusoes.length}</td>
          </tr>
        </tfoot>
      </table>

      <!-- Área de validação da Diretoria -->
      <div style="margin-top: 28px; display: flex; gap: 40px;">
        <div style="flex: 1; text-align: center;">
          <div style="border-top: 1px solid #0f172a; width: 220px; margin: 0 auto; padding-top: 4px; font-size: 7.5pt; color: #475569;">Diretoria &bull; CAMPEC</div>
        </div>
        <div style="flex: 1; text-align: center;">
          <div style="border-top: 1px solid #0f172a; width: 220px; margin: 0 auto; padding-top: 4px; font-size: 7.5pt; color: #475569;">Responsável pela emissão</div>
        </div>
      </div>

      <!-- Rodapé institucional -->
      <div style="margin-top: 24px; border-top: 1px solid #cbd5e1; padding-top: 6px; display: flex; justify-content: space-between; font-size: 7pt; color: #64748b;">
        <span>CAMPEC &bull; Sistema Integrado de Gestão &bull; Documento gerencial interno</span>
        <span>Gerado em ${escapeHtml(emitidoEm)} às ${escapeHtml(emitidoAs)} &bull; Competência ${escapeHtml(compet)}</span>
      </div>
    </div>
  `
}

/** Monta o HTML e dispara a impressão em janela/iframe dedicado (padrão printHelper). */
export async function imprimirRelatorioMensalExclusoes(
  dados: RelatorioMensalExclusoesDados,
): Promise<void> {
  const html = getRelatorioMensalExclusoesHtml(dados)
  await printDedicatedHtml(html, {
    title: `Relatorio Mensal de Exclusoes ${competenciaRelatorio(dados.ano, dados.mes)}`,
    orientation: 'portrait',
    pageMargins: '10mm 12mm',
  })
}
