import fs from 'node:fs'
import { execSync } from 'node:child_process'

const run = () => {
  try {
    const out = execSync('node scripts/download-icatu-pdfs.mjs').toString()
    console.log('Output:', out)
  } catch (err) {
    console.error('Error:', err.message, err.stdout?.toString(), err.stderr?.toString())
  }
}
run()
