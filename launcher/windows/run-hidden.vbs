' Starts the reservation server without a window (used by start.bat and the Startup shortcut)
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
app = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = app
If Not fso.FolderExists(app & "\data") Then fso.CreateFolder(app & "\data")
sh.Run "cmd /c """"" & app & "\runtime\node.exe"" """ & app & "\server.js"" >> """ & app & "\data\server.log"" 2>&1""", 0, False
