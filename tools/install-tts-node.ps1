<#
.SYNOPSIS
  Installs the Wiz-War TTS ComfyUI custom node (wiz-war-nzy.4) into <ComfyUI>\custom_nodes\wizwar_tts.

.DESCRIPTION
  Copies the wizwar_tts folder (next to this script, or tools\comfyui\wizwar_tts in the repo) into custom_nodes. It
  installs nothing into ComfyUI's Python: the node only needs numpy and torch, which ComfyUI has, and runs the models
  in the venvs made by install-tts.ps1. The node finds <models>\tts beside the model folders ComfyUI already knows
  (ComfyUI Desktop registers D:\comfyui-models), or set WIZWAR_TTS_DIR. Restart ComfyUI afterwards.

.PARAMETER ComfyUI
  The ComfyUI base folder that contains custom_nodes (for ComfyUI Desktop, the base path chosen at setup, e.g.
  C:\Users\<you>\Documents\ComfyUI).

.PARAMETER Source
  The wizwar_tts folder to copy. Default: found next to this script or in .\comfyui.

.EXAMPLE
  .\install-tts-node.ps1 -ComfyUI "$env:USERPROFILE\Documents\ComfyUI"
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ComfyUI,
  [string]$Source
)
$ErrorActionPreference = 'Stop'

if (-not $Source) {
  $Source = @((Join-Path $PSScriptRoot 'wizwar_tts'), (Join-Path $PSScriptRoot 'comfyui\wizwar_tts')) |
    Where-Object { Test-Path (Join-Path $_ 'nodes.py') } | Select-Object -First 1
  if (-not $Source) { throw "Can't find wizwar_tts next to this script; pass -Source." }
}
$customNodes = Join-Path $ComfyUI 'custom_nodes'
if (-not (Test-Path $customNodes)) { throw "$customNodes not found; -ComfyUI must be the folder that contains custom_nodes." }

$dest = Join-Path $customNodes 'wizwar_tts'
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
Copy-Item -Recurse $Source $dest
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $dest 'tests'), (Join-Path $dest '__pycache__')
Write-Host "Installed $dest"
Write-Host ''
Write-Host 'Restart ComfyUI to load the nodes (category audio/tts).' -ForegroundColor Yellow
