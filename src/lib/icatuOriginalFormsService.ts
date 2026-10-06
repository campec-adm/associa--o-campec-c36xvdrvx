/**
 * Serviço Oficial de Download dos Formulários Icatu Seguros
 *
 * Regra do Negócio:
 * O sistema NÃO produz formulário próprio — a Icatu recusou qualquer formulário gerado pela associação.
 * O protocolo consiste EXCLUSIVAMENTE em servir byte a byte os arquivos PDFs ORIGINAIS EM BRANCO
 * da própria seguradora Icatu, exatamente como publicados por ela, inclusive com as opções
 * já pré-assinaladas pela própria Icatu.
 *
 * Arquivos oficiais estáticos disponíveis em public/icatu/:
 * 1. Icatu_Aviso_de_Sinistro_JUN-2025.pdf (Versão 4 - Junho/2025)
 * 2. Icatu_Declaracao_Herdeiros_Legais_JAN-2026.pdf (Versão 3 - Janeiro/2026)
 * 3. Icatu_Autorizacao_Pagamento_PF_MAR-2026.pdf (Versão 7 - Março/2026)
 */

export interface IcatuFormDefinition {
  id: 'sinistro' | 'herdeiros' | 'pagamento'
  codigo: string
  titulo: string
  subtitulo: string
  versaoData: string
  nomeArquivo: string
  staticPath: string
  descricao: string
}

export const ICATU_FORMULARIOS_ORIGINAIS: IcatuFormDefinition[] = [
  {
    id: 'sinistro',
    codigo: 'Aviso de Sinistro (JUN/25)',
    titulo: 'Aviso de Sinistro',
    subtitulo: 'Icatu Seguros • Junho/25 • Versão 4 Oficial',
    versaoData: 'JUN/25',
    nomeArquivo: 'Icatu_Aviso_de_Sinistro_JUN-2025.pdf',
    staticPath: '/icatu/Icatu_Aviso_de_Sinistro_JUN-2025.pdf',
    descricao:
      'Formulário oficial original Icatu em branco com as instruções da seguradora para aviso de sinistro e coberturas.',
  },
  {
    id: 'herdeiros',
    codigo: 'Declaração de Herdeiros Legais (JAN/26)',
    titulo: 'Declaração de Herdeiros Legais',
    subtitulo: 'Icatu Seguros • Janeiro/26 • Versão 3 Oficial',
    versaoData: 'JAN/26',
    nomeArquivo: 'Icatu_Declaracao_Herdeiros_Legais_JAN-2026.pdf',
    staticPath: '/icatu/Icatu_Declaracao_Herdeiros_Legais_JAN-2026.pdf',
    descricao:
      'Formulário oficial original Icatu em branco para qualificação dos herdeiros legais. Requer firma reconhecida em cartório de 1 dos herdeiros.',
  },
  {
    id: 'pagamento',
    codigo: 'Autorização de Pagamento PF (MAR/26)',
    titulo: 'Autorização de Pagamento PF',
    subtitulo: 'Icatu Seguros • Março/26 • Versão 7 Oficial',
    versaoData: 'MAR/26',
    nomeArquivo: 'Icatu_Autorizacao_Pagamento_PF_MAR-2026.pdf',
    staticPath: '/icatu/Icatu_Autorizacao_Pagamento_PF_MAR-2026.pdf',
    descricao:
      'Formulário oficial original Icatu em branco para indicação dos dados bancários do beneficiário para crédito da indenização.',
  },
]

/**
 * Dispara o download de um Blob no navegador, salvando o arquivo no equipamento do usuário
 * Funciona tanto em desktop (Chrome/Firefox/Edge/Safari) quanto em dispositivos móveis (Android/iOS).
 */
export function triggerBlobDownloadDirect(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener noreferrer'
  link.style.display = 'none'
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
 * Baixa um dos 3 formulários originais da Icatu byte a byte diretamente do caminho estático
 */
export async function downloadIcatuFormIndividual(
  formId: 'sinistro' | 'herdeiros' | 'pagamento',
): Promise<string> {
  const formDef = ICATU_FORMULARIOS_ORIGINAIS.find((f) => f.id === formId)
  if (!formDef) {
    throw new Error(`Formulário Icatu não encontrado: ${formId}`)
  }

  // Busca o binário estático original byte a byte
  const response = await fetch(formDef.staticPath)
  if (!response.ok) {
    throw new Error(
      `Falha ao obter o arquivo original ${formDef.nomeArquivo} (HTTP ${response.status})`,
    )
  }

  const blob = await response.blob()
  triggerBlobDownloadDirect(blob, formDef.nomeArquivo)
  return formDef.nomeArquivo
}

/**
 * Baixa todos os 3 formulários Icatu originais em branco de forma sequencial
 */
export async function downloadAllIcatuForms(): Promise<string[]> {
  const files: string[] = []
  const ids: Array<'sinistro' | 'herdeiros' | 'pagamento'> = ['sinistro', 'herdeiros', 'pagamento']

  for (const id of ids) {
    const fn = await downloadIcatuFormIndividual(id)
    files.push(fn)
    // Intervalo para evitar bloqueio de downloads simultâneos pelos navegadores
    await new Promise((r) => setTimeout(r, 450))
  }

  return files
}
