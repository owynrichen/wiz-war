<#
.SYNOPSIS
  Installs the Wiz-War MusicGen ComfyUI custom node (wiz-war-nzy.3) into ComfyUI\custom_nodes\wizwar_musicgen.

.DESCRIPTION
  Copies the wizwar_musicgen folder (next to this script, or tools\comfyui\wizwar_musicgen in the repo) into
  <ComfyUI>\custom_nodes. It needs transformers, accelerate and scipy in ComfyUI's Python (install-musicgen.ps1 does
  that) and models in <models>\musicgen\<name>. Restart ComfyUI afterwards.

.PARAMETER ComfyUI
  The ComfyUI folder (the one containing custom_nodes and main.py), e.g. D:\ComfyUI_windows_portable\ComfyUI.

.PARAMETER Source
  The wizwar_musicgen folder to copy. Default: found next to this script or in ..\tools\comfyui.

.EXAMPLE
  .\install-musicgen-node.ps1 -ComfyUI 'D:\ComfyUI_windows_portable\ComfyUI'
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ComfyUI,
  [string]$Source
)
$ErrorActionPreference = 'Stop'

if (-not $Source) {
  $candidates = @(
    (Join-Path $PSScriptRoot 'wizwar_musicgen'),
    (Join-Path $PSScriptRoot 'comfyui\wizwar_musicgen')
  )
  $Source = $candidates | Where-Object { Test-Path (Join-Path $_ 'nodes.py') } | Select-Object -First 1
  if (-not $Source) { throw "Can't find wizwar_musicgen next to this script; pass -Source." }
}
$customNodes = Join-Path $ComfyUI 'custom_nodes'
if (-not (Test-Path $customNodes)) { throw "$customNodes not found; -ComfyUI must be the folder that contains custom_nodes." }

$dest = Join-Path $customNodes 'wizwar_musicgen'
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
Copy-Item -Recurse $Source $dest
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $dest 'tests'), (Join-Path $dest '__pycache__')
Write-Host "Installed $dest"

$models = Join-Path $ComfyUI 'models\musicgen'
if (-not (Test-Path $models)) {
  Write-Warning "$models doesn't exist. If your models live elsewhere (e.g. D:\comfyui-models\musicgen), add 'musicgen: musicgen/' under that base in extra_model_paths.yaml, or set WIZWAR_MUSICGEN_DIR."
}
Write-Host ''
Write-Host 'Restart ComfyUI to load the node (MusicGen Loader / Generate / Unload under audio/musicgen).' -ForegroundColor Yellow
