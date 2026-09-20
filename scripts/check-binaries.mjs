import { execSync } from 'node:child_process'
import fs from 'node:fs'

const res = {}
for (const tool of ['convert', 'magick', 'sips', 'cwebp', 'optipng', 'pngcrush', 'ffmpeg', 'gm']) {
  try {
    const out = execSync(`which ${tool} 2>&1`).toString().trim()
    res[tool] = out
  } catch (e) {
    res[tool] = null
  }
}
fs.writeFileSync('scripts/available-tools.json', JSON.stringify(res, null, 2))
