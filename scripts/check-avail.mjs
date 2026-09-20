import fs from 'node:fs'

const check = async () => {
  const results = {}
  for (const name of [
    'sharp',
    'pngjs',
    'jpeg-js',
    'canvas',
    '@napi-rs/canvas',
    'jimp',
    'image-size',
    'omggif',
  ]) {
    try {
      await import(name)
      results[name] = true
    } catch {
      results[name] = false
    }
  }
  fs.writeFileSync('scripts/available-modules.json', JSON.stringify(results, null, 2))
}

await check()
