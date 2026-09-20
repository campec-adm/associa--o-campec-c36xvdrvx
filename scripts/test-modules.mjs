import fs from 'node:fs'

const checkModule = async (name) => {
  try {
    const mod = await import(name)
    console.log(`Module ${name} is available:`, Object.keys(mod))
  } catch (e) {
    console.log(`Module ${name} is NOT available:`, e.message)
  }
}

await checkModule('sharp')
await checkModule('jimp')
await checkModule('canvas')
await checkModule('@napi-rs/canvas')
await checkModule('pngjs')
await checkModule('jpeg-js')
await checkModule('zlib')
