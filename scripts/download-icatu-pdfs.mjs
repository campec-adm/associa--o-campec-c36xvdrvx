import fs from 'node:fs'
import https from 'node:https'

console.log('--- download-icatu-pdfs.mjs starting ---')
try {
  const urls = [
    {
      name: 'ICATU_Aviso_de_Sinistro_v4.pdf',
      url: 'https://stgpaineladm.blob.core.windows.net/icatuadm/Documentos/ICATU_Aviso_de_Sinistro_v4.pdf',
    },
  ]

  fs.mkdirSync('public/icatu', { recursive: true })

  for (const item of urls) {
    console.log(`Downloading ${item.name} from ${item.url}...`)
    await new Promise((resolve, reject) => {
      const req = https.get(item.url, { timeout: 5000 }, (res) => {
        console.log(`Status code ${res.statusCode} for ${item.url}`)
        if (res.statusCode !== 200) {
          reject(new Error(`Failed to download ${item.name}: ${res.statusCode}`))
          return
        }
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const buffer = Buffer.concat(chunks)
          fs.writeFileSync(`public/icatu/${item.name}`, buffer)
          console.log(`Saved ${item.name} (${buffer.length} bytes)`)
          resolve(null)
        })
        res.on('error', reject)
      })
      req.on('error', (err) => {
        console.error('Request error:', err.message)
        reject(err)
      })
      req.on('timeout', () => {
        req.destroy(new Error('Timeout'))
      })
    })
  }
} catch (e) {
  console.error('Download error:', e.message)
  throw e
}
