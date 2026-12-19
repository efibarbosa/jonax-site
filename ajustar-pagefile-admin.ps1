# Ajusta pagefile: somente C: (SSD), remove D: (HDD). Requer administrador e reinicializacao.
$ErrorActionPreference = "Continue"
$log = Join-Path $PSScriptRoot "estado-pagefile.txt"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"Admin: $isAdmin" | Out-File $log -Encoding utf8
if (-not $isAdmin) {
    "ERRO: execute como administrador." | Out-File $log -Append -Encoding utf8
    exit 1
}
try {
    $cs = Get-CimInstance Win32_ComputerSystem
    if ($cs.AutomaticManagedPagefile) {
        $cs.AutomaticManagedPagefile = $false
        Set-CimInstance -InputObject $cs
        "AutomaticManagedPagefile desligado" | Out-File $log -Append -Encoding utf8
    }
    $c = Get-CimInstance Win32_PageFileSetting -Filter "Name='C:\pagefile.sys'"
    if ($c) {
        $c.InitialSize = 0
        $c.MaximumSize = 0
        Set-CimInstance -InputObject $c
        "C: ajustado para 0 0 (sistema gerencia)" | Out-File $log -Append -Encoding utf8
    }
    $d = Get-CimInstance Win32_PageFileSetting -Filter "Name='D:\pagefile.sys'"
    if ($d) {
        Remove-CimInstance -InputObject $d
        "D: removido" | Out-File $log -Append -Encoding utf8
    } else {
        "D: ja nao existia" | Out-File $log -Append -Encoding utf8
    }
    # Reforca a lista no registro para valer no proximo boot
    Set-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management" -Name PagingFiles -Value @("C:\pagefile.sys 0 0")
    "Registro PagingFiles ajustado" | Out-File $log -Append -Encoding utf8
} catch {
    "ERRO: $($_.Exception.Message)" | Out-File $log -Append -Encoding utf8
}
"--- Estado apos ajuste ---" | Out-File $log -Append -Encoding utf8
(Get-CimInstance Win32_PageFileSetting | Select-Object Name, InitialSize, MaximumSize | Format-Table -AutoSize | Out-String) | Out-File $log -Append -Encoding utf8
(Get-CimInstance Win32_ComputerSystem | Select-Object AutomaticManagedPagefile | Format-List | Out-String) | Out-File $log -Append -Encoding utf8
(Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management" | Select-Object PagingFiles, ExistingPageFiles | Format-List | Out-String) | Out-File $log -Append -Encoding utf8
