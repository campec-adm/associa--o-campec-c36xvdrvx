import { formatCpf } from '@/services/dependents'
import { printDedicatedHtml } from '@/lib/printHelper'
import { formatCompetenciaExtenso } from '@/lib/competencia'

/** Associação emitente do recibo (SACCAMPEC). */
export const RECIBO_ASSOCIACAO = {
  nome: 'SACCAMPEC',
  descricao: 'Associação dos Servidores Camoneenses — Sistema de Gestão de Associação',
}

/** Forma de pagamento: código interno -> rótulo legível para o recibo. */
export function getFormaPagamentoReciboLabel(forma: string | undefined | null): string {
  const map: Record<string, string> = {
    dinheiro: 'Dinheiro (Espécie)',
    boleto: 'Boleto Bancário',
    debito: 'Débito em Conta',
    holerite: 'Holerite / Folha',
    pix: 'Pix',
    cartao: 'Cartão',
    cartao_credito: 'Cartão de Crédito',
    cartao_debito: 'Cartão de Débito',
  }
  if (!forma) return '—'
  return map[forma] ?? forma.charAt(0).toUpperCase() + forma.slice(1)
}

/**
 * Converte um valor monetário em reais para valor por extenso (padrão de recibos).
 * Ex.: 105 -> "cento e cinco reais"; 105,75 -> "cento e cinco reais e setenta e cinco centavos".
 */
export function valorPorExtenso(valor: number): string {
  const v = Math.max(0, Math.round(Math.abs(valor) * 100) / 100)
  const reais = Math.floor(v)
  const centavos = Math.round((v - reais) * 100)

  const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove']
  const onzeADezesseis = ['onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis']
  const dezenas = [
    '',
    'dez',
    'vinte',
    'trinta',
    'quarenta',
    'cinquenta',
    'sessenta',
    'setenta',
    'oitenta',
    'noventa',
  ]
  const centenas = [
    '',
    'cento',
    'duzentos',
    'trezentos',
    'quatrocentos',
    'quinhentos',
    'seiscentos',
    'setecentos',
    'oitocentos',
    'novecentos',
  ]

  const juntar = (parts: string[]): string => {
    const filtered = parts.filter(Boolean)
    if (filtered.length === 0) return ''
    if (filtered.length === 1) return filtered[0]
    return filtered.slice(0, -1).join(', ') + ' e ' + filtered[filtered.length - 1]
  }

  function doisDigitos(n: number): string {
    if (n === 0) return ''
    if (n < 10) return unidades[n]
    if (n >= 11 && n <= 16) return onzeADezesseis[n - 11]
    if (n === 10) return 'dez'
    const d = Math.floor(n / 10)
    const u = n % 10
    return u === 0 ? dezenas[d] : `${dezenas[d]} e ${unidades[u]}`
  }

  function tresDigitos(n: number): string {
    if (n === 0) return ''
    if (n === 100) return 'cem'
    const c = Math.floor(n / 100)
    const resto = n % 100
    return juntar([centenas[c], doisDigitos(resto)])
  }

  function intenso(n: number): string {
    if (n === 0) return 'zero'
    if (n < 1000) return tresDigitos(n)

    const milhoes = Math.floor(n / 1_000_000)
    const milhares = Math.floor((n % 1_000_000) / 1000)
    const resto = n % 1000

    const parts: string[] = []
    if (milhoes > 0) {
      parts.push(milhoes === 1 ? 'um milhão' : `${tresDigitos(milhoes)} milhões`)
    }
    if (milhares > 0) {
      parts.push(milhares === 1 ? 'mil' : `${tresDigitos(milhares)} mil`)
    }
    if (resto > 0) {
      parts.push(tresDigitos(resto))
    }
    // "um mil e cem" / "dois mil, trezentos e um" — junção com "e" quando o resto < 100 ou múltiplo exato de 100
    if (parts.length >= 2 && resto > 0) {
      const last = parts[parts.length - 1]
      const prefix = parts.slice(0, -1).join(', ')
      const startsWithE = /^(menos )?(um|cem)/.test(last)
      return startsWithE ? `${prefix} e ${last}` : `${prefix}, ${last}`
    }
    return juntar(parts)
  }

  const reaisExtenso = reais === 1 ? 'um real' : `${intenso(reais)} reais`
  const centavosExtenso = centavos === 1 ? 'um centavo' : `${doisDigitos(centavos)} centavos`

  if (reais === 0 && centavos > 0) {
    const txt = centavosExtenso.charAt(0).toUpperCase() + centavosExtenso.slice(1)
    return txt
  }
  if (centavos === 0) {
    return reaisExtenso.charAt(0).toUpperCase() + reaisExtenso.slice(1)
  }
  const full = `${reaisExtenso} e ${centavosExtenso}`
  return full.charAt(0).toUpperCase() + full.slice(1)
}

export interface ReciboPagamentoData {
  /** Nome do associado pagador */
  nome: string
  /** CPF do associado (formatado ou não — é normalizado na exibição) */
  cpf: string
  /** Código/controle (matrícula) do associado */
  controle?: string
  /** Competência(s) quitada(s) em "AAAA-MM" */
  competencias: string[]
  /** Valor total pago */
  valor: number
  /** Juros/multa eventualmente pagos além do valor */
  jurosMulta?: number
  /** Código da forma de pagamento (dinheiro/boleto/…) ou rótulo livre */
  formaPagamento: string
  /** Data do pagamento (AAAA-MM-DD ou ISO) */
  dataPagamento: string
  /** Número do recibo (padrão: R-<id pagamento curto>-<comp> ) */
  numero: string
  /** Nome do operador responsável pela baixa (linha de assinatura) */
  responsavel?: string
  /** Via do recibo: 'associado' | 'balcao' */
  via?: 'associado' | 'balcao'
}

function formatDataRecibo(data: string | undefined): string {
  if (!data) return new Date().toLocaleDateString('pt-BR')
  const d = new Date(data)
  if (isNaN(d.getTime())) return data
  return d.toLocaleDateString('pt-BR')
}

/** Número de recibo estável a partir do pagamento (id) e da(s) competência(s). */
export function buildReciboNumero(paymentId: string, competencias?: string[]): string {
  const idShort = (paymentId || '').replace(/-/g, '').slice(0, 8).toUpperCase()
  const comp = competencias && competencias.length > 0 ? competencias[0].replace('-', '') : ''
  return comp ? `R-${comp}-${idShort}` : `R-${idShort}`
}

/** Monta o bloco HTML de UMA via do recibo (usado 2x para preencher a folha A4). */
function viaReciboHtml(dados: ReciboPagamentoData, via: 'associado' | 'balcao'): string {
  const valorTotal = Math.round((dados.valor + (dados.jurosMulta || 0)) * 100) / 100
  const compLabel =
    dados.competencias.length > 0
      ? dados.competencias.map((c) => `${formatCompetenciaExtenso(c)} (${c})`).join(', ')
      : '—'
  const forma = getFormaPagamentoReciboLabel(dados.formaPagamento)
  const extenso = valorPorExtenso(valorTotal)
  const dataFmt = formatDataRecibo(dados.dataPagamento)
  const numero = dados.numero

  return `
    <div class="recibo-via">
      <div class="recibo-topo">
        <div class="recibo-titulo-empresa">
          <h2>${RECIBO_ASSOCIACAO.nome}</h2>
          <p>${RECIBO_ASSOCIACAO.descricao}</p>
        </div>
        <div class="recibo-numero">
          <span class="recibo-via-badge">VIA ${via === 'associado' ? '1 — ASSOCIADO' : '2 — BALCÃO/CONTROLE'}</span>
          <span class="recibo-nro">Recibo Nº ${numero}</span>
        </div>
      </div>

      <h3 class="recibo-titulo">RECIBO DE PAGAMENTO DE MENSALIDADE</h3>

      <p class="recibo-frase">
        Recebi(emos) de <strong>${dados.nome || '—'}</strong>, CPF n&ordm;
        <strong>${formatCpf(dados.cpf) || '—'}</strong>${
          dados.controle
            ? `, matr&iacute;cula/controle n&ordm; <strong>${dados.controle}</strong>`
            : ''
        }, a import&acirc;ncia de
        <strong>R$ ${valorTotal.toFixed(2).replace('.', ',')}</strong>
        (<strong>${extenso}</strong>), referente &agrave;s mensalidade(s) de compet&ecirc;ncia(s)
        <strong>${compLabel}</strong>.
      </p>

      <table class="recibo-dados">
        <tr>
          <td class="lbl">Valor pago</td>
          <td class="val">R$ ${valorTotal.toFixed(2).replace('.', ',')}</td>
          <td class="lbl">Juros/Multa</td>
          <td class="val">R$ ${(dados.jurosMulta || 0).toFixed(2).replace('.', ',')}</td>
        </tr>
        <tr>
          <td class="lbl">Compet&ecirc;ncia(s)</td>
          <td class="val">${compLabel}</td>
          <td class="lbl">Forma de pagamento</td>
          <td class="val">${forma}</td>
        </tr>
        <tr>
          <td class="lbl">Data do pagamento</td>
          <td class="val">${dataFmt}</td>
          <td class="lbl">N&ordm; do recibo</td>
          <td class="val">${numero}</td>
        </tr>
      </table>

      ${
        dados.jurosMulta && dados.jurosMulta > 0
          ? `<p class="recibo-juros">(Inclui R$ ${dados.jurosMulta.toFixed(2).replace('.', ',')} de juros/multa.)</p>`
          : ''
      }

      <div class="recibo-assinatura">
        <div class="linha"></div>
        <span>Assinatura do respons&aacute;vel do balc&atilde;o${
          dados.responsavel ? ` &mdash; ${dados.responsavel}` : ''
        }</span>
      </div>
    </div>
  `
}

/**
 * Gera e imprime o Recibo em 2 vias (2 metades de uma folha A4 retrato).
 * Via 1 — Associado (superior) e Via 2 — Balcão/Controle (inferior).
 */
export async function printReciboPagamento(dados: ReciboPagamentoData): Promise<void> {
  const extraStyles = `
    .recibo-page {
      display: flex;
      flex-direction: column;
      min-height: 133mm; /* metade de A4 (~297mm - margens 6mm) */
    }
    .recibo-via {
      flex: 1 1 50%;
      min-height: 133mm;
      border: 1.5px dashed #94a3b8;
      border-radius: 8px;
      padding: 8px 14px;
      display: flex;
      flex-direction: column;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .recibo-via + .recibo-via {
      margin-top: 6mm;
      border-top: 3px solid #0f172a; /* linha de corte entre as duas vias */
    }
    .recibo-topo {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .recibo-titulo-empresa h2 {
      margin: 0;
      font-size: 12pt;
      font-weight: 800;
      color: #0f3a4d;
      text-transform: uppercase;
      letter-spacing: -0.01em;
    }
    .recibo-titulo-empresa p {
      margin: 2px 0 0 0;
      font-size: 6.5pt;
      color: #64748b;
    }
    .recibo-numero {
      text-align: right;
      display: flex;
      flex-direction: column;
      gap: 2px;
      align-items: flex-end;
    }
    .recibo-via-badge {
      display: inline-block;
      font-size: 6.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 2px 7px;
      border-radius: 4px;
      background: #ecfdf5;
      border: 1px solid #2e9e6b;
      color: #065f46;
    }
    .recibo-nro {
      font-size: 8pt;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #0f172a;
    }
    .recibo-titulo {
      margin: 6px 0 8px 0;
      text-align: center;
      font-size: 10pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #0f172a;
    }
    .recibo-frase {
      margin: 0 0 10px 0;
      font-size: 9pt;
      line-height: 1.55;
      color: #0f172a;
      text-align: justify;
    }
    .recibo-dados {
      width: 100%;
      border-collapse: collapse;
      font-size: 8pt;
      margin-bottom: 8px;
    }
    .recibo-dados td {
      border: 1px solid #cbd5e1;
      padding: 4px 6px;
      vertical-align: middle;
    }
    .recibo-dados td.lbl {
      width: 22%;
      background: #f1f5f9;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
      font-size: 7pt;
      letter-spacing: 0.03em;
    }
    .recibo-dados td.val {
      font-weight: 600;
      color: #0f172a;
    }
    .recibo-juros {
      margin: 0 0 6px 0;
      font-size: 7.5pt;
      color: #b45309;
      font-weight: 600;
    }
    .recibo-assinatura {
      margin-top: auto;
      padding-top: 14px;
      text-align: center;
    }
    .recibo-assinatura .linha {
      border-top: 1px solid #334155;
      width: 70%;
      margin: 0 auto 4px auto;
    }
    .recibo-assinatura span {
      font-size: 8pt;
      color: #334155;
    }
  `

  const htmlContent = `
    <div class="print-container recibo-page">
      ${viaReciboHtml(dados, 'associado')}
      ${viaReciboHtml(dados, 'balcao')}
    </div>
  `

  await printDedicatedHtml(htmlContent, {
    title: `Recibo ${dados.numero} - ${dados.nome || 'Associado'}`,
    orientation: 'portrait',
    pageMargins: '6mm 8mm',
    extraStyles,
  })
}
