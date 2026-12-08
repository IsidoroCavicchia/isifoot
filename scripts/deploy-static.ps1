# Copie le client (statique) vers un serveur web, en pointant vers le serveur Node WebSocket.
param(
  [Parameter(Mandatory)] [string] $Target,
  [string] $WsUrl = "ws://$($env:COMPUTERNAME):3000/ws"
)

$root = Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Force -Path $Target | Out-Null

Copy-Item "$root\client\*" $Target -Recurse -Force
Copy-Item "$root\shared" $Target -Recurse -Force
Set-Content "$Target\js\config.js" "export const WS_URL = '$WsUrl';" -Encoding UTF8

Write-Host "Déployé dans $Target (WebSocket : $WsUrl)"
