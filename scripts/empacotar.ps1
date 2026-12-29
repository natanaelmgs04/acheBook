# Monta o pacote do acheBook para instalar em outro computador com Windows, sem precisar
# instalar nada antes: leva o Node.js junto (runtime\node.exe) e as bibliotecas já prontas.
# Uso (na pasta do projeto):  powershell -ExecutionPolicy Bypass -File scripts\empacotar.ps1
# Com a chave da IA junto:   powershell -ExecutionPolicy Bypass -File scripts\empacotar.ps1 -ComChave
# Saída: dist\acheBook-para-o-vovo.zip
param([switch]$ComChave)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $raiz 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
# monta numa pasta temporária (fora do OneDrive, que travaria os arquivos enquanto sincroniza)
$pac = Join-Path $env:TEMP 'acheBook-pacote\acheBook'
if (Test-Path $pac) { Remove-Item $pac -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $pac 'app'), (Join-Path $pac 'runtime') | Out-Null

# o Node.js deste computador vai junto (64 bits)
$node = (Get-Command node).Source
Copy-Item $node (Join-Path $pac 'runtime\node.exe')

# o programa: servidor, telas e bibliotecas (sem o vídeo da apresentação, sem dados, sem .env)
Copy-Item (Join-Path $raiz 'package.json') (Join-Path $pac 'app')
Copy-Item (Join-Path $raiz 'server') (Join-Path $pac 'app\server') -Recurse
robocopy (Join-Path $raiz 'public') (Join-Path $pac 'app\public') /E /XD video /NFL /NDL /NJH /NJS /NP | Out-Null
robocopy (Join-Path $raiz 'node_modules') (Join-Path $pac 'app\node_modules') /E /NFL /NDL /NJH /NJS /NP | Out-Null
# tira o que só serve para programar (tipos, mapas, textos): o zip fica com bem menos arquivos e extrai mais rápido
Get-ChildItem (Join-Path $pac 'app\node_modules') -Recurse -File -Include *.map, *.ts, *.mts, *.cts, *.md, *.markdown | Remove-Item -Force
Copy-Item (Join-Path $raiz 'pacote\*') $pac
# carimbo desta versão: o "Abrir acheBook.vbs" compara com o programa que estiver ligado e troca o antigo
[IO.File]::WriteAllText((Join-Path $pac 'app\build.txt'), (Get-Date -Format 'yyyyMMddHHmmss'))

# A chave da IA só vai junto com -ComChave. Quem receber o zip recebe a chave: não mande para mais ninguém.
if ($ComChave) {
  $arq = Join-Path $raiz '.env'
  if (-not (Test-Path $arq)) { throw 'Não achei o arquivo .env com a chave.' }
  Get-Content $arq | Where-Object { $_ -match '^(GEMINI_API_KEY|GOOGLE_API_KEY|ANTHROPIC_API_KEY)=' } | Set-Content -Encoding ascii (Join-Path $pac 'app\.env')
  Write-Host 'Chave da IA incluída no pacote.'
}

$zip = Join-Path $dist 'acheBook-para-o-vovo.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
# direto pelo .NET: o Compress-Archive guarda tudo na memória antes de gravar e demora demais
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($pac, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
$mb = [math]::Round((Get-Item $zip).Length / 1MB)
Write-Host "Pronto: $zip ($mb MB)"
