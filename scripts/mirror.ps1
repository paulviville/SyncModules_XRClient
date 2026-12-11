<#
.SYNOPSIS
	Mirrors the headset display in a window on the PC with scrcpy.

.DESCRIPTION
	1. Finds scrcpy ( PATH, then the winget package folder ).
	2. Checks the headset is connected wirelessly ( run scripts/adb-connect.ps1 first otherwise ).
	3. Opens a scrcpy window on the headset display, view only: no input is sent to the headset.

	The headset display is both eyes side by side ( 4320x2160 on the Pico 4 ):
	-Eye left or right crops one eye, -Eye both keeps the stereo frame.

	scrcpy is told to use the same adb as this shell, so it does not restart the adb server
	with its bundled one ( which would drop the wireless connection and the reversed ports ).

	Install scrcpy with: winget install Genymobile.scrcpy

.PARAMETER Ip
	Headset IP address on the hotspot.

.PARAMETER AdbPort
	Port adb listens on in the headset when in tcpip mode.

.PARAMETER Eye
	left, right or both.

.PARAMETER MaxSize
	Largest dimension of the video, in pixels: lower it if the mirror lags over Wi-Fi.

.PARAMETER BitRate
	Video bit rate, e.g. 8M.

.PARAMETER Record
	Optional file to also record the mirror to ( .mp4 or .mkv ).

.EXAMPLE
	.\scripts\mirror.ps1

.EXAMPLE
	.\scripts\mirror.ps1 -Eye both -MaxSize 1920 -Record session.mp4
#>
param(
	[string]$Ip = "192.168.137.246",
	[int]$AdbPort = 5555,
	[ValidateSet("left", "right", "both")]
	[string]$Eye = "left",
	[int]$MaxSize = 1080,
	[string]$BitRate = "8M",
	[string]$Record = ""
)

$target = "${Ip}:${AdbPort}"

<#
.SYNOPSIS
	Returns the path of scrcpy.exe, or $null if it is not installed.
#>
function Find-Scrcpy {
	$command = Get-Command scrcpy -ErrorAction SilentlyContinue
	if ($command) { return $command.Source }
	$package = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Directory -Filter "Genymobile.scrcpy*" -ErrorAction SilentlyContinue |
		Get-ChildItem -Recurse -Filter scrcpy.exe -ErrorAction SilentlyContinue |
		Select-Object -First 1
	if ($package) { return $package.FullName }
	return $null
}

<#
.SYNOPSIS
	Returns the headset display size as [width, height], read with adb shell wm size.
#>
function Get-DisplaySize {
	param([string]$Target)
	$output = adb -s $Target shell wm size | Out-String
	if ($output -match "(\d+)x(\d+)") { return @([int]$Matches[1], [int]$Matches[2]) }
	return $null
}

$scrcpy = Find-Scrcpy
if (-not $scrcpy) {
	Write-Error "scrcpy not found: install it with winget install Genymobile.scrcpy"
	exit 1
}

$connected = adb devices | Select-String -SimpleMatch "$target`tdevice"
if (-not $connected) {
	Write-Error "$target is not connected: run scripts/adb-connect.ps1 first"
	exit 1
}

$arguments = @(
	"--serial=$target",
	"--no-control",
	"--no-audio",
	"--max-size=$MaxSize",
	"--video-bit-rate=$BitRate",
	"--window-title=Headset ( $Eye )"
)

if ($Eye -ne "both") {
	$size = Get-DisplaySize -Target $target
	if (-not $size) {
		Write-Error "Could not read the headset display size"
		exit 1
	}
	$eyeWidth = [int]($size[0] / 2)
	$x = if ($Eye -eq "left") { 0 } else { $eyeWidth }
	$arguments += "--crop=${eyeWidth}:$($size[1]):${x}:0"
}

if ($Record) { $arguments += "--record=$Record" }

# same adb as this shell: see DESCRIPTION
$env:ADB = (Get-Command adb).Source

Write-Host "Mirroring $target ( $Eye ) with $scrcpy"
& $scrcpy @arguments
