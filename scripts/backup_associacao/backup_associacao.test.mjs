// Valida a sintaxe do backup_associacao.ps1 (parse, sem executar nada)
// e as garantias do kit (credenciais fora do script).
import { test } from 'node:test'
import assert from 'node:assert'
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const scriptPath = join(__dirname, 'backup_associacao.ps1')

test('backup_associacao.ps1: arquivo existe', () => {
  assert.ok(existsSync(scriptPath), 'o script .ps1 deve existir em scripts/backup_associacao/')
})

test('backup_associacao.ps1: sem credenciais embutidas', () => {
  const conteudo = readFileSync(scriptPath, 'utf8')
  assert.ok(!/password\s*=\s*["'][^"']+["']/i.test(conteudo), 'nao deve conter senha literal')
  assert.ok(conteudo.includes('credenciais.local.ps1'), 'deve ler credenciais do arquivo local')
  assert.ok(
    conteudo.includes('BACKUP_EMAIL') && conteudo.includes('BACKUP_SENHA'),
    'deve usar as variaveis do arquivo local',
  )
})

test('backup_associacao.ps1: parse do PowerShell sem erro (sem executar o script)', () => {
  const cmd =
    '$e=$null;$t=$null;' +
    "[System.Management.Automation.Language.Parser]::ParseFile('" +
    scriptPath.replace(/'/g, "''") +
    "',[ref]$t,[ref]$e)|Out-Null;" +
    'if($e.Count -gt 0){ $e | ForEach-Object { Write-Host $_.Message }; exit 1 } else { exit 0 }'
  // Tenta pwsh (PowerShell 7) e cai para powershell.exe (5.1, presente no Windows)
  for (const exe of ['pwsh', 'powershell.exe']) {
    try {
      execFileSync(exe, ['-NoProfile', '-NonInteractive', '-Command', cmd], { stdio: 'inherit' })
      return
    } catch (err) {
      if (err && err.code === 'ENOENT') continue // executavel ausente, tenta o proximo
      assert.fail('parse falhou via ' + exe + ': ' + err.message)
    }
  }
  console.log('nenhum PowerShell disponivel neste ambiente; parse validado apenas no Windows.')
})
