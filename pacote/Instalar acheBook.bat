@echo off
chcp 65001 >nul
title Instalar o acheBook
rem pushd (e não cd) para funcionar também numa pasta de rede, como \\Tnasjesse\...:
rem o Windows dá uma letra de unidade temporária para a pasta.
pushd "%~dp0"

rem Copia o acheBook para a pasta de programas do usuário (não precisa de administrador),
rem cria o atalho na Área de Trabalho e abre a estante. Pode rodar de novo para atualizar:
rem os livros e os ajustes ficam guardados em %APPDATA%\acheBook e não se perdem.

set "DESTINO=%LOCALAPPDATA%\Programs\acheBook"
echo.
echo  Instalando o acheBook em %DESTINO% ...

rem se estiver aberto, desliga antes de copiar
powershell -NoProfile -Command "Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*\acheBook\runtime\node.exe' } | Stop-Process -Force; Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }; Start-Sleep -Milliseconds 800" >nul 2>nul

robocopy "%~dp0." "%DESTINO%" /E /NFL /NDL /NJH /NJS /NP /XF "Instalar acheBook.bat" "LEIA-ME.txt" >nul
if errorlevel 8 (
  echo  Não consegui copiar os arquivos. Feche o acheBook e tente de novo.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'acheBook.lnk')); $s.TargetPath=(Join-Path $env:WINDIR 'System32\wscript.exe'); $s.Arguments=[char]34+(Join-Path $env:DESTINO 'Abrir acheBook.vbs')+[char]34; $s.WorkingDirectory=$env:DESTINO; $s.IconLocation=(Join-Path $env:DESTINO 'app\public\img\achebook.ico'); $s.Description='Abrir a estante do acheBook'; $s.Save()"

echo  Pronto! O atalho "acheBook" está na Área de Trabalho.
echo  Abrindo a estante...
start "" wscript.exe "%DESTINO%\Abrir acheBook.vbs"
timeout /t 4 >nul
