import { Download, FileText, History } from 'lucide-react'
import { HistoricoPdfDados, parseHistoricoDados } from '@/services/historicoAprovacoes'

interface HistoricoAprovacoesSectionProps {
  /** Conteúdo bruto do campo historico_pdf_dados (JSON string ou objeto) */
  dadosBrutos: unknown
  /** URL absoluta do PDF do histórico (campo historico_pdf); '' quando inexistente */
  historicoPdfUrl: string
  /** Nome do arquivo historico_pdf (para o atributo download) */
  historicoPdfNome?: string
}

function formatarDataHoraBr(iso: string): string {
  if (!iso) return '—'
  // Datas do PocketBase vêm com espaço; normalizar para o Date entender
  const d = new Date(iso.replace(' ', 'T'))
  if (isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * Seção "Histórico de Aprovações" (v0.0.344) — documento complementar arquivado
 * a cada aprovação (1ª e 2ª) dos pedidos recebidos online. Exibe a lista de
 * aprovações (estágio, aprovador, data/hora, observação) e o botão de download
 * do PDF complementar. Pedidos antigos sem histórico mostram "Sem registro de
 * aprovação no sistema" — sem quebrar.
 */
export function HistoricoAprovacoesSection({
  dadosBrutos,
  historicoPdfUrl,
  historicoPdfNome,
}: HistoricoAprovacoesSectionProps) {
  const dados: HistoricoPdfDados | null = parseHistoricoDados(dadosBrutos)

  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-emerald-700" />
          <h4 className="text-sm font-semibold text-emerald-900">Histórico de Aprovações</h4>
        </div>
        {historicoPdfUrl && (
          <a
            href={historicoPdfUrl}
            download={historicoPdfNome || true}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
            title="Baixar o PDF complementar do Histórico de Aprovações"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar PDF do histórico
          </a>
        )}
      </div>

      {dados && dados.aprovacoes.length > 0 ? (
        <ul className="space-y-2">
          {dados.aprovacoes.map((ap, idx) => (
            <li
              key={ap.chave || idx}
              className="rounded-md border border-emerald-200 bg-white px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  {ap.estagio}
                </span>
                <span className="text-xs font-medium text-gray-800">
                  Aprovado por: {ap.aprovado_por || '—'}
                </span>
                {ap.perfil && ap.perfil !== '—' && (
                  <span className="text-[11px] text-gray-500">({ap.perfil})</span>
                )}
                <span className="text-[11px] text-gray-500">{formatarDataHoraBr(ap.data)}</span>
              </div>
              {ap.observacao && (
                <p className="mt-1 text-xs text-gray-600">
                  <span className="font-medium">Observação:</span> {ap.observacao}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-gray-500">
          Sem registro de aprovação no sistema (pedido efetivado pela retaguarda ou ainda sem
          aprovação).
        </p>
      )}

      {historicoPdfUrl ? (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-gray-400">
          <FileText className="h-3 w-3" />
          Documento complementar arquivado a cada aprovação — o formulário do envio permanece
          inalterado.
        </p>
      ) : null}
    </div>
  )
}

export default HistoricoAprovacoesSection
