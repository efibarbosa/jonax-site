# Limpa cache de updates baixados (SoftwareDistribution\Download). Requer administrador.
$ErrorActionPreference = "Continue"
$log = Join-Path $PSScriptRoot "estado-cache-updates.txt"
$download = Join-Path $env:WINDIR "SoftwareDistribution\Download"
function Get-FolderGB($path) {
    if (-not (Test-Path $path)) { return 0 }
    $s = (Get-ChildItem $path -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
    return [math]::Round($s / 1GB, 2)
}
function FreeGB {
    $v = Get-Volume -DriveLetter C
    return [math]::Round($v.SizeRemaining / 1GB, 2)
}
"Inicio: $(Get-Date)" | Out-File $log -Encoding utf8
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"Admin: $isAdmin" | Out-File $log -Append -Encoding utf8
if (-not $isAdmin) { "ERRO: execute como administrador." | Out-File $log -Append -Encoding utf8; exit 1 }

# Trava de seguranca: nao apagar se ha update pendente de reinicializacao/instalacao
$pending = $false
if (Test-Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired") { $pending = $true }
if (Test-Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending") { $pending = $true }
"Update pendente de reinicializacao: $pending" | Out-File $log -Append -Encoding utf8
if ($pending) {
    "ABORTADO: conclua/reinicie o update pendente antes de limpar o cache." | Out-File $log -Append -Encoding utf8
    exit 2
}

"Livre C: antes (GB): $(FreeGB)" | Out-File $log -Append -Encoding utf8
"Download antes (GB): $(Get-FolderGB $download)" | Out-File $log -Append -Encoding utf8

try { Stop-Service -Name wuauserv -Force -ErrorAction Stop; "wuauserv parado" | Out-File $log -Append -Encoding utf8 } catch { "wuauserv: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
try { Stop-Service -Name bits -Force -ErrorAction Stop; "bits parado" | Out-File $log -Append -Encoding utf8 } catch { "bits: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }

$items = Get-ChildItem $download -Force -ErrorAction SilentlyContinue
$removed = 0; $failed = 0
foreach ($item in $items) {
    try { Remove-Item $item.FullName -Recurse -Force -ErrorAction Stop; $removed++ }
    catch { $failed++; "FALHOU: $($item.FullName) - $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
}
"Itens removidos: $removed | Falhas: $failed" | Out-File $log -Append -Encoding utf8

try { Start-Service -Name bits -ErrorAction Stop; "bits iniciado" | Out-File $log -Append -Encoding utf8 } catch { "bits start: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }
try { Start-Service -Name wuauserv -ErrorAction Stop; "wuauserv iniciado" | Out-File $log -Append -Encoding utf8 } catch { "wuauserv start: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8 }

"Download depois (GB): $(Get-FolderGB $download)" | Out-File $log -Append -Encoding utf8
"Livre C: depois (GB): $(FreeGB)" | Out-File $log -Append -Encoding utf8
"Fim: $(Get-Date)" | Out-File $log -Append -Encoding utf8
