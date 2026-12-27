Set fso = CreateObject("Scripting.FileSystemObject")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectRoot = fso.GetParentFolderName(scriptDir)
entry = fso.BuildPath(projectRoot, "bin\toki-tiles.mjs")
Set shell = CreateObject("WScript.Shell")
shell.Run "node """ & entry & """ ui --auto-exit", 0, False
