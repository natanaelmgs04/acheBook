' Abre o acheBook sem janela preta: liga o programa escondido e abre a estante no navegador.
' Se ja houver um acheBook ligado de uma versao antiga (de outra pasta ou de antes de atualizar),
' ele e desligado e o desta pasta entra no lugar. Os dados ficam em %APPDATA%\acheBook.
Option Explicit
Dim sh, fso, pasta, env, i, build, atual
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

build = ""
If fso.FileExists(pasta & "\app\build.txt") Then build = Trim(fso.OpenTextFile(pasta & "\app\build.txt", 1).ReadAll)

' Devolve o que o programa ligado responde, ou "" se nao houver nenhum ligado
Function Resposta()
  Dim http
  Resposta = ""
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 800, 800, 800, 800
  http.Open "GET", "http://127.0.0.1:4321/api/version", False
  http.Send
  If Err.Number = 0 Then If http.Status = 200 Then Resposta = http.responseText
  On Error GoTo 0
End Function

atual = Resposta()
If atual <> "" And InStr(atual, """build"":""" & build & """") = 0 Then
  ' versao antiga ligada: desliga quem estiver usando a porta 4321 (so se for o node do acheBook)
  sh.Run "powershell -NoProfile -WindowStyle Hidden -Command ""Get-NetTCPConnection -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force } }""", 0, True
  For i = 1 To 20
    If Resposta() = "" Then Exit For
    WScript.Sleep 500
  Next
  atual = ""
End If

If atual = "" Then
  Set env = sh.Environment("PROCESS")
  env("ACHEBOOK_DATA") = sh.ExpandEnvironmentStrings("%APPDATA%") & "\acheBook"
  env("PORT") = "4321"
  sh.CurrentDirectory = pasta & "\app"
  sh.Run """" & pasta & "\runtime\node.exe"" --no-warnings --env-file-if-exists=""" & pasta & "\app\.env"" """ & pasta & "\app\server\index.js""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If Resposta() <> "" Then Exit For
  Next
End If

sh.Run "http://localhost:4321/app", 1, False
