import { execSync } from 'node:child_process'
import fs from 'node:fs'

const res = {}
for (const tool of ['python3', 'python', 'perl', 'ruby', 'php', 'tesseract', 'ghostscript', 'gs']) {
  try {
    const out = execSync(`which ${tool} 2>&1`).toString().trim()
    res[tool] = out
  } catch (e) {
    res[tool] = null
  }
}
if (res.python3) {
  try {
    const pyPil = execSync('python3 -c "import PIL; print(PIL.__file__)" 2>&1').toString().trim()
    res['python3_PIL'] = pyPil
  } catch (e) {
    res['python3_PIL'] = false
  }
}
fs.writeFileSync('scripts/available-python.json', JSON.stringify(res, null, 2))
