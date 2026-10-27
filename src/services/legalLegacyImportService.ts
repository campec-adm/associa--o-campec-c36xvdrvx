import pb from '@/lib/pocketbase/client'
import { LegalCase, LegalCaseEvent, LegalCaseStatus, Member } from '@/types/association'
import { normalizeCpf, isValidCpf } from '@/lib/cpf'
import { parseCsvWithHeaders, detectLegacyFileType, LegacyFileType } from './legalCsvParser'

export interface DiscardedLineDetail {
  origem: 'acoes' | 'andamentos' | 'consultas'
  linhaNumero: number // 1-based (ex.: linha no arquivo com cabeçalho = linha 2)
  cpf?: string
  nome?: string
  processo?: string
  assunto?: string
  motivo: string
}

export interface LegacyCounters {
  linhasLidas: number
  casosCriar: number
  eventosCriar: number
  linhasDuplicadasPuladas: number
  cpfsCasadosMembers: number
  linhasComProblema: number
  descartadasDetalhes: DiscardedLineDetail[]
}

export interface LegacyPreviewResult {
  acoes: LegacyCounters
  andamentos: LegacyCounters
  consultas: LegacyCounters
  total: LegacyCounters
  warnings: string[]
  parsedFiles: {
    acoesFile?: File
    andamentosFile?: File
    consultasFile?: File
  }
}

export interface PreparedLegacyCase {
  key: string // dedupe key
  member?: string
  member_cpf: string
  member_nome: string
  tipo: 'processo' | 'consulta'
  numero_processo: string
  assunto: string
  status: LegalCaseStatus
  status_origem: string
  registrado_por: string
  createdIso?: string
  data_inclusao_original?: string
  adverso?: string
  adv_adverso?: string
  comarca?: string
  forum?: string
  vara?: string
  tribunal?: string
  instancia?: string
  pasta_matriz?: string
  // Evento inicial se houver
  initialEvent?: {
    tipo: 'atendimento'
    categoria: string
    descricao: string
    dataIso: string
    autor: string
  }
}

export interface PreparedLegacyEvent {
  key: string // dedupe key
  processoNumero: string
  cpf: string
  nome: string
  categoria: string
  descricao: string
  dataIso: string
  autor: string
}

/**
 * Normaliza e valida data no formato AAAAMMDD.
 * Regras da especificação:
 * - Datas AAAAMMDD convertidas para ISO date YYYY-MM-DD
 * - Datas inválidas ou anteriores a 1990 são convertidas em data em branco ('')
 *   e retornam flag/texto original para ser preservado na descrição do evento com "Data de origem: AAAAMMDD".
 * - Nunca travar a importação.
 */
export function parseAaaaMmDd(rawVal?: string): {
  validDateIso: string // YYYY-MM-DD ou ''
  originalDateText: string
  isAncientOrInvalid: boolean
} {
  const clean = String(rawVal || '')
    .trim()
    .replace(/\D/g, '')
  if (!clean || clean.length < 8) {
    return {
      validDateIso: '',
      originalDateText: String(rawVal || '').trim(),
      isAncientOrInvalid: true,
    }
  }

  const yyyy = parseInt(clean.substring(0, 4), 10)
  const mm = parseInt(clean.substring(4, 6), 10)
  const dd = parseInt(clean.substring(6, 8), 10)

  if (isNaN(yyyy) || isNaN(mm) || isNaN(dd)) {
    return {
      validDateIso: '',
      originalDateText: String(rawVal || '').trim(),
      isAncientOrInvalid: true,
    }
  }

  // Aceita datas válidas no calendário a partir de 1900 até 2099
  // O usuário solicitou que datas de 1980/2013 reais do arquivo sejam preservadas como data original
  if (yyyy < 1900 || yyyy > 2099 || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return {
      validDateIso: '',
      originalDateText: String(rawVal || '').trim(),
      isAncientOrInvalid: true,
    }
  }

  // Validação real de calendário
  const dateObj = new Date(Date.UTC(yyyy, mm - 1, dd))
  if (
    dateObj.getUTCFullYear() !== yyyy ||
    dateObj.getUTCMonth() !== mm - 1 ||
    dateObj.getUTCDate() !== dd
  ) {
    return {
      validDateIso: '',
      originalDateText: String(rawVal || '').trim(),
      isAncientOrInvalid: true,
    }
  }

  const mmStr = String(mm).padStart(2, '0')
  const ddStr = String(dd).padStart(2, '0')
  return {
    validDateIso: `${yyyy}-${mmStr}-${ddStr}`,
    originalDateText: String(rawVal || '').trim(),
    isAncientOrInvalid: false,
  }
}

/**
 * Mapeia status original para LegalCaseStatus
 * "EM ANDAMENTO" / "EM EXECUÇÃO" -> acompanhamento
 * "CONCLUSO" / "SENTENCIADO" / "EXTINTO" / "ARQUIVADO" -> concluido
 * vazio / desconhecido -> acompanhamento
 */
export function mapLegacyStatus(rawStatus?: string): LegalCaseStatus {
  const s = String(rawStatus || '')
    .trim()
    .toUpperCase()
  if (s === 'EM ANDAMENTO' || s === 'EM EXECUÇÃO' || s === 'EM EXECUCAO') {
    return 'acompanhamento'
  }
  if (s === 'CONCLUSO' || s === 'SENTENCIADO' || s === 'EXTINTO' || s === 'ARQUIVADO') {
    return 'concluido'
  }
  return 'acompanhamento'
}

/**
 * Lê arquivo como texto UTF-8
 */
export async function readFileAsUtf8Text(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(file, 'UTF-8')
  })
}

/**
 * Carrega mapa de associados ativos (members) por CPF de 11 dígitos
 */
export async function fetchMembersCpfMap(): Promise<Map<string, Member>> {
  const map = new Map<string, Member>()
  try {
    const members = await pb.collection('members').getFullList<Member>({
      fields: 'id,cpf,nome,categoria,telefone,email,vinculo',
    })
    for (const m of members) {
      const clean = normalizeCpf(m.cpf || '')
      if (clean && clean.length === 11) {
        map.set(clean, m)
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar mapa de associados para vínculo de carga legada:', err)
  }
  return map
}

/**
 * Carrega casos existentes no banco para dedupe prévio
 */
export async function fetchExistingCasesIndex(): Promise<{
  byProcessAndCpf: Map<string, LegalCase>
  byProcessOnly: Map<string, LegalCase>
  byCpfAssuntoData: Set<string>
  consultasDedupeKeys: Set<string>
  allCases: LegalCase[]
}> {
  const byProcessAndCpf = new Map<string, LegalCase>()
  const byProcessOnly = new Map<string, LegalCase>()
  const byCpfAssuntoData = new Set<string>()
  const consultasDedupeKeys = new Set<string>()

  try {
    const cases = await pb.collection('legal_cases').getFullList<LegalCase>({
      fields:
        'id,member,member_cpf,member_nome,tipo,numero_processo,assunto,status,created,data_inclusao_original',
    })

    for (const c of cases) {
      const proc = (c.numero_processo || '').trim().toLowerCase()
      const cpf = normalizeCpf(c.member_cpf || '')
      if (proc && cpf) {
        byProcessAndCpf.set(`${proc}::${cpf}`, c)
      }
      if (proc) {
        byProcessOnly.set(proc, c)
      }
      if (c.tipo === 'consulta' && cpf) {
        // Data original gravada tem prioridade; se não houver, usa created
        const origDateStr = (c.data_inclusao_original || '').slice(0, 10)
        const createdDateStr = (c.created || '').slice(0, 10)
        const dateStr = origDateStr || createdDateStr

        const assuntoNorm = (c.assunto || '').trim().toLowerCase()
        byCpfAssuntoData.add(`${cpf}::${assuntoNorm}::${dateStr}`)
        if (origDateStr) {
          byCpfAssuntoData.add(`${cpf}::${assuntoNorm}::${origDateStr}`)
        }
      }
    }

    return {
      byProcessAndCpf,
      byProcessOnly,
      byCpfAssuntoData,
      consultasDedupeKeys,
      allCases: cases,
    }
  } catch (err) {
    console.warn('Erro ao buscar casos existentes para dedupe:', err)
    return {
      byProcessAndCpf,
      byProcessOnly,
      byCpfAssuntoData,
      consultasDedupeKeys,
      allCases: [],
    }
  }
}

/**
 * Carrega eventos existentes no banco para dedupe prévio
 */
export async function fetchExistingEventsIndex(): Promise<{
  byProcessDescData: Set<string>
  consultasByCpfParecerData: Set<string>
  consultasByCpfParecerOnly: Set<string>
}> {
  const byProcessDescData = new Set<string>()
  const consultasByCpfParecerData = new Set<string>()
  const consultasByCpfParecerOnly = new Set<string>()

  try {
    const events = await pb.collection('legal_case_events').getFullList<LegalCaseEvent>({
      fields: 'id,case,data,descricao,categoria',
      expand: 'case',
    })
    for (const ev of events) {
      const caseItem = (ev.expand as { case?: LegalCase } | undefined)?.case
      const proc = (caseItem?.numero_processo || '').trim().toLowerCase()
      const caseCpf = normalizeCpf(caseItem?.member_cpf || '')
      const dataStr = (ev.data || '').slice(0, 10)
      const descNorm = (ev.descricao || '').trim().toLowerCase()

      if (proc && descNorm) {
        byProcessDescData.add(`${proc}::${descNorm}::${dataStr}`)
        // Também indexa sem data estrita para evitar duplicar observação idêntica no mesmo processo
        byProcessDescData.add(`${proc}::${descNorm}`)
      }

      // Se o evento pertencer a uma consulta (ou tiver categoria CONSULTA ou caso sem número de processo)
      if (caseCpf && descNorm) {
        consultasByCpfParecerData.add(`${caseCpf}::${descNorm}::${dataStr}`)
        consultasByCpfParecerOnly.add(`${caseCpf}::${descNorm}`)
      }
    }
  } catch (err) {
    console.warn('Erro ao carregar eventos existentes para dedupe:', err)
  }
  return {
    byProcessDescData,
    consultasByCpfParecerData,
    consultasByCpfParecerOnly,
  }
}

/**
 * Validação de CPF estrita para vínculo com associado
 * Ignora CPFs com 14 dígitos (CNPJ) e formata se tiver 11 dígitos
 */
export function sanitizeCpf(rawCpf?: string): {
  clean: string
  isCnpj: boolean
  isValidLength: boolean
} {
  const digits = String(rawCpf || '').replace(/\D/g, '')
  if (digits.length === 14) {
    return { clean: digits, isCnpj: true, isValidLength: false }
  }
  if (digits.length === 11) {
    return { clean: digits, isCnpj: false, isValidLength: true }
  }
  return { clean: digits, isCnpj: false, isValidLength: false }
}

export interface ParsedLegacyBatch {
  casesToCreate: PreparedLegacyCase[]
  eventsToCreate: PreparedLegacyEvent[]
  preview: LegacyPreviewResult
}

/**
 * Analisa os 3 arquivos CSV sem salvar nada no banco, retornando o resumo e os contadores
 */
export async function analyzeLegacyFiles(files: {
  acoesFile?: File | null
  andamentosFile?: File | null
  consultasFile?: File | null
}): Promise<ParsedLegacyBatch> {
  const acoesCounters: LegacyCounters = {
    linhasLidas: 0,
    casosCriar: 0,
    eventosCriar: 0,
    linhasDuplicadasPuladas: 0,
    cpfsCasadosMembers: 0,
    linhasComProblema: 0,
    descartadasDetalhes: [],
  }

  const andamentosCounters: LegacyCounters = {
    linhasLidas: 0,
    casosCriar: 0,
    eventosCriar: 0,
    linhasDuplicadasPuladas: 0,
    cpfsCasadosMembers: 0,
    linhasComProblema: 0,
    descartadasDetalhes: [],
  }

  const consultasCounters: LegacyCounters = {
    linhasLidas: 0,
    casosCriar: 0,
    eventosCriar: 0,
    linhasDuplicadasPuladas: 0,
    cpfsCasadosMembers: 0,
    linhasComProblema: 0,
    descartadasDetalhes: [],
  }

  const warnings: string[] = []

  // Carrega índices do backend e mapa de associados em paralelo
  const [membersMap, existingCases, existingEvents] = await Promise.all([
    fetchMembersCpfMap(),
    fetchExistingCasesIndex(),
    fetchExistingEventsIndex(),
  ])

  const casesToCreate: PreparedLegacyCase[] = []
  const eventsToCreate: PreparedLegacyEvent[] = []

  // Conjuntos locais para dedupe entre registros do próprio upload nesta mesma sessão
  const localCasesByProcAndCpf = new Map<string, PreparedLegacyCase>()
  const localCasesByProcOnly = new Map<string, PreparedLegacyCase>()
  const localCasesByCpfAssuntoData = new Set<string>()
  const localConsultasByCpfParecer = new Set<string>()
  const localEventsSet = new Set<string>()

  // ----------------------------------------------------
  // 1. Processar AÇÕES
  // ----------------------------------------------------
  if (files.acoesFile) {
    const text = await readFileAsUtf8Text(files.acoesFile)
    const table = parseCsvWithHeaders(text)
    const detectedType = detectLegacyFileType(table.headers)

    if (detectedType !== 'acoes' && detectedType !== 'desconhecido') {
      warnings.push(
        `O arquivo enviado no campo Ações foi detectado como "${detectedType}". Verifique se o arquivo correto foi selecionado.`,
      )
    }

    acoesCounters.linhasLidas = table.rows.length

    for (let i = 0; i < table.rows.length; i++) {
      const lineNum = i + 2 // linha física 1-based no CSV (1 é cabeçalho)
      const row = table.rows[i]
      const rawCpf = row['cpf'] || ''
      const rawNome = row['nonme'] || row['nome'] || ''
      const rawProcesso = row['processo'] || ''
      const rawNatureza = row['natureza'] || ''
      const rawStatus = row['status'] || ''
      const rawHistorico = row['historico'] || ''
      const rawDataInclusao = row['data_inclusao'] || ''
      const rawOperador = row['operador'] || ''
      const rawAdverso = row['adverso'] || ''
      const rawAdvAdverso = row['adv_adverso'] || ''
      const rawComarca = row['comarca'] || ''
      const rawForum = row['forum'] || ''
      const rawVara = row['vara'] || ''
      const rawTribunal = row['tribunal'] || ''
      const rawInstancia = row['instancia'] || ''
      const rawPastaMatriz = row['pasta_matriz'] || ''

      const { clean: cpfDigits, isCnpj, isValidLength } = sanitizeCpf(rawCpf)

      // Se CPF ou processo ou nome estiverem vazios
      if (!rawProcesso.trim() && !rawNome.trim()) {
        acoesCounters.linhasComProblema++
        acoesCounters.descartadasDetalhes.push({
          origem: 'acoes',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          processo: rawProcesso,
          assunto: rawNatureza,
          motivo: 'Linha sem número de processo e sem nome do associado',
        })
        continue
      }

      // Casar CPF com members (somente se não for CNPJ e tiver 11 dígitos)
      let memberRelationId: string | undefined = undefined
      if (isValidLength && !isCnpj) {
        const found = membersMap.get(cpfDigits)
        if (found) {
          memberRelationId = found.id
          acoesCounters.cpfsCasadosMembers++
        }
      }

      // Tratamento de data de inclusão
      const parsedDate = parseAaaaMmDd(rawDataInclusao)

      // Dedupe de caso por numero_processo + CPF
      const procKey = `${rawProcesso.trim().toLowerCase()}::${cpfDigits}`
      const isDuplicateInDb = rawProcesso.trim() && existingCases.byProcessAndCpf.has(procKey)
      const isDuplicateInSession = rawProcesso.trim() && localCasesByProcAndCpf.has(procKey)

      if (isDuplicateInDb || isDuplicateInSession) {
        acoesCounters.linhasDuplicadasPuladas++
        acoesCounters.descartadasDetalhes.push({
          origem: 'acoes',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          processo: rawProcesso,
          assunto: rawNatureza,
          motivo: isDuplicateInSession
            ? `Processo duplicado no próprio arquivo de ações (${rawProcesso.trim()})`
            : `Processo já existente no banco de dados (${rawProcesso.trim()})`,
        })
        continue
      }

      const caseStatus = mapLegacyStatus(rawStatus)

      // Histórico vai virar primeiro evento do caso
      let initialEvent: PreparedLegacyCase['initialEvent'] = undefined
      if (rawHistorico && rawHistorico.trim().length > 0) {
        let desc = rawHistorico.trim()
        if (parsedDate.isAncientOrInvalid && parsedDate.originalDateText) {
          desc = `Data de origem: ${parsedDate.originalDateText}\n\n${desc}`
        }
        initialEvent = {
          tipo: 'atendimento',
          categoria: 'HISTÓRICO',
          descricao: desc,
          dataIso: parsedDate.validDateIso || new Date().toISOString().slice(0, 10),
          autor: rawOperador.trim(),
        }
        acoesCounters.eventosCriar++
      }

      const preparedCase: PreparedLegacyCase = {
        key: procKey,
        member: memberRelationId,
        member_cpf: cpfDigits,
        member_nome: rawNome.trim() || 'Associado',
        tipo: 'processo',
        numero_processo: rawProcesso.trim(),
        assunto: rawNatureza.trim() || 'Processo Judicial',
        status: caseStatus,
        status_origem: rawStatus.trim(),
        registrado_por: rawOperador.trim(),
        createdIso: parsedDate.validDateIso
          ? `${parsedDate.validDateIso}T12:00:00.000Z`
          : undefined,
        data_inclusao_original: parsedDate.validDateIso
          ? `${parsedDate.validDateIso} 00:00:00.000Z`
          : initialEvent?.dataIso
            ? `${initialEvent.dataIso} 00:00:00.000Z`
            : undefined,
        adverso: rawAdverso.trim(),
        adv_adverso: rawAdvAdverso.trim(),
        comarca: rawComarca.trim(),
        forum: rawForum.trim(),
        vara: rawVara.trim(),
        tribunal: rawTribunal.trim(),
        instancia: rawInstancia.trim(),
        pasta_matriz: rawPastaMatriz.trim(),
        initialEvent,
      }

      casesToCreate.push(preparedCase)
      acoesCounters.casosCriar++
      if (rawProcesso.trim()) {
        localCasesByProcAndCpf.set(procKey, preparedCase)
        localCasesByProcOnly.set(rawProcesso.trim().toLowerCase(), preparedCase)
      }
    }
  }

  // ----------------------------------------------------
  // 2. Processar ANDAMENTOS
  // ----------------------------------------------------
  if (files.andamentosFile) {
    const text = await readFileAsUtf8Text(files.andamentosFile)
    const table = parseCsvWithHeaders(text)
    const detectedType = detectLegacyFileType(table.headers)

    if (detectedType !== 'andamentos' && detectedType !== 'desconhecido') {
      warnings.push(
        `O arquivo enviado no campo Andamentos foi detectado como "${detectedType}". Verifique se o arquivo correto foi selecionado.`,
      )
    }

    andamentosCounters.linhasLidas = table.rows.length

    for (let i = 0; i < table.rows.length; i++) {
      const lineNum = i + 2 // linha física 1-based no CSV
      const row = table.rows[i]
      const rawCpf = row['cpf'] || ''
      const rawNome = row['nome'] || ''
      const rawProcesso = row['processo'] || ''
      const rawOrigem = row['origem'] || 'ANDAMENTO'
      const rawObservacao = row['observacao'] || ''
      const rawDataInclusao = row['data_inclusao'] || ''
      const rawOperador = row['operador'] || ''

      const { clean: cpfDigits, isCnpj, isValidLength } = sanitizeCpf(rawCpf)

      if (!rawProcesso.trim() && !rawObservacao.trim()) {
        andamentosCounters.linhasComProblema++
        andamentosCounters.descartadasDetalhes.push({
          origem: 'andamentos',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          processo: rawProcesso,
          assunto: rawOrigem,
          motivo: 'Linha sem número de processo e sem texto de observação',
        })
        continue
      }

      // No arquivo de ANDAMENTOS: se a coluna data_inclusao vier preenchida, usar como data original
      // Se não vier ou vier inválida, tentar extrair "Data de origem: AAAAMMDD"
      let parsedDate = parseAaaaMmDd(rawDataInclusao)
      let desc = rawObservacao.trim()

      if (!parsedDate.validDateIso) {
        const matchOrigin = desc.match(/Data de origem:\s*(\d{4})(\d{2})(\d{2})/i)
        if (matchOrigin) {
          const rawEmbedded = `${matchOrigin[1]}${matchOrigin[2]}${matchOrigin[3]}`
          const parsedEmbedded = parseAaaaMmDd(rawEmbedded)
          if (parsedEmbedded.validDateIso) {
            parsedDate = parsedEmbedded
          }
        }
      }

      if (parsedDate.isAncientOrInvalid && parsedDate.originalDateText) {
        desc = `Data de origem: ${parsedDate.originalDateText}\n\n${desc}`
      }

      const eventDate = parsedDate.validDateIso || new Date().toISOString().slice(0, 10)
      const descNorm = desc.toLowerCase().trim()
      const procNorm = rawProcesso.trim().toLowerCase()

      const eventDedupeKeyStrict = `${procNorm}::${descNorm}::${eventDate}`
      const eventDedupeKeyWithoutDate = `${procNorm}::${descNorm}`

      // Dedupe de evento por processo + observação (e data original)
      const isDupInDb =
        existingEvents.byProcessDescData.has(eventDedupeKeyStrict) ||
        existingEvents.byProcessDescData.has(eventDedupeKeyWithoutDate)
      const isDupInSession =
        localEventsSet.has(eventDedupeKeyStrict) || localEventsSet.has(eventDedupeKeyWithoutDate)

      if (isDupInDb || isDupInSession) {
        andamentosCounters.linhasDuplicadasPuladas++
        andamentosCounters.descartadasDetalhes.push({
          origem: 'andamentos',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          processo: rawProcesso,
          assunto: rawOrigem,
          motivo: isDupInSession
            ? `Andamento duplicado no próprio arquivo para o processo ${rawProcesso.trim()}`
            : `Andamento com mesmo processo e observação já gravado no histórico`,
        })
        continue
      }

      // Verificar se o processo já existe na base ou se foi criado nesta mesma sessão
      const procAndCpfKey = `${procNorm}::${cpfDigits}`
      const existingCaseInDb =
        existingCases.byProcessAndCpf.get(procAndCpfKey) ||
        existingCases.byProcessOnly.get(procNorm)
      const existingCaseInSession =
        localCasesByProcAndCpf.get(procAndCpfKey) || localCasesByProcOnly.get(procNorm)

      if (!existingCaseInDb && !existingCaseInSession && rawProcesso.trim()) {
        // Se o processo ainda não existir na base nem criado nesta sessão,
        // criar caso básico tipo 'processo' com esse número, CPF e nome.
        let memberRelationId: string | undefined = undefined
        if (isValidLength && !isCnpj) {
          const found = membersMap.get(cpfDigits)
          if (found) {
            memberRelationId = found.id
            andamentosCounters.cpfsCasadosMembers++
          }
        }

        const fallbackCase: PreparedLegacyCase = {
          key: procAndCpfKey,
          member: memberRelationId,
          member_cpf: cpfDigits,
          member_nome: rawNome.trim() || 'Associado',
          tipo: 'processo',
          numero_processo: rawProcesso.trim(),
          assunto: `Processo nº ${rawProcesso.trim()}`,
          status: 'acompanhamento',
          status_origem: 'Carga de Andamentos',
          registrado_por: rawOperador.trim(),
          createdIso: parsedDate.validDateIso
            ? `${parsedDate.validDateIso}T12:00:00.000Z`
            : undefined,
          data_inclusao_original: parsedDate.validDateIso
            ? `${parsedDate.validDateIso} 00:00:00.000Z`
            : undefined,
        }

        casesToCreate.push(fallbackCase)
        andamentosCounters.casosCriar++
        localCasesByProcAndCpf.set(procAndCpfKey, fallbackCase)
        localCasesByProcOnly.set(procNorm, fallbackCase)
      } else {
        // Se o caso já existia ou já foi casado
        if (isValidLength && !isCnpj && membersMap.has(cpfDigits)) {
          andamentosCounters.cpfsCasadosMembers++
        }
      }

      const preparedEvent: PreparedLegacyEvent = {
        key: eventDedupeKeyStrict,
        processoNumero: rawProcesso.trim(),
        cpf: cpfDigits,
        nome: rawNome.trim(),
        categoria: rawOrigem.trim() || 'ANDAMENTO',
        descricao: desc,
        dataIso: eventDate,
        autor: rawOperador.trim(),
      }

      eventsToCreate.push(preparedEvent)
      localEventsSet.add(eventDedupeKeyStrict)
      localEventsSet.add(eventDedupeKeyWithoutDate)
      andamentosCounters.eventosCriar++
    }
  }

  // ----------------------------------------------------
  // 3. Processar CONSULTAS
  // ----------------------------------------------------
  if (files.consultasFile) {
    const text = await readFileAsUtf8Text(files.consultasFile)
    const table = parseCsvWithHeaders(text)
    const detectedType = detectLegacyFileType(table.headers)

    if (detectedType !== 'consultas' && detectedType !== 'desconhecido') {
      warnings.push(
        `O arquivo enviado no campo Consultas foi detectado como "${detectedType}". Verifique se o arquivo correto foi selecionado.`,
      )
    }

    consultasCounters.linhasLidas = table.rows.length

    for (let i = 0; i < table.rows.length; i++) {
      const lineNum = i + 2 // linha física 1-based no CSV
      const row = table.rows[i]
      const rawCpf = row['cpf'] || ''
      const rawNome = row['nome'] || ''
      const rawAssunto = row['assunto'] || ''
      const rawParecer = row['parecer'] || ''
      const rawUsuario = row['usuario'] || row['operador'] || ''
      const rawDataInclusao = row['data_inclusao'] || ''

      const { clean: cpfDigits, isCnpj, isValidLength } = sanitizeCpf(rawCpf)

      // Regra 1: Parecer e assunto ambos em branco
      if (!rawAssunto.trim() && !rawParecer.trim()) {
        consultasCounters.linhasComProblema++
        consultasCounters.descartadasDetalhes.push({
          origem: 'consultas',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          assunto: rawAssunto,
          motivo: 'Linha sem assunto e sem texto de parecer',
        })
        continue
      }

      // Se o parecer for vazio ou contiver apenas espaços, alertar o operador
      const parecerTrimmed = rawParecer.trim()
      if (parecerTrimmed.length === 0) {
        consultasCounters.linhasComProblema++
        consultasCounters.descartadasDetalhes.push({
          origem: 'consultas',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          assunto: rawAssunto,
          motivo: 'Parecer vazio na consulta',
        })
        continue
      }

      let memberRelationId: string | undefined = undefined
      if (isValidLength && !isCnpj) {
        const found = membersMap.get(cpfDigits)
        if (found) {
          memberRelationId = found.id
          consultasCounters.cpfsCasadosMembers++
        }
      }

      const parsedDate = parseAaaaMmDd(rawDataInclusao)
      const dataStr = parsedDate.validDateIso || ''

      let parecerDesc = parecerTrimmed
      if (parsedDate.isAncientOrInvalid && parsedDate.originalDateText) {
        parecerDesc = `Data de origem: ${parsedDate.originalDateText}\n\n${parecerDesc}`
      }

      // Dedupe de CONSULTAS corrigido:
      // A unicidade é pelo CPF + texto do parecer (e data de origem gravada)
      // Comparar com a DATA ORIGINAL gravada (data_inclusao_original ou event.data), JAMAIS com data de importação (created).
      // Usar o texto do parecer como critério de unicidade fundamental.
      const parecerNorm = parecerDesc.toLowerCase().trim()
      const parecerSnippet = parecerNorm.length > 200 ? parecerNorm.slice(0, 200) : parecerNorm
      const cpfAndParecerKey = `${cpfDigits}::${parecerSnippet}`
      const cpfParecerDateKey = `${cpfDigits}::${parecerSnippet}::${dataStr}`

      const isDupInDb =
        existingEvents.consultasByCpfParecerOnly.has(cpfAndParecerKey) ||
        (dataStr && existingEvents.consultasByCpfParecerData.has(cpfParecerDateKey))

      const isDupInSession =
        localConsultasByCpfParecer.has(cpfAndParecerKey) ||
        (dataStr && localConsultasByCpfParecer.has(cpfParecerDateKey))

      if (isDupInDb || isDupInSession) {
        consultasCounters.linhasDuplicadasPuladas++
        consultasCounters.descartadasDetalhes.push({
          origem: 'consultas',
          linhaNumero: lineNum,
          cpf: rawCpf,
          nome: rawNome,
          assunto: rawAssunto,
          motivo: isDupInSession
            ? `Consulta com parecer idêntico repetida no próprio arquivo CSV`
            : `Consulta já existente no banco de dados (mesmo CPF e parecer já gravados)`,
        })
        continue
      }

      const initialEvent: PreparedLegacyCase['initialEvent'] = {
        tipo: 'atendimento',
        categoria: 'CONSULTA',
        descricao: parecerDesc,
        dataIso: parsedDate.validDateIso || new Date().toISOString().slice(0, 10),
        autor: rawUsuario.trim(),
      }
      consultasCounters.eventosCriar++

      const preparedConsulta: PreparedLegacyCase = {
        key: cpfParecerDateKey,
        member: memberRelationId,
        member_cpf: cpfDigits,
        member_nome: rawNome.trim() || 'Associado',
        tipo: 'consulta',
        numero_processo: '',
        assunto: rawAssunto.trim() || 'Consulta Administrativa',
        status: 'concluido', // consultas antigas do sistema legado já foram concluídas
        status_origem: 'Carga Consultas',
        registrado_por: rawUsuario.trim(),
        createdIso: parsedDate.validDateIso
          ? `${parsedDate.validDateIso}T12:00:00.000Z`
          : undefined,
        data_inclusao_original: parsedDate.validDateIso
          ? `${parsedDate.validDateIso} 00:00:00.000Z`
          : initialEvent.dataIso
            ? `${initialEvent.dataIso} 00:00:00.000Z`
            : undefined,
        initialEvent,
      }

      casesToCreate.push(preparedConsulta)
      consultasCounters.casosCriar++
      localConsultasByCpfParecer.add(cpfAndParecerKey)
      if (dataStr) {
        localConsultasByCpfParecer.add(cpfParecerDateKey)
      }
    }
  }

  // Totais somados
  const totalCounters: LegacyCounters = {
    linhasLidas:
      acoesCounters.linhasLidas + andamentosCounters.linhasLidas + consultasCounters.linhasLidas,
    casosCriar:
      acoesCounters.casosCriar + andamentosCounters.casosCriar + consultasCounters.casosCriar,
    eventosCriar:
      acoesCounters.eventosCriar + andamentosCounters.eventosCriar + consultasCounters.eventosCriar,
    linhasDuplicadasPuladas:
      acoesCounters.linhasDuplicadasPuladas +
      andamentosCounters.linhasDuplicadasPuladas +
      consultasCounters.linhasDuplicadasPuladas,
    cpfsCasadosMembers:
      acoesCounters.cpfsCasadosMembers +
      andamentosCounters.cpfsCasadosMembers +
      consultasCounters.cpfsCasadosMembers,
    linhasComProblema:
      acoesCounters.linhasComProblema +
      andamentosCounters.linhasComProblema +
      consultasCounters.linhasComProblema,
    descartadasDetalhes: [
      ...acoesCounters.descartadasDetalhes,
      ...andamentosCounters.descartadasDetalhes,
      ...consultasCounters.descartadasDetalhes,
    ],
  }

  return {
    casesToCreate,
    eventsToCreate,
    preview: {
      acoes: acoesCounters,
      andamentos: andamentosCounters,
      consultas: consultasCounters,
      total: totalCounters,
      warnings,
      parsedFiles: {
        acoesFile: files.acoesFile || undefined,
        andamentosFile: files.andamentosFile || undefined,
        consultasFile: files.consultasFile || undefined,
      },
    },
  }
}

/**
 * Executa a gravação efetiva de todos os casos e eventos preparados
 * Retorna o progresso através de callback
 */
export async function executeLegacyImport(
  batch: ParsedLegacyBatch,
  onProgress?: (progress: {
    phase: 'casos' | 'eventos' | 'concluido'
    current: number
    total: number
    percent: number
  }) => void,
): Promise<{
  success: boolean
  casosCriadosCount: number
  eventosCriadosCount: number
  erros: string[]
}> {
  const erros: string[] = []
  let casosCriadosCount = 0
  let eventosCriadosCount = 0

  // 1. Gravar casos (em lotes)
  // Mapeamos número de processo e ID do caso criado para associar os eventos de andamentos
  const processToCaseIdMap = new Map<string, string>()

  // Popula casos já existentes para associar eventos
  try {
    const existingCases = await pb.collection('legal_cases').getFullList<LegalCase>({
      fields: 'id,numero_processo,member_cpf',
    })
    for (const ec of existingCases) {
      const proc = (ec.numero_processo || '').trim().toLowerCase()
      if (proc) {
        processToCaseIdMap.set(proc, ec.id)
      }
    }
  } catch (err) {
    console.warn('Erro ao mapear casos existentes no início da gravação:', err)
  }

  const totalCases = batch.casesToCreate.length
  for (let i = 0; i < totalCases; i++) {
    const c = batch.casesToCreate[i]
    try {
      const payload: Record<string, unknown> = {
        member: c.member || null,
        member_cpf: c.member_cpf,
        member_nome: c.member_nome,
        tipo: c.tipo,
        numero_processo: c.numero_processo,
        assunto: c.assunto,
        status: c.status,
        status_origem: c.status_origem,
        registrado_por: c.registrado_por,
        criado_a_partir_da_agenda: false,
        data_inclusao_original: c.data_inclusao_original || null,
        adverso: c.adverso || '',
        adv_adverso: c.adv_adverso || '',
        comarca: c.comarca || '',
        forum: c.forum || '',
        vara: c.vara || '',
        tribunal: c.tribunal || '',
        instancia: c.instancia || '',
        pasta_matriz: c.pasta_matriz || '',
      }

      const createdRecord = await pb.collection('legal_cases').create<LegalCase>(payload)
      casosCriadosCount++

      if (c.numero_processo) {
        processToCaseIdMap.set(c.numero_processo.trim().toLowerCase(), createdRecord.id)
      }

      // Se houver evento inicial (ex: histórico em Ações ou parecer em Consultas)
      if (c.initialEvent) {
        try {
          await pb.collection('legal_case_events').create<LegalCaseEvent>({
            case: createdRecord.id,
            tipo: c.initialEvent.tipo,
            categoria: c.initialEvent.categoria,
            descricao: c.initialEvent.descricao,
            data: c.initialEvent.dataIso,
            autor: c.initialEvent.autor,
          })
          eventosCriadosCount++
        } catch (evErr: unknown) {
          console.warn('Erro ao criar evento inicial para o caso legado:', evErr)
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      erros.push(`Erro ao criar caso "${c.assunto}" (${c.member_nome}): ${msg}`)
    }

    if (onProgress && (i % 5 === 0 || i === totalCases - 1)) {
      const percent = totalCases > 0 ? Math.round(((i + 1) / totalCases) * 50) : 50
      onProgress({
        phase: 'casos',
        current: i + 1,
        total: totalCases,
        percent,
      })
    }
  }

  // 2. Gravar eventos avulsos de ANDAMENTOS
  const totalEvents = batch.eventsToCreate.length
  for (let i = 0; i < totalEvents; i++) {
    const ev = batch.eventsToCreate[i]
    const procNorm = ev.processoNumero.trim().toLowerCase()
    let targetCaseId = processToCaseIdMap.get(procNorm)

    // Se ainda não encontrou, tenta buscar direto no banco
    if (!targetCaseId && ev.processoNumero) {
      try {
        const found = await pb
          .collection('legal_cases')
          .getFirstListItem<LegalCase>(
            `numero_processo = '${ev.processoNumero.replace(/'/g, "\\'")}'`,
          )
        if (found) {
          targetCaseId = found.id
          processToCaseIdMap.set(procNorm, found.id)
        }
      } catch {
        // ignore
      }
    }

    if (!targetCaseId) {
      erros.push(
        `Andamento sem caso correspondente para o processo ${ev.processoNumero} (${ev.nome})`,
      )
      continue
    }

    try {
      await pb.collection('legal_case_events').create<LegalCaseEvent>({
        case: targetCaseId,
        tipo: 'atendimento',
        categoria: ev.categoria,
        descricao: ev.descricao,
        data: ev.dataIso,
        autor: ev.autor,
      })
      eventosCriadosCount++
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      erros.push(`Erro ao criar evento para o processo ${ev.processoNumero}: ${msg}`)
    }

    if (onProgress && (i % 5 === 0 || i === totalEvents - 1)) {
      const percent = totalEvents > 0 ? 50 + Math.round(((i + 1) / totalEvents) * 50) : 100
      onProgress({
        phase: 'eventos',
        current: i + 1,
        total: totalEvents,
        percent,
      })
    }
  }

  if (onProgress) {
    onProgress({
      phase: 'concluido',
      current: totalEvents,
      total: totalEvents,
      percent: 100,
    })
  }

  return {
    success: erros.length === 0 || casosCriadosCount > 0,
    casosCriadosCount,
    eventosCriadosCount,
    erros,
  }
}
