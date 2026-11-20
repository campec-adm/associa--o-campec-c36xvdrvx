@echo off
REM ============================================================
REM  Backup diario do backend PocketBase (Gestao de Associacao)
REM  Chama o script PowerShell com -ExecutionPolicy Bypass,
REM  para uso no Agendador de Tarefas do Windows.
REM ============================================================

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0backup_associacao.ps1"
set EXITCODE=%ERRORLEVEL%

REM Registra o resultado no proprio log do backup (H:\Backups_Associacao\backup.log)
echo %date% %time% - backup_associacao.bat encerrado com codigo %EXITCODE% >> H:\Backups_Associacao\backup.log

exit /b %EXITCODE%
