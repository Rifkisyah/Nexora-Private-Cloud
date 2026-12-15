param(
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_. -]+$')][string]$Distribution,
    [Parameter(Mandatory)][ValidatePattern('^[a-z_][a-z0-9_-]*$')][string]$LinuxUser,
    [Parameter(Mandatory)][ValidatePattern('^/[a-zA-Z0-9_./-]+$')][string]$ProjectDirectory,
    [switch]$Enable
)

$ErrorActionPreference = 'Stop'
$backup = "$ProjectDirectory/scripts/backup/restic.sh"
$names = @('PrivateCloud-Restic-Daily', 'PrivateCloud-Restic-WeeklyCheck')
if ((Get-TimeZone).Id -ne 'SE Asia Standard Time') {
    throw 'Windows must be set to the Jakarta time zone before registering these local-time triggers.'
}

foreach ($name in $names) {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
        throw "Task already exists: $name. Review it to avoid duplicate schedules."
    }
}
if (-not $Enable) {
    Write-Output 'Preview: backup daily at 02:00 and metadata integrity check Sunday at 04:00 Jakarta.'
    Write-Output 'Use -Enable only after approval. No scheduled tasks were registered.'
    return
}

$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew
$wsl = Join-Path $env:WINDIR 'System32\wsl.exe'
$arguments = "-d `"$Distribution`" -u $LinuxUser -- $backup"
$registered = @()
try {
    $daily = New-ScheduledTaskTrigger -Daily -At '02:00'
    $action = New-ScheduledTaskAction -Execute $wsl -Argument "$arguments backup"
    Register-ScheduledTask -TaskName $names[0] -Principal $principal -Settings $settings -Action $action -Trigger $daily | Out-Null
    $registered += $names[0]
    $weekly = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At '04:00'
    $action = New-ScheduledTaskAction -Execute $wsl -Argument "$arguments check"
    Register-ScheduledTask -TaskName $names[1] -Principal $principal -Settings $settings -Action $action -Trigger $weekly | Out-Null
    $registered += $names[1]
} catch {
    foreach ($name in $registered) { Unregister-ScheduledTask -TaskName $name -Confirm:$false }
    throw
}
Get-ScheduledTask -TaskName $names | Select-Object TaskName, State
