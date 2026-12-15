param(
    [Parameter(Mandatory)][string]$Python,
    [Parameter(Mandatory)][string]$PublicCA,
    [ValidateSet(443,8443)][int]$Port = 443,
    [switch]$ApproveMulticastSocket
)

$ErrorActionPreference = 'Stop'
$administrator = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $administrator.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run from an administrator PowerShell after confirming the network deployment.'
}
if (-not $ApproveMulticastSocket) {
    throw 'Review the UDP 5353 multicast socket scope before registering the task.'
}
$taskName = 'NexoraCloud-LocalDNS'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    throw 'The project task already exists. Use the project uninstall script before updating it.'
}
$root = Join-Path $env:ProgramFiles 'NexoraCloud-LocalDNS'
$pythonPath = (Resolve-Path -LiteralPath $Python).ProviderPath
$caPath = (Resolve-Path -LiteralPath $PublicCA).ProviderPath
if (-not $pythonPath.StartsWith("$env:ProgramFiles\", [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The scheduled task requires a system-wide or administrator-protected Python under Program Files.'
}
if ((Get-Item -LiteralPath $pythonPath).Name -ne 'python.exe') { throw 'Expected python.exe.' }
if (Select-String -LiteralPath $caPath -Pattern 'PRIVATE KEY' -Quiet) { throw 'Provide the public CA only.' }
if (-not (Select-String -LiteralPath $caPath -Pattern '^-----BEGIN CERTIFICATE-----$' -Quiet)) {
    throw 'Provide the public mkcert CA in PEM format.'
}
& $pythonPath -I -c "from importlib.metadata import version; assert version('zeroconf') == '0.154.1'"
if ($LASTEXITCODE -ne 0) { throw 'The approved Python environment must already have zeroconf 0.154.1.' }

$null = New-Item -Path $root -ItemType Directory -Force
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw 'The project installation directory cannot be a reparse point.'
}
$acl = Get-Acl -LiteralPath $root
$acl.SetAccessRuleProtection($true, $false)
foreach ($rule in @($acl.Access)) { $acl.RemoveAccessRuleAll($rule) }
foreach ($sid in 'S-1-5-18','S-1-5-32-544') {
    $identity = [Security.Principal.SecurityIdentifier]::new($sid)
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $root -AclObject $acl

foreach ($name in 'network-manager.py','windows-network.ps1') {
    $destination = Join-Path $root $name
    if (Test-Path -LiteralPath $destination) {
        if ((Get-Item -LiteralPath $destination).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'An installed project file is a reparse point.'
        }
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $destination -Force
}
$publicCopy = Join-Path $root 'rootCA.pem'
if (Test-Path -LiteralPath $publicCopy) {
    if ((Get-Item -LiteralPath $publicCopy).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The installed CA path is a reparse point.'
    }
}
Copy-Item -LiteralPath $caPath -Destination $publicCopy -Force

$arguments = '-I "{0}" watch --ca "{1}" --port {2}' -f (Join-Path $root 'network-manager.py'), $publicCopy, $Port
$action = New-ScheduledTaskAction -Execute $pythonPath -Argument $arguments -WorkingDirectory $root
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) `
    -Principal $principal -Settings $settings | Select-Object TaskName,State
Start-ScheduledTask -TaskName $taskName
