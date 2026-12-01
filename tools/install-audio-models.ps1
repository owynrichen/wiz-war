<#
.SYNOPSIS
  Downloads the Stable Audio Open models for ComfyUI on the art PC (wiz-war-nzy.2) and puts them where ComfyUI
  looks for them:
    checkpoints\stable-audio-open-1.0.safetensors   (stabilityai/stable-audio-open-1.0, gated)
    text_encoders\t5-base.safetensors                (google-t5/t5-base)

.DESCRIPTION
  Uses the Hugging Face CLI (`hf`, or the older `huggingface-cli`). Installs huggingface_hub with pip if neither is
  found. Stable Audio Open is gated: accept its licence first at
  https://huggingface.co/stabilityai/stable-audio-open-1.0 while signed in, then run this script; it asks you to log
  in (paste a read token from https://huggingface.co/settings/tokens) if you aren't already.

  Re-running is safe: files that are already in place are skipped unless you pass -Force.

.PARAMETER Base
  Where ComfyUI's models live. Either the models folder itself (containing checkpoints\, text_encoders\ ...) or a
  folder that contains a models\ folder. Default D:\comfyui-models.

.PARAMETER Small
  Also download Stable Audio Open Small (faster drafts) as checkpoints\stable-audio-open-small.safetensors.

.PARAMETER Force
  Download again even if the files exist.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install-audio-models.ps1
.EXAMPLE
  .\install-audio-models.ps1 -Base 'D:\comfyui-models' -Small
#>
[CmdletBinding()]
param(
  [string]$Base = 'D:\comfyui-models',
  [switch]$Small,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# --- where the models go -----------------------------------------------------------------------------------------
if (-not (Test-Path $Base)) { throw "Base folder not found: $Base" }
$models = if (Test-Path (Join-Path $Base 'models')) { Join-Path $Base 'models' } else { $Base }
$checkpoints = Join-Path $models 'checkpoints'
$textEncoders = Join-Path $models 'text_encoders'
New-Item -ItemType Directory -Force -Path $checkpoints, $textEncoders | Out-Null
Write-Step "ComfyUI models folder: $models"

# --- the Hugging Face CLI ----------------------------------------------------------------------------------------
function Get-HfCli {
  foreach ($name in 'hf', 'huggingface-cli') {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
  }
  return $null
}

$hf = Get-HfCli
if (-not $hf) {
  Write-Step 'Hugging Face CLI not found; installing huggingface_hub with pip'
  $py = Get-Command python -ErrorAction SilentlyContinue
  if (-not $py) { $py = Get-Command py -ErrorAction SilentlyContinue }
  if (-not $py) { throw 'Python is not on PATH. Install Python 3 (or use the one bundled with ComfyUI) and re-run.' }
  & $py.Source -m pip install --upgrade 'huggingface_hub[cli]'
  $hf = Get-HfCli
  if (-not $hf) { throw 'Installed huggingface_hub but the CLI is still not on PATH. Open a new terminal and re-run.' }
}
$isNewCli = (Split-Path $hf -Leaf) -like 'hf*'
Write-Step "Using $hf"

# --- log in (needed for the gated Stable Audio repo) --------------------------------------------------------------
$whoArgs = if ($isNewCli) { @('auth', 'whoami') } else { @('whoami') }
& $hf @whoArgs 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Step 'Not logged in to Hugging Face. Paste a read token from https://huggingface.co/settings/tokens'
  $loginArgs = if ($isNewCli) { @('auth', 'login') } else { @('login') }
  & $hf @loginArgs
  if ($LASTEXITCODE -ne 0) { throw 'Hugging Face login failed.' }
}

# --- download one file and put it in place under a new name ------------------------------------------------------
$staging = Join-Path ([IO.Path]::GetTempPath()) 'wizwar-hf-staging'
New-Item -ItemType Directory -Force -Path $staging | Out-Null

function Install-Model {
  param([string]$Repo, [string]$File, [string]$Dest)
  if ((Test-Path $Dest) -and -not $Force) {
    Write-Step "Already there, skipping: $Dest"
    return
  }
  Write-Step "Downloading $Repo/$File"
  $dir = Join-Path $staging ($Repo -replace '/', '__')
  & $hf download $Repo $File --local-dir $dir
  if ($LASTEXITCODE -ne 0) {
    if ($Repo -eq 'stabilityai/stable-audio-open-1.0' -or $Repo -eq 'stabilityai/stable-audio-open-small') {
      throw "Download of $Repo failed. Make sure you accepted the licence at https://huggingface.co/$Repo while signed in as the same account."
    }
    throw "Download of $Repo/$File failed."
  }
  $src = Join-Path $dir $File
  if (-not (Test-Path $src)) { throw "Downloaded file not found: $src" }
  Move-Item -Force $src $Dest
  $mb = [math]::Round((Get-Item $Dest).Length / 1MB)
  Write-Step "Installed $Dest ($mb MB)"
}

Install-Model -Repo 'stabilityai/stable-audio-open-1.0' -File 'model.safetensors' `
  -Dest (Join-Path $checkpoints 'stable-audio-open-1.0.safetensors')
Install-Model -Repo 'google-t5/t5-base' -File 'model.safetensors' `
  -Dest (Join-Path $textEncoders 't5-base.safetensors')
if ($Small) {
  Install-Model -Repo 'stabilityai/stable-audio-open-small' -File 'model.safetensors' `
    -Dest (Join-Path $checkpoints 'stable-audio-open-small.safetensors')
}

Remove-Item -Recurse -Force $staging -ErrorAction SilentlyContinue

Write-Host ''
Write-Host 'Done. Restart ComfyUI so it picks up the new models.' -ForegroundColor Green
Write-Host 'In ComfyUI: load the checkpoint stable-audio-open-1.0.safetensors, and the text encoder t5-base.safetensors with type "stable_audio".'
