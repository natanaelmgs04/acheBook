@echo off
chcp 65001 >nul
title acheBook
rem pushd (e não cd) para funcionar também numa pasta de rede, como \\Tnasjesse\...:
rem o Windows dá uma letra de unidade temporária para a pasta.
pushd "%~dp0"
rem Numa pasta de rede, os livros e ajustes ficam neste computador (%APPDATA%\acheBook),
rem porque o banco de dados não funciona bem gravado na rede.
set "PASTA=%~dp0"
if "%PASTA:~0,2%"=="\\" set "ACHEBOOK_DATA=%APPDATA%\acheBook"

rem Abre o acheBook: liga o programa (se ainda não estiver ligado) e abre a biblioteca no navegador.

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O acheBook precisa do Node.js para funcionar.
  echo  Vou abrir a página de download. Instale a versão LTS e clique de novo neste arquivo.
  echo.
  start "" https://nodejs.org/pt
  pause
  exit /b 1
)

if not exist node_modules (
  echo  Preparando o acheBook pela primeira vez. Isso leva um minutinho...
  call npm install --omit=dev
  if errorlevel 1 (
    echo  Não consegui instalar. Verifique a internet e tente de novo.
    pause
    exit /b 1
  )
)

curl -s -o nul http://localhost:4321/api/stats && goto abrir

start "acheBook - deixe esta janela aberta" /min cmd /c "npm start"

set /a tentativas=0
:esperar
ping -n 2 127.0.0.1 >nul
curl -s -o nul http://localhost:4321/api/stats && goto abrir
set /a tentativas+=1
if %tentativas% lss 40 goto esperar
echo  O acheBook demorou para ligar. Feche esta janela e tente de novo.
pause
exit /b 1

:abrir
start "" http://localhost:4321/app
exit /b 0
