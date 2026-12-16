import pb from '@/lib/pocketbase/client'
import { normalizeCpf, formatCpf } from '@/lib/cpf'
import {
  isCompetenciaVencida,
  isCompetenciaMesCorrente,
  isCompetenciaHoleritePendente,
  isFormaHolerite,
} from '@/lib/competencia'
import { Payment, Member, LegalCase } from '@/types/association'

export interface MensalidadesVerificacao {
  total: number
  valorTotal: number
  atrasadasCount: number
  correnteCount: number
  itens: Array<{
    id: string
    mes_referencia: string
    valor: number
    status: string
  }>
}

export interface CasoJuridicoVerificacao {
  id: string
  numero_processo?: string
  assunto: string
  tipo: string
  status: string
}

export interface VerificacaoExclusaoResult {
  mensalidadesPendentes: MensalidadesVerificacao
  casosJuridicos: CasoJuridicoVerificacao[]
  temPendenciaMensalidade: boolean
  temPendenciaJuridico: boolean
  resumoTexto: string
  dataVerificacao: string
}

/**
 * Consulta mensalidades em aberto (status != 'pago') do associado e
 * casos jurídicos em andamento ('aberto' ou 'acompanhamento') pelo CPF.
 *
 * REGRA CENTRAL: NENHUMA pendência bloqueia a exclusão — a retaguarda/diretoria
 * tem total ciência das pendências e decide caso a caso na efetivação.
 */
export async function verificarPendenciasExclusao(params: {
  memberId?: string
  cpf: string
}): Promise<VerificacaoExclusaoResult> {
  const cleanCpf = normalizeCpf(params.cpf)
  const formattedCpf = cleanCpf ? formatCpf(cleanCpf) : ''
  const memberId = params.memberId

  // REGRA HOLERITE (mês vencido): para holeritista (formadesconto = 1), o pagamento
  // da competência M é feito no dia 5 de M+1. Antes disso a competência do mês
  // corrente é NEUTRA (nem paga, nem pendência) — caso JURANDIR CORREA LEITE.
  let ehHolerite = false
  try {
    if (memberId) {
      const member = await pb.collection('members').getOne<Member>(memberId)
      ehHolerite = isFormaHolerite(member?.formadesconto)
    }
  } catch (err) {
    console.warn('[verificarPendenciasExclusao] Erro ao buscar member p/ regra holerite:', err)
  }

  // 1. Mensalidades em aberto
  let paymentsPendentes: Payment[] = []
  try {
    const filters: string[] = ["status != 'pago'", 'duplicado != true']
    if (memberId && cleanCpf) {
      filters.push(`(member = '${memberId}' || cpf = '${cleanCpf}' || cpf = '${formattedCpf}')`)
    } else if (memberId) {
      filters.push(`member = '${memberId}'`)
    } else if (cleanCpf) {
      filters.push(`(cpf = '${cleanCpf}' || cpf = '${formattedCpf}')`)
    }

    paymentsPendentes = await pb.collection('payments').getFullList<Payment>({
      filter: filters.join(' && '),
      sort: 'mes_referencia',
    })
  } catch (err) {
    console.warn('[verificarPendenciasExclusao] Erro ao buscar mensalidades:', err)
  }

  let valorTotalMensalidades = 0
  let atrasadasCount = 0
  let correnteCount = 0

  const itensMensalidades = paymentsPendentes.map((p) => {
    const valorLiquido = (Number(p.valor) || 0) - (Number(p.desconto) || 0)
    valorTotalMensalidades += valorLiquido > 0 ? valorLiquido : 0

    if (ehHolerite && isCompetenciaHoleritePendente(p.mes_referencia)) {
      // Holeritista: competência já vencida pela regra do dia 5 de M+1
      atrasadasCount++
    } else if (ehHolerite) {
      // Holeritista: antes do dia 5 de M+1 a competência é NEUTRA (nem paga, nem atraso)
      correnteCount++
    } else if (isCompetenciaVencida(p.mes_referencia)) {
      atrasadasCount++
    } else if (isCompetenciaMesCorrente(p.mes_referencia)) {
      correnteCount++
    }

    return {
      id: p.id,
      mes_referencia: p.mes_referencia,
      valor: valorLiquido,
      status: p.status,
    }
  })

  // 2. Casos jurídicos pelo CPF (status = aberto || status = acompanhamento)
  let casosPendentes: LegalCase[] = []
  if (cleanCpf) {
    try {
      casosPendentes = await pb.collection('legal_cases').getFullList<LegalCase>({
        filter: `(member_cpf = '${cleanCpf}' || member_cpf = '${formattedCpf}') && (status = 'aberto' || status = 'acompanhamento')`,
        sort: '-data_inclusao_original,-created',
      })
    } catch (err) {
      console.warn('[verificarPendenciasExclusao] Erro ao buscar casos jurídicos:', err)
    }
  }

  const casosItens: CasoJuridicoVerificacao[] = casosPendentes.map((c) => ({
    id: c.id,
    numero_processo: c.numero_processo || '',
    assunto: c.assunto || 'Não informado',
    tipo: c.tipo || 'consulta',
    status: c.status || 'aberto',
  }))

  const temPendenciaMensalidade = itensMensalidades.length > 0
  const temPendenciaJuridico = casosItens.length > 0

  // Gera frase resumida para auditoria / registro no excluído
  const partes: string[] = []
  if (temPendenciaMensalidade) {
    const valorFmt = valorTotalMensalidades.toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    })
    partes.push(`${itensMensalidades.length} mensalidade(s) em aberto totalizando ${valorFmt}`)
  }
  if (temPendenciaJuridico) {
    partes.push(
      `${casosItens.length} caso(s) jurídico(s) em andamento (status: ${casosItens.map((c) => c.status).join(', ')})`,
    )
  }

  const resumoTexto =
    partes.length > 0
      ? `Possuía pendências no momento da verificação: ${partes.join('; ')}.`
      : 'Sem pendências financeiras ou jurídicas no momento da verificação.'

  return {
    mensalidadesPendentes: {
      total: itensMensalidades.length,
      valorTotal: valorTotalMensalidades,
      atrasadasCount,
      correnteCount,
      itens: itensMensalidades,
    },
    casosJuridicos: casosItens,
    temPendenciaMensalidade,
    temPendenciaJuridico,
    resumoTexto,
    dataVerificacao: new Date().toISOString(),
  }
}
