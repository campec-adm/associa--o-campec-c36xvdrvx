<#
.SYNOPSIS
    Backup diario do backend PocketBase (Gestao de Associacao) para o disco externo H:.

.DESCRIPTION
    RODA NO COMPUTADOR DO USUARIO (Windows), nao no backend. Sequencia:
      1. Verifica se o disco H: esta montado.
      2. Carrega as credenciais de superuser de credenciais.local.ps1 (nao versionado).
      3. Autentica no backend (POST /api/collections/_superusers/auth-with-password).
      4. Cria o backup nativo (POST /api/backups) e aguarda a conclusao.
      5. Gera um file token de superuser e baixa o ZIP para H:\Backups_Associacao\.
      6. Apaga ZIPs locais com mais de 30 dias.
      7. Escreve log em H:\Backups_Associacao\backup.log.

    Codigos de saida (exit codes):
      0  = sucesso
      10 = disco H: nao encontrado / nao montado
      11 = arquivo de credenciais ausente ou com placeholders
      12 = falha de autenticacao (email/senha)
      13 = falha ao criar o backup no servidor
      14 = timeout aguardando a conclusao do backup
      15 = falha ao obter o file token
      16 = falha no download do ZIP
      17 = erro inesperado

    O endpoint do backend pode ser alterado pelo parametro -BaseUrl.
#>
param(
    [string]$BaseUrl = "https://gestao-de-associacao-423e7.shrd03.internal.goskip.dev",
    [string]$DestDir = "H:\Backups_Associacao",
    [int]$TimeoutSegundos = 900,
    [int]$RetencaoDias = 30
)

# ------------------------------------------------------------------ helpers

$Script:ExitCode = 0
$Script:LogFile = $null

function Write-Log {
    param([string]$Mensagem, [string]$Nivel = "INFO")
    $linha = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Nivel, $Mensagem
    if ($Script:LogFile) {
        try { Add-Content -Path $Script:LogFile -Value $linha -Encoding UTF8 } catch { Write-Host $linha }
    }
    Write-Host $linha
}

function Stop-Backup {
    param([int]$Codigo, [string]$Mensagem)
    Write-Log $Mensagem -Nivel "ERRO"
    exit $Codigo
}

# ------------------------------------------------------- 1. disco de destino

if (-not (Test-Path -LiteralPath "H:\")) {
    # Log na raiz de C:\ quando o disco externo nao esta montado,
    # para que a falha fique registrada de qualquer forma.
    $Script:LogFile = "C:\backup_associacao_falha.log"
    Write-Log ("DISCO EXTERNO H: NAO ENCONTRADO. Conecte/ligue o disco externo e tente novamente. Verifique se ele esta montado no Explorer em 'Este Computador'.") -Nivel "ERRO"
    exit 10
}

if (-not (Test-Path -LiteralPath $DestDir)) {
    try { New-Item -ItemType Directory -Path $DestDir -Force | Out-Null } catch {
        $Script:LogFile = "C:\backup_associacao_falha.log"
        Write-Log ("NAO FOI POSSIVEL CRIAR A PASTA DE DESTINO '{0}': {1}" -f $DestDir, $_.Exception.Message) -Nivel "ERRO"
        exit 10
    }
}
$Script:LogFile = Join-Path $DestDir "backup.log"

Write-Log "==================== INICIO DO BACKUP ===================="
Write-Log ("Destino: {0} | Backend: {1}" -f $DestDir, $BaseUrl)

# --------------------------------------------------------- 2. credenciais

# Variaveis de ambiente opcionais (definidas pelo usuario/sistema)
$envEmail = $env:BACKUP_EMAIL
$envSenha = $env:BACKUP_SENHA
if ($envEmail -and $envSenha) {
    $Email = $envEmail
    $Senha = $envSenha
    Write-Log "Credenciais lidas das variaveis de ambiente BACKUP_EMAIL / BACKUP_SENHA."
}
else {
    $credPath = Join-Path $PSScriptRoot "credenciais.local.ps1"
    if (-not (Test-Path -LiteralPath $credPath)) {
        Stop-Backup 11 ("Arquivo de credenciais nao encontrado: '{0}'. Copie credenciais.local.ps1.example para credenciais.local.ps1 e preencha o e-mail e a senha do admin (superuser) do backend (painel: {1}/_/)." -f $credPath, $BaseUrl)
    }
    # O arquivo local define $BACKUP_EMAIL e $BACKUP_SENHA (veja o .example)
    . $credPath
    if (-not $BACKUP_EMAIL -or -not $BACKUP_SENHA) {
        Stop-Backup 11 ("credenciais.local.ps1 nao definiu BACKUP_EMAIL / BACKUP_SENHA. Edite o arquivo e preencha o e-mail e a senha do admin (superuser) do backend (painel: {0}/_/)." -f $BaseUrl)
    }
    $Email = $BACKUP_EMAIL
    $Senha = $BACKUP_SENHA
}

if ($Email -match "SEU_EMAIL" -or $Email -match "@exemplo" -or [string]::IsNullOrWhiteSpace($Senha)) {
    Stop-Backup 11 ("Credenciais com placeholders. Edite o arquivo de credenciais e informe o e-mail e a senha reais do admin (superuser) do backend (painel: {0}/_/)." -f $BaseUrl)
}

Write-Log ("Autenticando como: {0}" -f $Email)

# ------------------------------------------------------ 3. autenticacao

$headers = @{ "Content-Type" = "application/json" }
$body = @{ identity = $Email; password = $Senha } | ConvertTo-Json

try {
    $resp = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/collections/_superusers/auth-with-password" -Headers $headers -Body $body -TimeoutSec 60
} catch {
    $detalhe = ""
    if ($_.Exception.Response) {
        try {
            $sr = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            $detalhe = $sr.ReadToEnd()
        } catch { $detalhe = $_.Exception.Message }
    } else { $detalhe = $_.Exception.Message }
    Stop-Backup 12 ("Falha de AUTENTICACAO no backend: {0}" -f $detalhe)
}

$token = $resp.token
if (-not $token) { Stop-Backup 12 "Autenticacao nao retornou token. Verifique o e-mail/senha do superuser." }
Write-Log "Autenticacao OK."

$authHeaders = @{ "Authorization" = $token }

# --------------------------------------------------------- 4. criar backup

$data = Get-Date -Format "yyyy-MM-dd"
$zipName = "associacao_$data.zip"

Write-Log ("Solicitando criacao do backup '{0}' no servidor..." -f $zipName)
try {
    $criarBody = @{ name = $zipName } | ConvertTo-Json
    Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/backups" -Headers $authHeaders -Body $criarBody -ContentType "application/json" -TimeoutSec 120 | Out-Null
} catch {
    $detalhe = $_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $detalhe = $_.ErrorDetails.Message }
    Stop-Backup 13 ("Falha ao CRIAR o backup no servidor: {0}" -f $detalhe)
}

# --------------------------------------- 5. aguardar conclusao (polling)

Write-Log "Aguardando a conclusao do backup no servidor..."
$pronto = $false
$decorrido = 0
while ($decorrido -lt $TimeoutSegundos) {
    Start-Sleep -Seconds 10
    $decorrido += 10
    try {
        $lista = Invoke-RestMethod -Method Get -Uri "$BaseUrl/api/backups" -Headers $authHeaders -TimeoutSec 60
    } catch {
        Write-Log ("Aviso: falha temporaria ao listar backups ({0}); tentando novamente..." -f $_.Exception.Message) -Nivel "AVISO"
        continue
    }
    # PocketBase lista o backup com sufixo ".incomplete" enquanto o arquivo
    # esta sendo gerado; sem o sufixo, o backup esta pronto.
    $emAndamento = $lista | Where-Object { $_.key -eq "$zipName.incomplete" } | Select-Object -First 1
    $bk = $lista | Where-Object { $_.key -eq $zipName } | Select-Object -First 1
    if ($bk -and -not $emAndamento) {
        $pronto = $true
        Write-Log ("Backup concluido no servidor: {0} ({1:N0} bytes)" -f $bk.key, $bk.size)
        break
    } elseif ($emAndamento) {
        Write-Log ("Backup em andamento no servidor... ({0}s)" -f $decorrido)
    } else {
        Write-Log ("Backup '{0}' ainda nao aparece na lista ({1}s)..." -f $zipName, $decorrido)
    }
}
if (-not $pronto) {
    Stop-Backup 14 ("TIMEOUT aguardando a conclusao do backup '{0}' apos {1}s. Verifique o painel do backend ({2}/_/) em Settings > Backups." -f $zipName, $TimeoutSegundos, $BaseUrl)
}

# -------------------------------------------------- 6. baixar o ZIP

# O download exige um file token de superuser (GET /api/files/token)
try {
    $tokenResp = Invoke-RestMethod -Method Post -Uri "$BaseUrl/api/files/token" -Headers $authHeaders -TimeoutSec 60
    $fileToken = $tokenResp.token
} catch {
    Stop-Backup 15 ("Falha ao gerar o file token para download: {0}" -f $_.Exception.Message)
}
if (-not $fileToken) { Stop-Backup 15 "O servidor nao retornou o file token." }

$destino = Join-Path $DestDir $zipName
try {
    Write-Log ("Baixando '{0}' para '{1}'..." -f $zipName, $destino)
    Invoke-WebRequest -Method Get -Uri "$BaseUrl/api/backups/$zipName`?token=$fileToken" -OutFile $destino -TimeoutSec $TimeoutSegundos
} catch {
    Stop-Backup 16 ("Falha no DOWNLOAD do ZIP: {0}" -f $_.Exception.Message)
}

if (-not (Test-Path -LiteralPath $destino) -or (Get-Item -LiteralPath $destino).Length -eq 0) {
    Stop-Backup 16 "Download concluiu sem erro, mas o arquivo ficou vazio ou ausente."
}

$tamanhoMB = [math]::Round((Get-Item -LiteralPath $destino).Length / 1MB, 1)
Write-Log ("Download OK: {0} ({1} MB)" -f $destino, $tamanhoMB)

# ------------------------------------------------------ 7. limpeza (30d)

$corte = (Get-Date).AddDays(-$RetencaoDias)
$antigos = Get-ChildItem -LiteralPath $DestDir -Filter "associacao_*.zip" -File -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt $corte }
foreach ($arq in $antigos) {
    try {
        Remove-Item -LiteralPath $arq.FullName -Force
        Write-Log ("Removido backup antigo ({0} dias): {1}" -f $RetencaoDias, $arq.Name)
    } catch {
        Write-Log ("Nao foi possivel remover '{0}': {1}" -f $arq.Name, $_.Exception.Message) -Nivel "AVISO"
    }
}

Write-Log "BACKUP CONCLUIDO COM SUCESSO."
Write-Log "=========================================================="
exit 0
