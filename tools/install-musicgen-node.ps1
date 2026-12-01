<#
.SYNOPSIS
  Installs the Wiz-War MusicGen ComfyUI custom node (wiz-war-nzy.3) into ComfyUI\custom_nodes\wizwar_musicgen.

.DESCRIPTION
  Copies the wizwar_musicgen folder (next to this script, or tools\comfyui\wizwar_musicgen in the repo) into
  <ComfyUI>\custom_nodes. It needs transformers, accelerate and scipy in ComfyUI's Python (install-musicgen.ps1 does
  that) and models in <models>\musicgen\<name>. Restart ComfyUI afterwards.

.PARAMETER ComfyUI
  The ComfyUI folder (the one containing custom_nodes and main.py), e.g. D:\ComfyUI_windows_portable\ComfyUI.

.PARAMETER ModelsDir
  ComfyUI's models folder, where install-musicgen.ps1 put the models in <ModelsDir>\musicgen. Default
  D:\comfyui-models. If that isn't <ComfyUI>\models, the installer registers <ModelsDir>\musicgen in ComfyUI's
  extra_model_paths.yaml (a 'wizwar_musicgen' block) so the node finds it.

.PARAMETER Source
  The wizwar_musicgen folder to copy. Default: found next to this script or in ..\tools\comfyui.

.EXAMPLE
  .\install-musicgen-node.ps1 -ComfyUI 'D:\ComfyUI_windows_portable\ComfyUI'
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ComfyUI,
  [string]$ModelsDir = 'D:\comfyui-models',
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

$musicgen = Join-Path $ModelsDir 'musicgen'
if (-not (Test-Path $musicgen)) {
  Write-Warning "$musicgen doesn't exist yet. Run install-musicgen.ps1 -Base '$ModelsDir' to download the models."
}
$builtIn = Join-Path $ComfyUI 'models'
$samePlace = (Test-Path $builtIn) -and ((Resolve-Path $builtIn).Path.TrimEnd('\') -ieq [IO.Path]::GetFullPath($ModelsDir).TrimEnd('\'))
if (-not $samePlace) {
  # point ComfyUI at <ModelsDir>\musicgen: a block of its own in extra_model_paths.yaml (ComfyUI reads every block)
  $yaml = Join-Path $ComfyUI 'extra_model_paths.yaml'
  $text = if (Test-Path $yaml) { Get-Content -Raw $yaml } else { '' }
  if ($text -match '(?m)^\s*musicgen\s*:') {
    Write-Host "extra_model_paths.yaml already has a musicgen entry; leaving it as it is."
  } else {
    $base = ($ModelsDir -replace '\\', '/').TrimEnd('/') + '/'
    $block = @"

# added by install-musicgen-node.ps1 (Wiz-War): MusicGen models for the wizwar_musicgen node
wizwar_musicgen:
  base_path: $base
  musicgen: musicgen/
"@
    if (Test-Path $yaml) { Copy-Item $yaml "$yaml.bak" -Force }
    Add-Content -Path $yaml -Value $block -Encoding UTF8
    Write-Host "Registered $musicgen in $yaml (backup: extra_model_paths.yaml.bak)"
  }
}
Write-Host ''
Write-Host 'Restart ComfyUI to load the node (MusicGen Loader / Generate / Unload under audio/musicgen).' -ForegroundColor Yellow
