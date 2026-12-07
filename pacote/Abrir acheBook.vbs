' Abre o acheBook sem janela preta: liga o programa escondido (se ainda não estiver ligado)
' e abre a estante no navegador. Os dados ficam em %APPDATA%\acheBook.
Option Explicit
Dim sh, fso, pasta, env, i
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
pasta = fso.GetParentFolderName(WScript.ScriptFullName)

Function Ligado()
  Dim http
  Ligado = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 800, 800, 800, 800
  http.Open "GET", "http://127.0.0.1:4321/api/version", False
  http.Send
  If Err.Number = 0 Then If http.Status = 200 Then Ligado = True
  On Error GoTo 0
End Function

If Not Ligado() Then
  Set env = sh.Environment("PROCESS")
  env("ACHEBOOK_DATA") = sh.ExpandEnvironmentStrings("%APPDATA%") & "\acheBook"
  env("PORT") = "4321"
  sh.CurrentDirectory = pasta & "\app"
  sh.Run """" & pasta & "\runtime\node.exe"" --no-warnings --env-file-if-exists=""" & pasta & "\app\.env"" """ & pasta & "\app\server\index.js""", 0, False
  For i = 1 To 40
    WScript.Sleep 500
    If Ligado() Then Exit For
  Next
End If

sh.Run "http://localhost:4321/app", 1, False
