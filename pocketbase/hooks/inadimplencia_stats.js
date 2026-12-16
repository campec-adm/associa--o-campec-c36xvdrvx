// Endpoint otimizado para o Painel de Inadimplência da tela /mensalidades
// GET /backend/v1/mensalidades/inadimplencia
//
// Regras do negócio:
// - Considera apenas mensalidades NÃO pagas (status != 'pago') de competências ANTERIORES ao mês corrente
//   (pendência do mês corrente NÃO conta como atraso)
// - Cruzado com associados ATIVOS (tabela members — members é 100% ativa, excluídos ficam em excluidos e não entram)
// - Exclui associados com vínculo 'funcionario' ou 'diretoria' (isentos de mensalidade estatutariamente)
// - Retorna:
//   1. Recorte por forma de pagamento (formadesconto do member: 1=Holerite, 2=Débito em conta, 3=Boleto, outros=Não definido)
//      com contagem de associados DISTINCTOS inadimplentes em cada forma;
//   2. Recorte por quantidade de mensalidades em aberto: grupos 1, 2 e 3+
//      (grupo "3+" elegível para exclusão do quadro associativo conforme regra estatutária);
//   3. Lista de associados de cada grupo com: id, nome, cpf, formadesconto, forma_label, total_em_aberto, competencias.

routerAdd(
  'GET',
  '/backend/v1/mensalidades/inadimplencia',
  (e) => {
    const authUser = e.auth
    if (!authUser) {
      return e.json(401, {
        success: false,
        error: 'Acesso não autorizado. Faça login.',
      })
    }

    try {
      // 1. Determinar o primeiro dia do mês corrente (UTC/ISO)
      const now = new Date()
      const currentYear = now.getFullYear()
      const currentMonth = now.getMonth() + 1 // 1..12
      const currentMonthPrefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}-01`
      const safeMonthThreshold = `'${currentMonthPrefix}'`

      // REGRA HOLERITE (mês vencido): o pagamento da competência M do holeritista
      // (formadesconto = 1) é feito no dia 5 de M+1 (ex.: dez/2026 é pago em
      // 05/01/2027). Antes do dia 5 do mês seguinte, a competência do mês anterior
      // do holeritista é NEUTRA (nem paga, nem em atraso) e NÃO entra no recorte.
      // Boletos/débitos preservam a regra atual (competência < mês corrente).
      // Caso de origem: JURANDIR CORREA LEITE.
      const hojeDia = now.getDate()
      let holeriteNeutroPrefix = null
      if (hojeDia < 5) {
        // Mês anterior ao corrente (em janeiro, dez do ano passado)
        const anoAnterior = currentMonth === 1 ? currentYear - 1 : currentYear
        const mesAnterior = currentMonth === 1 ? 12 : currentMonth - 1
        holeriteNeutroPrefix = `${anoAnterior}-${String(mesAnterior).padStart(2, '0')}-01`
      }

      // 2. Buscar todas as mensalidades não pagas de competência anterior ao mês corrente
      // associadas a membros da tabela members (excluindo vínculos isentos: funcionario/diretoria)
      // NOTA CRÍTICA: no PocketBase JSVM (goja), números inteiros em DynamicModel mapeiam para int64 por padrão.
      // Quando a coluna do banco contém centavos (ex: 156.13), escanear para int64 falha com:
      // "sql: Scan error on column index 5, name 'valor': converting driver.Value type float64 ('156.13') to a int64".
      // Usar -0 (signed zero) ou nullFloat() para tipar explicitamente o campo como float64 na inicialização do DynamicModel.
      // Além disso, na query SQL usamos CAST(COALESCE(p.valor, 0) AS REAL) para assegurar tipo float.
      const rows = arrayOf(
        new DynamicModel({
          member_id: '',
          member_nome: '',
          member_cpf: '',
          formadesconto: 0,
          mes_referencia: '',
          valor: '',
        }),
      )

      $app
        .db()
        .newQuery(`
          SELECT 
            m.id AS member_id,
            m.nome AS member_nome,
            m.cpf AS member_cpf,
            COALESCE(m.formadesconto, 0) AS formadesconto,
            p.mes_referencia,
            CAST(COALESCE(p.valor, 0) AS TEXT) AS valor
          FROM payments p
          INNER JOIN members m ON p.member = m.id
          WHERE p.status != 'pago'
            AND (p.duplicado IS NULL OR p.duplicado = 0 OR p.duplicado = '')
            AND p.mes_referencia IS NOT NULL
            AND p.mes_referencia != ''
            AND p.mes_referencia < ${safeMonthThreshold}
            AND (m.vinculo IS NULL OR (m.vinculo != 'funcionario' AND m.vinculo != 'diretoria' AND m.vinculo != 'isencao_adm'))
            ${
              holeriteNeutroPrefix
                ? `AND NOT (COALESCE(m.formadesconto, 0) = 1 AND p.mes_referencia = '${holeriteNeutroPrefix}')`
                : ''
            }
          ORDER BY m.nome ASC, p.mes_referencia ASC
        `)
        .all(rows)

      // 3. Agrupar em memória por associado
      const membersMap = {}

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        const mId = String(r.member_id || '').trim()
        if (!mId) continue

        if (!membersMap[mId]) {
          const formaCode = Number(r.formadesconto) || 0
          let formaKey = 'outro'
          let formaLabel = 'Não definido'
          if (formaCode === 1) {
            formaKey = 'holerite'
            formaLabel = 'Holerite'
          } else if (formaCode === 2) {
            formaKey = 'debito'
            formaLabel = 'Débito em Conta'
          } else if (formaCode === 3) {
            formaKey = 'boleto'
            formaLabel = 'Boleto'
          } else if (formaCode === 4) {
            formaKey = 'isencao_adm'
            formaLabel = 'Isenção Adm'
          }

          membersMap[mId] = {
            id: mId,
            nome: String(r.member_nome || '').trim(),
            cpf: String(r.member_cpf || '').trim(),
            formadesconto: formaCode,
            forma_key: formaKey,
            forma_label: formaLabel,
            competencias: [],
            total_valor: 0,
          }
        }

        const compIso = String(r.mes_referencia || '').trim()
        membersMap[mId].competencias.push(compIso)
        membersMap[mId].total_valor += Number(r.valor) || 0
      }

      // 4. Calcular os recortes
      const allMembers = Object.values(membersMap)
      const totalAssociadosInadimplentes = allMembers.length

      // Recorte 1: Por forma de pagamento (contando associados DISTINCTOS)
      let formaBoletoCount = 0
      let formaHoleriteCount = 0
      let formaDebitoCount = 0
      let formaIsencaoAdmCount = 0
      let formaOutroCount = 0

      // Recorte 2: Por quantidade de mensalidades (1, 2, 3+)
      const grupo1Members = []
      const grupo2Members = []
      const grupo3PlusMembers = []

      for (let i = 0; i < allMembers.length; i++) {
        const m = allMembers[i]
        const count = m.competencias.length
        m.total_em_aberto = count

        // Contadores por forma de pagamento
        if (m.forma_key === 'boleto') {
          formaBoletoCount++
        } else if (m.forma_key === 'holerite') {
          formaHoleriteCount++
        } else if (m.forma_key === 'debito') {
          formaDebitoCount++
        } else if (m.forma_key === 'isencao_adm') {
          formaIsencaoAdmCount++
        } else {
          formaOutroCount++
        }

        // Grupos por quantidade
        if (count === 1) {
          grupo1Members.push(m)
        } else if (count === 2) {
          grupo2Members.push(m)
        } else if (count >= 3) {
          grupo3PlusMembers.push(m)
        }
      }

      // Ordenar membros de cada grupo por nome
      const sortByName = (a, b) => a.nome.localeCompare(b.nome)
      grupo1Members.sort(sortByName)
      grupo2Members.sort(sortByName)
      grupo3PlusMembers.sort(sortByName)

      const payload = {
        success: true,
        mes_corrente_limite: currentMonthPrefix,
        total_inadimplentes: totalAssociadosInadimplentes,
        por_forma_pagamento: {
          boleto: {
            codigo: 3,
            label: 'Boleto',
            count: formaBoletoCount,
          },
          holerite: {
            codigo: 1,
            label: 'Holerite',
            count: formaHoleriteCount,
          },
          debito: {
            codigo: 2,
            label: 'Débito em Conta',
            count: formaDebitoCount,
          },
          isencao_adm: {
            codigo: 4,
            label: 'Isenção Adm',
            count: formaIsencaoAdmCount,
          },
          outro: {
            codigo: 0,
            label: 'Não definido',
            count: formaOutroCount,
          },
        },
        por_quantidade: {
          grupo_1: {
            qtd: 1,
            label: '1 mensalidade em aberto',
            count: grupo1Members.length,
            membros: grupo1Members,
          },
          grupo_2: {
            qtd: 2,
            label: '2 mensalidades em aberto',
            count: grupo2Members.length,
            membros: grupo2Members,
          },
          grupo_3_plus: {
            qtd: '3+',
            label: 'Elegível para exclusão (3+ mensalidades não pagas)',
            count: grupo3PlusMembers.length,
            destaque: true,
            membros: grupo3PlusMembers,
          },
        },
      }

      return e.json(200, payload)
    } catch (err) {
      console.error('[Inadimplência Stats] Erro ao calcular inadimplência:', err)
      return e.json(500, {
        success: false,
        error: 'Falha ao processar dados de inadimplência: ' + (err.message || String(err)),
      })
    }
  },
  $apis.requireAuth(),
)
