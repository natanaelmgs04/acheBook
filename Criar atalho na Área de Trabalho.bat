@echo off
chcp 65001 >nul
rem pushd (e não cd) para funcionar também numa pasta de rede, como \\Tnasjesse\...:
rem o Windows dá uma letra de unidade temporária para a pasta.
pushd "%~dp0"
rem Cria o atalho "acheBook" na Área de Trabalho, apontando para "Iniciar acheBook.bat".
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'acheBook.lnk'));" ^
  "$s.TargetPath=(Join-Path (Get-Location) 'Iniciar acheBook.bat'); $s.WorkingDirectory=(Get-Location).Path;" ^
  "$s.WindowStyle=7; $s.Description='Abrir a biblioteca no acheBook';" ^
  "if (Test-Path 'public\img\achebook.ico') { $s.IconLocation=(Join-Path (Get-Location) 'public\img\achebook.ico') };" ^
  "$s.Save(); Write-Host ' Pronto! O atalho acheBook está na Área de Trabalho.'"
pause
