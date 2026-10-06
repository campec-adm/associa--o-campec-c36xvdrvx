import jsPDF from 'jspdf'

/**
 * Definição dos 3 formulários oficiais Icatu Seguros
 */
export interface IcatuFormDefinition {
  id: 'sinistro' | 'herdeiros' | 'pagamento'
  codigo: string
  titulo: string
  subtitulo: string
  versaoData: string
  nomeArquivo: string
  descricao: string
}

export const ICATU_FORMULARIOS_ORIGINAIS: IcatuFormDefinition[] = [
  {
    id: 'sinistro',
    codigo: 'Aviso de Sinistro (JUN/25)',
    titulo: 'Aviso de Sinistro',
    subtitulo: 'Icatu Seguros • Junho/25 • Versão 4',
    versaoData: 'JUN/25',
    nomeArquivo: 'ICATU_Aviso_de_Sinistro_v4.pdf',
    descricao:
      'Formulário oficial em branco com as instruções da seguradora para aviso de sinistro e coberturas acionadas.',
  },
  {
    id: 'herdeiros',
    codigo: 'Declaração de Herdeiros Legais (JAN/26)',
    titulo: 'Declaração de Herdeiros Legais',
    subtitulo: 'Icatu Seguros • Janeiro/26 • Versão 3',
    versaoData: 'JAN/26',
    nomeArquivo: 'ICATU_Declaracao_Herdeiros_Legais_V3.pdf',
    descricao:
      'Formulário oficial em branco para qualificação de todos os herdeiros legais. Requer firma reconhecida em cartório de 1 dos herdeiros.',
  },
  {
    id: 'pagamento',
    codigo: 'Autorização de Pagamento PF (MAR/26)',
    titulo: 'Autorização de Pagamento PF',
    subtitulo: 'Icatu Seguros • Março/26 • Versão 7',
    versaoData: 'MAR/26',
    nomeArquivo: 'ICATU_Autorizacao_Pagamento_PF_V7.pdf',
    descricao:
      'Formulário oficial em branco para indicação dos dados bancários do beneficiário para crédito da indenização.',
  },
]

/**
 * Desenha o cabeçalho padrão Icatu
 */
function drawHeader(
  doc: jsPDF,
  titulo: string,
  versao: string,
  orientacaoSub: string,
  selectedSeguro = true,
) {
  // Faixa topo
  doc.setFillColor(15, 58, 77) // #0F3A4D
  doc.rect(14, 12, 182, 16, 'F')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(255, 255, 255)
  doc.text('ICATU SEGUROS', 18, 22)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.text(versao, 192, 22, { align: 'right' })

  // Título do Formulário
  doc.setTextColor(15, 58, 77)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.text(titulo, 14, 35)

  doc.setFontSize(8)
  doc.setFont('helvetica', 'italic')
  doc.setTextColor(100, 116, 139)
  doc.text(orientacaoSub, 14, 40)

  // Opções de Ramo (Previdência / Seguro) com Seguro selecionado pela Icatu
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(15, 23, 42)

  // Checkbox Previdência
  doc.rect(140, 32, 3.5, 3.5)
  doc.text('Previdência', 145, 35)

  // Checkbox Seguro (marcado pela Icatu)
  doc.rect(168, 32, 3.5, 3.5)
  if (selectedSeguro) {
    doc.setFont('helvetica', 'bold')
    doc.text('X', 168.8, 35)
  }
  doc.setFont('helvetica', 'bold')
  doc.text('Seguro (Vida)', 173, 35)
}

/**
 * Desenha uma caixa de seção com título em destaque
 */
function drawSectionBox(doc: jsPDF, x: number, y: number, w: number, h: number, title: string) {
  doc.setFillColor(248, 250, 252)
  doc.setDrawColor(203, 213, 225)
  doc.roundedRect(x, y, w, h, 2, 2, 'FD')

  // Faixa de título
  doc.setFillColor(224, 242, 254) // #e0f2fe
  doc.roundedRect(x, y, w, 6, 2, 2, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(3, 105, 161)
  doc.text(title.toUpperCase(), x + 3, y + 4.3)
}

/**
 * Desenha campos em linha dentro de uma seção
 */
function drawField(
  doc: jsPDF,
  label: string,
  x: number,
  y: number,
  w: number,
  h = 7,
  hasBottomLine = true,
) {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text(label.toUpperCase(), x, y)

  if (hasBottomLine) {
    doc.setDrawColor(203, 213, 225)
    doc.line(x, y + h, x + w, y + h)
  }
}

/**
 * 1. Gera o PDF do Formulário 1: Aviso de Sinistro (JUN/25)
 */
export function buildAvisoSinistroPdf(): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })

  // PÁGINA 1
  drawHeader(
    doc,
    'AVISO DE SINISTRO',
    'MODELO ICATU V4 (JUNHO/25)',
    'As instruções estão no verso deste formulário • Preencha com letra de forma legível',
    true,
  )

  // Seção 1: Dados do Participante / Segurado
  drawSectionBox(doc, 14, 44, 182, 24, '1. Dados do Participante / Segurado (Falecido)')
  drawField(doc, 'Nome Completo', 18, 54, 95)
  drawField(doc, 'CPF (somente números)', 118, 54, 42)
  drawField(doc, 'Data de Nascimento', 164, 54, 28)
  drawField(doc, 'Telefone de Contato', 18, 63, 45)
  drawField(doc, 'E-mail do Participante', 67, 63, 60)
  drawField(doc, 'Certificado / Apólice', 131, 63, 61)

  // Seção 2: Coberturas (selecionadas pela própria Icatu)
  drawSectionBox(doc, 14, 71, 182, 34, '2. Coberturas (Assinale apenas a cobertura acionada)')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)

  // Opção Morte Natural (seleção recomendada/marcada pela seguradora para auxílio funeral)
  doc.rect(18, 79, 3.2, 3.2)
  doc.setFont('helvetica', 'bold')
  doc.text('X', 18.7, 81.6)
  doc.text('Morte Natural (Auxílio Funeral Titular)', 23, 81.5)

  doc.rect(100, 79, 3.2, 3.2)
  doc.setFont('helvetica', 'normal')
  doc.text('Morte Acidental', 105, 81.5)

  doc.rect(18, 86, 3.2, 3.2)
  doc.text('Morte Natural do Cônjuge', 23, 88.5)

  doc.rect(100, 86, 3.2, 3.2)
  doc.text('Morte Acidental do Cônjuge', 105, 88.5)

  doc.rect(18, 93, 3.2, 3.2)
  doc.text('Morte Natural do Filho', 23, 95.5)

  doc.rect(100, 93, 3.2, 3.2)
  doc.text('Invalidez Permanente por Acidente', 105, 95.5)

  doc.rect(18, 100, 3.2, 3.2)
  doc.text('Invalidez Funcional Permanente por Doença', 23, 102.5)

  doc.rect(100, 100, 3.2, 3.2)
  doc.text('Outras Coberturas:', 105, 102.5)
  doc.line(135, 103, 190, 103)

  // Seção 3: Dados do Solicitante
  drawSectionBox(
    doc,
    14,
    108,
    182,
    36,
    '3. Dados do Solicitante (Preencha caso não seja o participante)',
  )
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.rect(18, 116, 3, 3)
  doc.text('Participante/Segurado', 23, 118.5)
  doc.rect(65, 116, 3, 3)
  doc.text('Procurador *', 70, 118.5)
  doc.rect(105, 116, 3, 3)
  doc.text('Curador *', 110, 118.5)
  doc.rect(140, 116, 3, 3)
  doc.text('Beneficiário - Parentesco: ________________', 145, 118.5)

  drawField(doc, 'Nome Completo do Solicitante', 18, 126, 95)
  drawField(doc, 'CPF (somente números)', 118, 126, 42)
  drawField(doc, 'Celular', 164, 126, 28)
  drawField(doc, 'E-mail do Solicitante', 18, 137, 100)
  drawField(doc, 'Telefone Fixo', 122, 137, 70)

  // Seção 4: Dados do Sinistro
  drawSectionBox(doc, 14, 147, 182, 45, '4. Dados do Sinistro')
  drawField(doc, 'Data da Ocorrência (dd/mm/aaaa)', 18, 156, 45)
  drawField(doc, 'Hora da Ocorrência', 67, 156, 30)
  drawField(doc, 'Local da Ocorrência (Cidade / UF)', 101, 156, 91)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('DESCREVA DE FORMA LEGÍVEL COMO OCORREU O SINISTRO E AS PROVIDÊNCIAS TOMADAS:', 18, 166)
  doc.setDrawColor(203, 213, 225)
  doc.line(18, 172, 192, 172)
  doc.line(18, 178, 192, 178)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(15, 23, 42)
  doc.text(
    'Houve intervenção policial? (  ) Não   (  ) Sim. Qual tipo: __________________________',
    18,
    186,
  )
  doc.text(
    'Houve inquérito policial?   (  ) Não   (  ) Sim. Qual DP: __________________________',
    105,
    186,
  )

  // Seção 5: Representante Legal
  drawSectionBox(
    doc,
    14,
    195,
    182,
    26,
    '5. Dados do Responsável / Representante Legal (Caso necessário)',
  )
  drawField(doc, 'Nome Completo', 18, 204, 75)
  drawField(doc, 'CPF', 97, 204, 38)
  drawField(doc, 'Telefone', 139, 204, 25)
  drawField(doc, 'Grau Parentesco / Afinidade', 168, 204, 24)
  drawField(doc, 'E-mail do Representante', 18, 214, 117)
  drawField(doc, 'Qualificação (Pai, Mãe, Tutor, Curador, Procurador)', 139, 214, 53)

  // Termo LGPD e Autorização Médica
  doc.setFillColor(241, 245, 249)
  doc.rect(14, 223, 182, 23, 'F')
  doc.setDrawColor(203, 213, 225)
  doc.rect(14, 223, 182, 23, 'D')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(51, 65, 85)
  const termoTexto =
    'Autorizo, na qualidade de Participante/Segurado/Beneficiário/Representante Legal, os médicos, hospitais e laboratórios a prestarem todas as informações solicitadas pela área médica da Icatu. Estou ciente de que o tratamento dos dados pessoais informados no presente documento será realizado em conformidade com toda a legislação aplicável sobre privacidade e proteção de dados, incluindo a LGPD. Conforme Medida Provisória nº 2.200-2/2001, este formulário poderá ser assinado digitalmente (Gov.br ou padrão ICP-Brasil).'
  doc.text(doc.splitTextToSize(termoTexto, 176), 17, 227)

  // Data e Assinaturas
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    'Local: _________________________________________   Data: _____ / _____ / 20_____',
    18,
    252,
  )

  doc.line(20, 272, 95, 272)
  doc.line(110, 272, 185, 272)
  doc.setFontSize(7)
  doc.text('Assinatura do Participante / Segurado / Beneficiário', 25, 276)
  doc.text('Assinatura do Responsável Legal (caso necessário)', 115, 276)

  // PÁGINA 2: Orientações de preenchimento (Verso)
  doc.addPage('a4', 'portrait')
  drawHeader(
    doc,
    'AVISO DE SINISTRO — ORIENTAÇÕES DE PREENCHIMENTO',
    'MODELO ICATU V4 (JUNHO/25)',
    'Orientações e checklist oficial da Icatu Seguros para instrução do processo',
    false,
  )

  const instrucoes = [
    {
      num: '1',
      titulo: 'CLIENTE MENOR DE IDADE',
      itens: [
        'Menor de 16 anos: assinado pelo representante legal (mãe/pai/tutor).',
        'Maior de 16 e menor de 18 anos: assinado pelo cliente junto com o representante legal (mãe/pai/tutor).',
        'Documentação necessária: cópias do documento de identificação, CPF do representante legal e a certidão de nascimento e/ou documento legal que comprove a responsabilidade sobre o menor. Em caso de tutela, apresentar o Instrumento de tutela.',
      ],
    },
    {
      num: '2',
      titulo: 'CLIENTE CURATELADO',
      itens: [
        'Assinado pelo Representante Legal (curador).',
        'Possui discernimento para assinar: assinado pelo cliente e/ou representante legal (curador).',
        'Não possui discernimento para assinar: assinado somente pelo representante legal (curador).',
        'Documentação necessária do curador: cópia do documento de identificação, CPF e decisão judicial de nomeação do curador ou termo de curatela (prazo de emissão não superior a 24 meses).',
      ],
    },
    {
      num: '3',
      titulo: 'CLIENTE IMPOSSIBILITADO DE ASSINAR',
      itens: [
        'Com coleta de impressão digital (a rogo): inserir a digital no formulário junto com a assinatura de um representante devidamente identificado, acompanhado da assinatura de uma testemunha.',
        'Sem coleta de impressão digital: assinado pelo representante legal (procurador).',
      ],
    },
    {
      num: '4',
      titulo: 'PROCURADORES',
      itens: [
        'Procuração particular: cópia simples do instrumento de procuração (emissão até 24 meses) com firma reconhecida.',
        'Procuração pública: cópia simples do instrumento emitido pelo cartório (emissão até 24 meses).',
        'Documentação necessária: cópia de RG, CPF e comprovante de residência atualizado do cliente e procurador.',
      ],
    },
    {
      num: '5',
      titulo: 'ASSINATURA ELETRÔNICA GOV.BR E ICP-BRASIL',
      itens: [
        'Conforme Medida Provisória nº 2.200-2/2001, o formulário poderá ser assinado digitalmente de forma gratuita via Gov.br ou certificado padrão ICP-Brasil.',
      ],
    },
    {
      num: '6',
      titulo: 'CANAIS DE ATENDIMENTO E ENVIO',
      itens: [
        'Central Icatu Seguros: 0800 286 0110 • Atendimento Internacional: +55 11 4002 0114 • Ouvidoria: 0800 286 0047.',
        'Entrega à Corretora Checkpoint Seguros: katya.checkpointseguros@gmail.com.',
      ],
    },
  ]

  let curY = 48
  instrucoes.forEach((inst) => {
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(203, 213, 225)
    doc.roundedRect(14, curY, 182, 4 + inst.itens.length * 6 + 4, 1.5, 1.5, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(15, 58, 77)
    doc.text(`${inst.num} - ${inst.titulo}`, 18, curY + 5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(51, 65, 85)
    let itemY = curY + 10
    inst.itens.forEach((it) => {
      const wrapped = doc.splitTextToSize(`• ${it}`, 174)
      doc.text(wrapped, 18, itemY)
      itemY += wrapped.length * 4
    })
    curY = itemY + 3
  })

  return doc
}

/**
 * 2. Gera o PDF do Formulário 2: Declaração de Herdeiros Legais (JAN/26)
 */
export function buildDeclaracaoHerdeirosPdf(): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })

  // PÁGINA 1
  drawHeader(
    doc,
    'DECLARAÇÃO DE HERDEIROS LEGAIS',
    'MODELO ICATU V3 (JAN/26)',
    'As instruções estão no verso • Somente 1 (um) herdeiro assina com firma reconhecida em cartório',
    true,
  )

  // Seção 1: Dados do Segurado e Situação Familiar
  drawSectionBox(doc, 14, 44, 182, 58, '1. Dados do Participante / Segurado e Situação Familiar')
  drawField(doc, 'Nome Completo do Segurado', 18, 54, 95)
  drawField(doc, 'CPF (somente números)', 118, 54, 42)
  drawField(doc, 'Data de Nascimento', 164, 54, 28)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('ESTADO CIVIL DO SEGURADO:', 18, 64)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    '(  ) Solteiro(a)   (  ) Casado(a)   (  ) Separado(a) / Divorciado(a)   (  ) Viúvo(a)',
    60,
    64,
  )

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('DEIXOU COMPANHEIRO(A)?', 18, 72)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    '(  ) Não   (  ) Sim. Data de início da união estável: _____ / _____ / _________',
    60,
    72,
  )

  drawField(doc, 'Nome do Cônjuge / Companheiro(a)', 18, 80, 174)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('O SEGURADO DEIXOU BENS PARTICULARES? (Adquiridos antes do casamento ou união):', 18, 89)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text('(  ) Não   (  ) Sim', 145, 89)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('DEIXOU FILHOS?', 18, 97)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text('(  ) Não   (  ) Sim. Quantidade total: ______', 45, 97)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('DEIXOU MÃE VIVA?', 105, 97)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text('(  ) Não   (  ) Sim', 135, 97)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('PAI VIVO?', 165, 97)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text('(  ) Não (  ) Sim', 180, 97)

  // Seção 2: Tabela de Herdeiros Legais
  drawSectionBox(
    doc,
    14,
    105,
    182,
    58,
    '2. Dados dos Herdeiros Legais (Caso tenha número maior, preencher outro formulário)',
  )

  // Cabeçalho da tabela
  doc.setFillColor(226, 232, 240)
  doc.rect(16, 113, 178, 6, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(30, 41, 59)
  doc.text('NOME COMPLETO', 20, 117)
  doc.text('GRAU DE PARENTESCO / AFINIDADE', 110, 117)
  doc.text('DATA DE NASCIMENTO', 160, 117)

  // 5 Linhas em branco para preenchimento
  let tableY = 119
  for (let i = 1; i <= 5; i++) {
    doc.setDrawColor(203, 213, 225)
    doc.rect(16, tableY, 178, 8)
    doc.line(106, tableY, 106, tableY + 8)
    doc.line(156, tableY, 156, tableY + 8)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(148, 163, 184)
    doc.text(`${i}.`, 17.5, tableY + 5)
    tableY += 8
  }

  // Seção 3: Dados do Responsável pelas Informações Declaradas
  drawSectionBox(
    doc,
    14,
    166,
    182,
    35,
    '3. Dados do Responsável Declarador (Deverá ser 1 dos herdeiros identificados acima)',
  )
  drawField(doc, 'Nome Completo', 18, 175, 90)
  drawField(doc, 'CPF (somente números)', 113, 175, 42)
  drawField(doc, 'Telefone', 160, 175, 32)
  drawField(doc, 'E-mail', 18, 186, 90)
  drawField(doc, 'Grau de Parentesco / Afinidade com o Segurado', 113, 186, 79)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7)
  doc.setTextColor(15, 23, 42)
  doc.text(
    'Qualificação: (  ) Cônjuge/Companheiro   (  ) Filho(a)   (  ) Pai/Mãe   (  ) Tutor/Curador   (  ) Outro',
    18,
    198,
  )

  // Termo Legal e Penalidades
  doc.setFillColor(241, 245, 249)
  doc.rect(14, 204, 182, 28, 'F')
  doc.setDrawColor(203, 213, 225)
  doc.rect(14, 204, 182, 28, 'D')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(51, 65, 85)
  const termoHerdeiros =
    'Declaro expressamente perante a Icatu Seguros, sob pena de responder civil e criminalmente pela inveracidade das informações prestadas, que a(s) pessoa(s) identificada(s) acima é(são) o(s) único(s) Herdeiro(s) Legal(is) do participante/segurado, devendo receber a indenização da Previdência/Seguro nos termos do certificado ou apólice. A Seguradora realizará o pagamento de acordo com as informações prestadas, ficando isenta de toda e qualquer responsabilidade em efetuar outro pagamento decorrente da morte do segurado a quem quer que seja.'
  doc.text(doc.splitTextToSize(termoHerdeiros, 176), 17, 208)

  // Data e Assinaturas (Destaque de Firma Reconhecida)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    'Local: _________________________________________   Data: _____ / _____ / 20_____',
    18,
    238,
  )

  doc.line(20, 260, 95, 260)
  doc.line(110, 260, 185, 260)
  doc.setFontSize(7)
  doc.text('Assinatura do Representante / Responsável Legal', 22, 264)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(180, 83, 9)
  doc.text('(COM FIRMA RECONHECIDA EM CARTÓRIO)', 23, 268)

  doc.setTextColor(15, 23, 42)
  doc.setFont('helvetica', 'normal')
  doc.text('Assinatura da Testemunha', 125, 264)
  doc.setFontSize(6.5)
  doc.text('(Somente necessária em assinatura a rogo)', 118, 268)

  // PÁGINA 2: Verso com Orientações
  doc.addPage('a4', 'portrait')
  drawHeader(
    doc,
    'DECLARAÇÃO DE HERDEIROS — ORIENTAÇÕES DE PREENCHIMENTO',
    'MODELO ICATU V3 (JAN/26)',
    'Orientações obrigatórias para validação cartorária e documentação complementar',
    false,
  )

  const orientacoesHerdeiros = [
    {
      tit: '1. CANAIS DE COMUNICAÇÃO OBRIGATÓRIOS',
      txt: 'O preenchimento dos campos de canais de comunicação (telefone e e-mail) é obrigatório, pois estes são os principais meios de comunicação no andamento do processo. Fique atento às chamadas e mensagens.',
    },
    {
      tit: '2. RECONHECIMENTO DE FIRMA EM CARTÓRIO (REGRA MANDATÓRIA)',
      txt: 'Conforme exigência expressa da Icatu Seguros: SOMENTE A DECLARAÇÃO DE HERDEIROS DEVERÁ TER FIRMA RECONHECIDA EM CARTÓRIO (por autenticidade ou por semelhança). Os demais formulários (Aviso de Sinistro e Autorização de Pagamento) não necessitam de firma reconhecida.',
    },
    {
      tit: '3. HERDEIROS MENORES DE IDADE',
      txt: '• Menores de 16 anos: assinado pelo representante legal (mãe/pai/tutor).\n• Entre 16 e 18 anos: assinado pelo menor junto ao representante legal.\n• Documentos: cópia de RG e CPF do representante legal e certidão de nascimento do menor.',
    },
    {
      tit: '4. HERDEIRO CURATELADO OU IMPOSSIBILITADO DE ASSINAR',
      txt: '• Curatelado: assinado pelo curador acompanhado do termo judicial de curatela (validade até 24 meses).\n• Impossibilitado: impressão digital (a rogo) com assinatura do representante identificado e 1 testemunha.',
    },
    {
      tit: '5. ASSINATURA ELETRÔNICA GOV.BR',
      txt: 'Conforme Medida Provisória nº 2.200-2/2001, a assinatura digital pelo portal Gov.br (prata ou ouro) possui plena validade jurídica equivalente ao reconhecimento cartorário, assim como certificação ICP-Brasil.',
    },
    {
      tit: '6. ENCAMINHAMENTO DA DOCUMENTAÇÃO',
      txt: 'A documentação completa deve ser encaminhada digitalizada diretamente para a corretora Checkpoint Seguros: katya.checkpointseguros@gmail.com.',
    },
  ]

  let yPos = 48
  orientacoesHerdeiros.forEach((oh) => {
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(203, 213, 225)
    const lines = doc.splitTextToSize(oh.txt, 172)
    const boxHeight = 10 + lines.length * 4.2
    doc.roundedRect(14, yPos, 182, boxHeight, 1.5, 1.5, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(15, 58, 77)
    doc.text(oh.tit, 18, yPos + 5.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(51, 65, 85)
    doc.text(lines, 18, yPos + 10)

    yPos += boxHeight + 4
  })

  return doc
}

/**
 * 3. Gera o PDF do Formulário 3: Autorização de Pagamento PF (MAR/26)
 */
export function buildAutorizacaoPagamentoPdf(): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })

  // PÁGINA 1
  drawHeader(
    doc,
    'AUTORIZAÇÃO DE PAGAMENTO PESSOA FÍSICA',
    'MODELO ICATU V7 (MAR/26)',
    'Preenchimento individual para cada beneficiário que receberá indenização • As instruções estão no verso',
    true,
  )

  // Seção 1: Dados do Segurado Sinistrado
  drawSectionBox(doc, 14, 44, 182, 24, '1. Dados do Participante / Segurado Sinistrado')
  drawField(doc, 'Nome Completo do Segurado', 18, 54, 100)
  drawField(doc, 'CPF (somente números)', 123, 54, 40)
  drawField(doc, 'Data do Óbito', 168, 54, 24)
  drawField(doc, 'Proposta / Apólice / Certificado', 18, 63, 100)
  drawField(doc, 'Estipulante: SACCAMPEC', 123, 63, 69)

  // Seção 2: Dados do Beneficiário e Residência
  drawSectionBox(
    doc,
    14,
    71,
    182,
    58,
    '2. Dados do Beneficiário / Titular da Conta e Declaração de Residência',
  )
  drawField(doc, 'Nome Completo do Beneficiário', 18, 81, 100)
  drawField(doc, 'CPF (somente números)', 123, 81, 40)
  drawField(doc, 'Data Nascimento', 168, 81, 24)

  drawField(doc, 'Grau de Afinidade / Parentesco', 18, 91, 55)
  drawField(doc, 'Nacionalidade (Ex: Brasileira)', 78, 91, 40)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('RESIDENTE NO BRASIL?', 123, 91)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text('(  ) Sim   (  ) Não', 158, 91)

  drawField(doc, 'E-mail do Beneficiário', 18, 101, 75)
  drawField(doc, 'Telefone Fixo', 98, 101, 42)
  drawField(doc, 'Celular (com DDD)', 145, 101, 47)

  drawField(doc, 'Endereço Residencial (Rua, Av., etc.)', 18, 111, 115)
  drawField(doc, 'Número', 138, 111, 20)
  drawField(doc, 'Complemento', 163, 111, 29)

  drawField(doc, 'Bairro', 18, 122, 60)
  drawField(doc, 'Cidade', 83, 122, 55)
  drawField(doc, 'UF', 143, 122, 15)
  drawField(doc, 'CEP (somente números)', 163, 122, 29)

  // Seção 3: Dados Bancários para Crédito
  drawSectionBox(
    doc,
    14,
    132,
    182,
    44,
    '3. Dados Bancários do Beneficiário (Crédito Exclusivo em Conta Própria)',
  )
  doc.setFillColor(254, 243, 199) // amarelo aviso
  doc.rect(18, 140, 174, 7, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(6.8)
  doc.setTextColor(146, 64, 14)
  doc.text(
    'REGRA ICATU: A conta bancária deve ser OBRIGATORIAMENTE do próprio beneficiário. NÃO são aceitas contas de terceiros ou PJ.',
    20,
    144.5,
  )

  drawField(doc, 'Número / Nome do Banco (Ex: 001 - Banco do Brasil)', 18, 155, 75)
  drawField(doc, 'Agência (com dígito)', 98, 155, 35)
  drawField(doc, 'Conta (com dígito verificador)', 138, 155, 54)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7)
  doc.setTextColor(71, 85, 105)
  doc.text('TIPO DE CONTA:', 18, 168)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    '(  ) Conta Corrente Individual   (  ) Conta Poupança Individual   (  ) Conta Conjunta',
    45,
    168,
  )

  // Seção 4: Representante Legal (quando menor ou incapaz)
  drawSectionBox(
    doc,
    14,
    179,
    182,
    26,
    '4. Dados do Representante Legal (Quando beneficiário menor ou representado)',
  )
  drawField(doc, 'Nome Completo do Representante', 18, 188, 90)
  drawField(doc, 'CPF', 113, 188, 38)
  drawField(doc, 'Grau de Parentesco / Afinidade', 156, 188, 36)
  drawField(doc, 'Telefone de Contato', 18, 198, 55)
  drawField(doc, 'E-mail do Representante', 78, 198, 114)

  // Termo de Quitação e LGPD
  doc.setFillColor(241, 245, 249)
  doc.rect(14, 208, 182, 26, 'F')
  doc.setDrawColor(203, 213, 225)
  doc.rect(14, 208, 182, 26, 'D')
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(51, 65, 85)
  const termoQuitacao =
    'Nesse sentido, após realização do pagamento no valor contratado e na forma acima por mim escolhida, outorgo à Icatu Seguros quitação plena, geral, irrestrita e irrevogável do valor recebido, para nada mais reclamar, a que título e em que tempo for, isentando-a de qualquer responsabilidade no cumprimento de minha solicitação. O presente documento poderá ser assinado de próprio punho ou digitalmente via Gov.br / ICP-Brasil.'
  doc.text(doc.splitTextToSize(termoQuitacao, 176), 17, 212)

  // Data e Assinaturas
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(15, 23, 42)
  doc.text(
    'Local: _________________________________________   Data: _____ / _____ / 20_____',
    18,
    242,
  )

  doc.line(20, 262, 95, 262)
  doc.line(110, 262, 185, 262)
  doc.setFontSize(7)
  doc.text('Assinatura do Beneficiário / Titular da Conta', 25, 266)
  doc.text('Assinatura do Representante Legal (caso necessário)', 115, 266)

  // PÁGINA 2: Verso com Orientações
  doc.addPage('a4', 'portrait')
  drawHeader(
    doc,
    'AUTORIZAÇÃO DE PAGAMENTO — ORIENTAÇÕES DE PREENCHIMENTO',
    'MODELO ICATU V7 (MAR/26)',
    'Orientações obrigatórias para crédito em conta e comprovação de residência',
    false,
  )

  const orientacoesPagto = [
    {
      tit: '1. TITULARIDADE DA CONTA BANCÁRIA',
      txt: 'O crédito SOMENTE será efetuado em conta bancária de titularidade do próprio beneficiário identificado no formulário. É vedado o pagamento em contas de terceiros, contas de pessoas jurídicas ou contas-salário bloqueadas para recebimento externo.',
    },
    {
      tit: '2. COMPROVANTE DE DADOS BANCÁRIOS',
      txt: 'Junto com a entrega deste formulário, anexar cópia legível do cabeçalho do extrato bancário, foto do cartão ou print do aplicativo bancário onde constem claramente o logotipo do banco, agência, conta e nome completo do titular.',
    },
    {
      tit: '3. BENEFICIÁRIO MENOR DE IDADE',
      txt: 'Quando a indenização for devida a menor de idade, o crédito deverá ocorrer em conta poupança ou conta em nome do próprio menor (com CPF do menor), ou conforme determinação de alvará judicial.',
    },
    {
      tit: '4. PRAZO REGULAMENTAR DE LIQUIDAÇÃO',
      txt: 'Conforme normas da SUSEP e da Icatu Seguros, o prazo para análise e pagamento da indenização é de até 60 (sessenta) dias úteis após a entrega completa de toda a documentação exigida sem pendências.',
    },
    {
      tit: '5. ASSINATURA ELETRÔNICA GOV.BR',
      txt: 'Este formulário não necessita de firma reconhecida em cartório, bastando assinatura de próprio punho ou assinatura eletrônica gratuita pelo Gov.br (níveis prata ou ouro).',
    },
    {
      tit: '6. CENTRAL DE ATENDIMENTO E ENVIO',
      txt: 'Icatu Seguros: 0800 286 0110 • Envio digitalizado para Checkpoint Seguros: katya.checkpointseguros@gmail.com.',
    },
  ]

  let curY2 = 48
  orientacoesPagto.forEach((op) => {
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(203, 213, 225)
    const lines = doc.splitTextToSize(op.txt, 172)
    const boxHeight = 10 + lines.length * 4.2
    doc.roundedRect(14, curY2, 182, boxHeight, 1.5, 1.5, 'FD')

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.setTextColor(15, 58, 77)
    doc.text(op.tit, 18, curY2 + 5.5)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(51, 65, 85)
    doc.text(lines, 18, curY2 + 10)

    curY2 += boxHeight + 4
  })

  return doc
}

/**
 * Dispara o download de um arquivo Blob no navegador
 */
export function triggerBlobDownloadDirect(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener noreferrer'
  link.style.display = 'none'
  link.target = '_blank'
  document.body.appendChild(link)
  link.click()

  setTimeout(() => {
    if (document.body.contains(link)) {
      document.body.removeChild(link)
    }
    URL.revokeObjectURL(url)
  }, 2000)
}

/**
 * Baixa um dos 3 formulários Icatu em branco de forma individual
 */
export async function downloadIcatuFormIndividual(
  formId: 'sinistro' | 'herdeiros' | 'pagamento',
): Promise<string> {
  let doc: jsPDF
  let fileName = ''

  if (formId === 'sinistro') {
    doc = buildAvisoSinistroPdf()
    fileName = 'ICATU_Aviso_de_Sinistro_v4.pdf'
  } else if (formId === 'herdeiros') {
    doc = buildDeclaracaoHerdeirosPdf()
    fileName = 'ICATU_Declaracao_Herdeiros_Legais_V3.pdf'
  } else {
    doc = buildAutorizacaoPagamentoPdf()
    fileName = 'ICATU_Autorizacao_Pagamento_PF_V7.pdf'
  }

  const blob = doc.output('blob')
  triggerBlobDownloadDirect(blob, fileName)
  return fileName
}

/**
 * Baixa todos os 3 formulários Icatu originais em branco de uma só vez (3 downloads sequenciais)
 */
export async function downloadAllIcatuForms(): Promise<string[]> {
  const files: string[] = []
  const ids: Array<'sinistro' | 'herdeiros' | 'pagamento'> = ['sinistro', 'herdeiros', 'pagamento']

  for (const id of ids) {
    const fn = await downloadIcatuFormIndividual(id)
    files.push(fn)
    // Pequeno intervalo entre downloads para navegadores não bloquearem múltiplos downloads
    await new Promise((r) => setTimeout(r, 400))
  }

  return files
}
