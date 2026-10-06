import fs from 'node:fs'

console.log('--- verify-and-copy-icatu-pdfs.mjs ---')

const files = [
  {
    src: 'src/assets/icatuavisodesinistrov4-1-296b9.pdf',
    destPublic: 'public/icatu/Icatu_Aviso_de_Sinistro_JUN-2025.pdf',
    destLegacy: 'public/icatu/ICATU_Aviso_de_Sinistro_v4.pdf',
    title: 'Aviso de Sinistro JUNHO/25',
    minSize: 100000,
  },
  {
    src: 'src/assets/icatudeclaracaoherdeiroslegaisv3-1-ab2ff.pdf',
    destPublic: 'public/icatu/Icatu_Declaracao_Herdeiros_Legais_JAN-2026.pdf',
    destLegacy: 'public/icatu/ICATU_Declaracao_Herdeiros_Legais_V3.pdf',
    title: 'Declaração de Herdeiros Legais JANEIRO/26',
    minSize: 100000,
  },
  {
    src: 'src/assets/icatuautorizacaopagamentopfv7-1-9fb9a.pdf',
    destPublic: 'public/icatu/Icatu_Autorizacao_Pagamento_PF_MAR-2026.pdf',
    destLegacy: 'public/icatu/ICATU_Autorizacao_Pagamento_PF_V7.pdf',
    title: 'Autorização de Pagamento PF MAR/26',
    minSize: 100000,
  },
]

fs.mkdirSync('public/icatu', { recursive: true })

for (const item of files) {
  if (!fs.existsSync(item.src)) {
    throw new Error(`Arquivo fonte não encontrado: ${item.src}`)
  }

  const stat = fs.statSync(item.src)
  console.log(`Checking ${item.title}: ${item.src} (${stat.size} bytes)`)

  if (stat.size < item.minSize) {
    throw new Error(
      `Arquivo muito pequeno / corrompido: ${item.src} (${stat.size} bytes < ${item.minSize})`,
    )
  }

  // Verifica cabeçalho e rodapé do PDF
  const buffer = fs.readFileSync(item.src)
  const header = buffer.subarray(0, 8).toString('ascii')
  if (!header.startsWith('%PDF-')) {
    throw new Error(`Arquivo não possui cabeçalho PDF válido: ${item.src}`)
  }

  const endSlice = buffer.subarray(Math.max(0, buffer.length - 1024)).toString('ascii')
  if (!endSlice.includes('%%EOF')) {
    throw new Error(`Arquivo não possui marcador %%EOF no final: ${item.src}`)
  }

  // Copia byte a byte para public/icatu com nome claro em português
  fs.copyFileSync(item.src, item.destPublic)
  console.log(`Copiado para ${item.destPublic} (${fs.statSync(item.destPublic).size} bytes)`)

  // Também copia para o nome original legado como compatibilidade caso haja bookmarks ou links antigos
  fs.copyFileSync(item.src, item.destLegacy)
  console.log(`Copiado também para ${item.destLegacy}`)
}

console.log(
  'Todos os 3 PDFs originais da Icatu foram verificados e posicionados em public/icatu/ com sucesso!',
)
