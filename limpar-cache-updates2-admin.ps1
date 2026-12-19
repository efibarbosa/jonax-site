# Remove itens restantes de SoftwareDistribution\Download via robocopy (ignora limite de caminho longo). Requer administrador.
$ErrorActionPreference = "Continue"
$log = Join-Path $PSScriptRoot "estado-cache-updates.txt"
$download = Join-Path $env:WINDIR "SoftwareDistribution\Download"
function FreeGB { return [math]::Round((Get-Volume -DriveLetter C).SizeRemaining / 1GB, 2) }
"--- Tentativa 2 (robocopy) $(Get-Date) ---" | Out-File $log -Append -Encoding utf8
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"Admin: $isAdmin" | Out-File $log -Append -Encoding utf8
if (-not $isAdmin) { "ERRO: execute como administrador." | Out-File $log -Append -Encoding utf8; exit 1 }

"Livre C: antes (GB): $(FreeGB)" | Out-File $log -Append -Encoding utf8
try { Stop-Service -Name wuauserv -Force -ErrorAction Stop; "wuauserv parado" | Out-File $log -Append -Encoding utf8 } catch { "wuauserv: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
try { Stop-Service -Name bits -Force -ErrorAction Stop; "bits parado" | Out-File $log -Append -Encoding utf8 } catch { "bits: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }

$empty = Join-Path $env:TEMP ("empty-mirror-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $empty -Force | Out-Null
foreach ($item in (Get-ChildItem $download -Force -ErrorAction SilentlyContinue)) {
    if ($item.PSIsContainer) {
        & robocopy.exe $empty $item.FullName /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS | Out-Null
        "robocopy espelho: $($item.Name) codigo=$LASTEXITCODE" | Out-File $log -Append -Encoding utf8
        try { [System.IO.Directory]::Delete("\\?\" + $item.FullName, $false); "removido: $($item.Name)" | Out-File $log -Append -Encoding utf8 }
        catch { "falha remover pasta $($item.Name): $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
    } else {
        try { [System.IO.File]::Delete("\\?\" + $item.FullName); "removido arquivo: $($item.Name)" | Out-File $log -Append -Encoding utf8 }
        catch { "falha remover arquivo $($item.Name): $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
    }
}
Remove-Item $empty -Force -ErrorAction SilentlyContinue

try { Start-Service -Name bits -ErrorAction Stop; "bits iniciado" | Out-File $log -Append -Encoding utf8 } catch { "bits start: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
try { Start-Service -Name wuauserv -ErrorAction Stop; "wuauserv iniciado" | Out-File $log -Append -Encoding utf8 } catch { "wuauserv start: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }

$rest = Get-ChildItem $download -Force -ErrorAction SilentlyContinue
"Restante no Download: $($rest.Count) itens" | Out-File $log -Append -Encoding utf8
"Livre C: depois (GB): $(FreeGB)" | Out-File $log -Append -Encoding utf8
