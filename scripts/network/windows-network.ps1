param(
    [Parameter(Mandatory)][ValidateSet('Detect','Enable','Disable')][string]$Action,
    [string]$AdapterId,
    [string]$Address,
    [ValidateSet('Private','Public')][string]$Profile,
    [ValidateSet(443,8443)][int]$Port = 443,
    [string]$NetworkId,
    [string]$Remote,
    [string]$Subnet,
    [int]$RelayPid
)

$ErrorActionPreference = 'Stop'
$ruleNames = @('NexoraCloud-LocalDNS-HTTPS','NexoraCloud-LocalDNS-mDNS')

function Get-CandidateNetwork {
    if (-not ('NexoraCloud.NetworkIdentifiers' -as [type])) {
        # NLM's GUID return values require typed COM interop in Windows PowerShell.
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace NexoraCloud {
    [ComImport, Guid("DCB00002-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    internal interface INetwork {
        [return: MarshalAs(UnmanagedType.BStr)] string GetName();
        void SetName([MarshalAs(UnmanagedType.BStr)] string name);
        [return: MarshalAs(UnmanagedType.BStr)] string GetDescription();
        void SetDescription([MarshalAs(UnmanagedType.BStr)] string description);
        Guid GetNetworkId();
    }

    [ComImport, Guid("DCB00005-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    internal interface INetworkConnection {
        INetwork GetNetwork();
        [return: MarshalAs(UnmanagedType.VariantBool)] bool IsConnectedToInternet();
        [return: MarshalAs(UnmanagedType.VariantBool)] bool IsConnected();
        int GetConnectivity();
        Guid GetConnectionId();
        Guid GetAdapterId();
    }

    public static class NetworkIdentifiers {
        public static Guid NetworkId(object network) {
            return ((INetwork)network).GetNetworkId();
        }

        public static Guid AdapterId(object connection) {
            return ((INetworkConnection)connection).GetAdapterId();
        }
    }
}
'@
    }
    $clsid = [guid]'DCB00C01-570F-4A9B-8D69-199FDBA5723B'
    $manager = [Activator]::CreateInstance([type]::GetTypeFromCLSID($clsid))
    $profiles = @(Get-NetConnectionProfile)
    $firewallProfiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore)
    $adapters = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' })
    foreach ($network in $manager.GetNetworks(1)) {
        $id = [NexoraCloud.NetworkIdentifiers]::NetworkId($network).ToString()
        foreach ($connection in $network.GetNetworkConnections()) {
            $guid = [NexoraCloud.NetworkIdentifiers]::AdapterId($connection).ToString()
            $adapter = @($adapters | Where-Object { [guid]$_.InterfaceGuid -eq [guid]$guid })
            if ($adapter.Count -ne 1) { continue }
            $index = $adapter[0].ifIndex
            $profile = @($profiles | Where-Object { $_.InterfaceIndex -eq $index })
            if ($profile.Count -ne 1) { continue }
            $category = $profile[0].NetworkCategory.ToString()
            $firewall = @($firewallProfiles | Where-Object { $_.Name -eq $category })
            $addresses = @(Get-NetIPAddress -InterfaceIndex $index -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                Where-Object { $_.AddressState -eq 'Preferred' -and -not $_.SkipAsSource })
            if ($addresses.Count -ne 1) { continue }
            $gateways = @(Get-NetRoute -InterfaceIndex $index -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
                Select-Object -ExpandProperty NextHop -Unique)
            [pscustomobject]@{
                network_id = $id
                adapter_id = $guid
                interface = $adapter[0].Name
                profile = $category
                firewall_enforced = ($firewall.Count -eq 1 -and $firewall[0].Enabled -eq 'True' -and
                    $firewall[0].DefaultInboundAction -eq 'Block')
                ip = $addresses[0].IPAddress
                prefix = [int]$addresses[0].PrefixLength
                gateway = ($gateways -join ',')
            }
        }
    }
}

function Remove-ProjectRules {
    foreach ($name in $ruleNames) {
        $rule = Get-NetFirewallRule -PolicyStore PersistentStore -Name $name -ErrorAction SilentlyContinue
        if ($rule) { $rule | Remove-NetFirewallRule }
    }
}

if ($Action -eq 'Detect') {
    ConvertTo-Json -InputObject @(Get-CandidateNetwork) -Compress
    exit
}

$administrator = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $administrator.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Managing the Nexora firewall rules requires administrator access.'
}

Remove-ProjectRules
if ($Action -eq 'Disable') { exit }

$selected = @(Get-CandidateNetwork | Where-Object {
    $_.network_id -eq $NetworkId -and $_.adapter_id -eq $AdapterId -and
    $_.ip -eq $Address -and $_.profile -eq $Profile
})
if ($selected.Count -ne 1) { throw 'The approved interface changed before firewall setup.' }
$alias = $selected[0].interface
if ([System.Management.Automation.WildcardPattern]::ContainsWildcardCharacters($alias)) {
    throw 'The interface alias cannot contain wildcard characters.'
}
$policy = Get-NetFirewallProfile -PolicyStore ActiveStore -Name $Profile
if ($policy.Enabled -ne 'True' -or $policy.DefaultInboundAction -ne 'Block') {
    throw 'The effective profile must have an enabled firewall and default inbound blocking.'
}
$program = (Get-Process -Id $RelayPid).Path
if (-not $program) { throw 'Relay executable path unavailable.' }
try {
    $common = @{ Direction = 'Inbound'; Action = 'Allow'; Profile = $Profile; InterfaceAlias = $alias
                 Program = $program; EdgeTraversalPolicy = 'Block'; PolicyStore = 'PersistentStore' }
    New-NetFirewallRule @common -Name $ruleNames[0] -DisplayName $ruleNames[0] -Protocol TCP `
        -LocalAddress $Address -LocalPort $Port -RemoteAddress @($Remote.Split(',') + $Address) | Out-Null
    New-NetFirewallRule @common -Name $ruleNames[1] -DisplayName $ruleNames[1] -Protocol UDP `
        -LocalAddress @($Address,'224.0.0.251') -LocalPort 5353 -RemoteAddress $Subnet | Out-Null
    foreach ($name in $ruleNames) {
        $effective = Get-NetFirewallRule -PolicyStore ActiveStore -Name $name
        if ($effective.Enabled -ne 'True') { throw 'The rule was not applied in ActiveStore.' }
    }
} catch {
    Remove-ProjectRules
    throw
}
