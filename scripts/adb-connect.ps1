<#
.SYNOPSIS
	Connects to the headset over Wi-Fi with adb and reverses local ports to it.

.DESCRIPTION
	1. Starts the adb server.
	2. If the headset is not already connected wirelessly, switches the USB-connected
	   headset to tcpip mode and connects to it by IP.
	3. Reverses each given port so the headset browser can open http://localhost:<port>
	   (localhost is a secure context, so WebXR works without HTTPS).

	tcpip mode lasts until the headset reboots: after that the USB cable is needed once again.

.PARAMETER Ip
	Headset IP address on the hotspot.

.PARAMETER Ports
	Local ports to reverse to the headset ( default: 3000, npx serve's default ).

.PARAMETER AdbPort
	Port adb listens on in the headset when in tcpip mode.

.EXAMPLE
	.\scripts\adb-connect.ps1

.EXAMPLE
	.\scripts\adb-connect.ps1 -Ports 3000,5504
#>
param(
	[string]$Ip = "192.168.137.246",
	[string[]]$Ports = @("3000"),
	[int]$AdbPort = 5555
)

# powershell -File passes "3000,5504" as a single string: split it ourselves
$Ports = @($Ports -split "," | Where-Object { $_.Trim() } | ForEach-Object { [int]$_.Trim() })
$target = "${Ip}:${AdbPort}"

<#
.SYNOPSIS
	Returns the serials of devices adb lists in the "device" state.
#>
function Get-AdbDevices {
	adb devices | Select-Object -Skip 1 | ForEach-Object {
		$fields = $_ -split "\s+"
		if ($fields.Count -ge 2 -and $fields[1] -eq "device") { $fields[0] }
	}
}

<#
.SYNOPSIS
	Runs adb connect on the target, a few times, until it reports a connection.
#>
function Connect-AdbWireless {
	param([string]$Target, [int]$Attempts = 5)
	for ($i = 1; $i -le $Attempts; $i++) {
		$output = adb connect $Target | Out-String
		if ($output -match "connected to") { return $true }
		Write-Host "  attempt ${i}: $($output.Trim())"
		Start-Sleep -Seconds 1
	}
	return $false
}

Write-Host "Starting adb server..."
adb start-server | Out-Null

$devices = @(Get-AdbDevices)
if ($devices -contains $target) {
	Write-Host "Already connected to $target"
}
else {
	$usb = @($devices | Where-Object { $_ -notmatch ":" })
	if ($usb.Count -gt 0) {
		Write-Host "Switching $($usb[0]) to tcpip mode on port $AdbPort..."
		adb -s $usb[0] tcpip $AdbPort | Out-Null
		Start-Sleep -Seconds 2
	}
	else {
		Write-Host "No USB device found, trying to connect directly ( works if the headset is still in tcpip mode )"
	}

	Write-Host "Connecting to $target..."
	if (-not (Connect-AdbWireless -Target $target)) {
		Write-Error "Could not connect to $target. Check the headset is on the hotspot, or plug it in by USB and run again."
		exit 1
	}
	Write-Host "Connected to $target"
}

foreach ($port in $Ports) {
	adb -s $target reverse "tcp:$port" "tcp:$port" | Out-Null
	if ($LASTEXITCODE -ne 0) {
		Write-Error "Failed to reverse port $port"
		exit 1
	}
}

Write-Host "Reversed ports:"
adb -s $target reverse --list
Write-Host "The USB cable can now be unplugged."
