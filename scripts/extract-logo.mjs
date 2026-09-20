import fs from 'node:fs'

const pdfBuffer = fs.readFileSync('src/assets/logo-campec-pdf-32846.pdf')
// We know obj 12 starts at 23335
const startStreamMarker = Buffer.from('stream\r\n')
const startStreamMarker2 = Buffer.from('stream\n')

let streamStart = pdfBuffer.indexOf(startStreamMarker, 23335)
if (streamStart !== -1) {
  streamStart += startStreamMarker.length
} else {
  streamStart = pdfBuffer.indexOf(startStreamMarker2, 23335) + startStreamMarker2.length
}

const endStreamMarker = Buffer.from('endstream')
const streamEnd = pdfBuffer.indexOf(endStreamMarker, streamStart)

console.log('Stream range:', streamStart, streamEnd, 'length:', streamEnd - streamStart)
const jpegData = pdfBuffer.subarray(streamStart, streamEnd)
console.log('JPEG magic:', jpegData.subarray(0, 4).toString('hex')) // should be ffd8ffe0 or similar
fs.writeFileSync('src/assets/logo-campec.jpg', jpegData)
fs.writeFileSync('public/logo-campec.jpg', jpegData)
fs.writeFileSync('public/logo-campec.png', jpegData)
console.log('Saved JPEG and PNG successfully!')
console.log(
  'public/logo-campec.png exists?',
  fs.existsSync('public/logo-campec.png'),
  'size:',
  fs.statSync('public/logo-campec.png').size,
)
if (fs.existsSync('dist/logo-campec.png')) {
  console.log('dist/logo-campec.png exists! size:', fs.statSync('dist/logo-campec.png').size)
}
if (fs.existsSync('dev-dist/logo-campec.png')) {
  console.log(
    'dev-dist/logo-campec.png exists! size:',
    fs.statSync('dev-dist/logo-campec.png').size,
  )
}
