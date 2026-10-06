import fs from 'node:fs'

const pdfs = [
  {
    src: 'src/assets/icatuavisodesinistrov4-1-296b9.pdf',
    outName: 'Icatu_Aviso_de_Sinistro_JUN-2025.pdf',
    legacyName: 'ICATU_Aviso_de_Sinistro_v4.pdf',
  },
  {
    src: 'src/assets/icatudeclaracaoherdeiroslegaisv3-1-ab2ff.pdf',
    outName: 'Icatu_Declaracao_Herdeiros_Legais_JAN-2026.pdf',
    legacyName: 'ICATU_Declaracao_Herdeiros_Legais_V3.pdf',
  },
  {
    src: 'src/assets/icatuautorizacaopagamentopfv7-1-9fb9a.pdf',
    outName: 'Icatu_Autorizacao_Pagamento_PF_MAR-2026.pdf',
    legacyName: 'ICATU_Autorizacao_Pagamento_PF_V7.pdf',
  },
]

fs.mkdirSync('public/icatu', { recursive: true })

for (const pdf of pdfs) {
  const buf = fs.readFileSync(pdf.src)
  fs.writeFileSync(`public/icatu/${pdf.outName}`, buf)
  fs.writeFileSync(`public/icatu/${pdf.legacyName}`, buf)
}

const list = fs.readdirSync('public/icatu')
fs.writeFileSync('scripts/copied-icatu-files.json', JSON.stringify(list, null, 2))
