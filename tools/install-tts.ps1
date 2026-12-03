<#
.SYNOPSIS
  Sets up text-to-speech for the art PC (wiz-war-nzy.4): isolated Python venvs, Chatterbox, Parler-TTS and Whisper.

.DESCRIPTION
  Nothing is installed into ComfyUI's own Python. Chatterbox pins torch 2.6 and transformers 5.2, Parler-TTS pins
  transformers 4.46.1, and Kokoro needs Python < 3.13, so each gets its own Python 3.11 venv made with uv, with
  torch 2.6.0 for CUDA 12.4 (runs on the RTX 2070). The wizwar_tts ComfyUI node runs them as worker processes from
  inside ComfyUI's queue (docs/architecture/audio-voice.md).

  Layout under <Base>\tts:
      chatterbox\              ResembleAI/chatterbox (MIT)              ~3 GB
      parler-tts-mini-v1.1\    parler-tts/parler-tts-mini-v1.1 (Apache)  ~3.5 GB
      whisper-base.en\         openai/whisper-base.en (MIT), word timings for lip sync  ~0.3 GB
      voices\                  reference clips for cloning (put .wav files here)
      envs\chatterbox\         venv: chatterbox-tts 0.1.7 (also runs Whisper)
      envs\parler\             venv: parler-tts 0.2.3

  Re-running is safe: existing venvs and models are kept unless you pass -Force. The smoke test uses the GPU, so it
  refuses to run while ComfyUI's queue is busy.

.PARAMETER Base
  ComfyUI's models folder. Default D:\comfyui-models.

.PARAMETER Engines
  Which to set up: chatterbox, parler, whisper. Default: all three.

.PARAMETER ParlerModel
  parler-tts-mini-v1.1 (default, 880M) or parler-tts-large-v1 (2.3B, better voices, tighter on 8 GB).

.PARAMETER ComfyUrl
  ComfyUI, for the idle-queue check before the smoke test. Default http://127.0.0.1:8188.

.PARAMETER SkipSmoke
  Don't run the GPU smoke test.

.PARAMETER Force
  Rebuild venvs and download models again.

.EXAMPLE
  .\install-tts.ps1
.EXAMPLE
  .\install-tts.ps1 -Engines parler -ParlerModel parler-tts-large-v1
#>
[CmdletBinding()]
param(
  [string]$Base = 'D:\comfyui-models',
  [ValidateSet('chatterbox', 'parler', 'whisper')][string[]]$Engines = @('chatterbox', 'parler', 'whisper'),
  [ValidateSet('parler-tts-mini-v1.1', 'parler-tts-large-v1')][string]$ParlerModel = 'parler-tts-mini-v1.1',
  [string]$ComfyUrl = 'http://127.0.0.1:8188',
  [switch]$SkipSmoke,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# Run a native command and capture stdout+stderr as text. Windows PowerShell 5.1 turns redirected stderr lines into
# errors, which $ErrorActionPreference = 'Stop' makes fatal (pip and uv print warnings and progress there); the exit
# code, not stderr, decides success.
function Invoke-Native([scriptblock]$cmd) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $cmd 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
}
function Invoke-Checked([string]$what, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)." }
}

$TorchIndex = 'https://download.pytorch.org/whl/cu124'
$TorchPins = @('torch==2.6.0+cu124', 'torchaudio==2.6.0+cu124')

if (-not (Test-Path $Base)) { throw "Base folder not found: $Base" }
$tts = Join-Path $Base 'tts'
$envs = Join-Path $tts 'envs'
New-Item -ItemType Directory -Force -Path $tts, $envs, (Join-Path $tts 'voices') | Out-Null
Write-Step "TTS folder: $tts"

# --- uv (makes the venvs and fetches Python 3.11 itself) ---------------------------------------------------------
$uv = (Get-Command uv -ErrorAction SilentlyContinue).Source
if (-not $uv) {
  $cand = Join-Path $env:USERPROFILE '.local\bin\uv.exe'
  if (-not (Test-Path $cand)) {
    Write-Step 'Installing uv (https://astral.sh/uv) for this user'
    powershell -NoProfile -ExecutionPolicy Bypass -Command 'irm https://astral.sh/uv/install.ps1 | iex'
  }
  if (-not (Test-Path $cand)) { throw 'uv install failed; install it from https://docs.astral.sh/uv/ and re-run.' }
  $uv = $cand
}
Write-Step "Using $uv"

function New-Env([string]$name, [string[]]$packages) {
  $dir = Join-Path $envs $name
  $py = Join-Path $dir 'Scripts\python.exe'
  if ((Test-Path $py) -and -not $Force) {
    Write-Step "venv $name exists, skipping (use -Force to rebuild)"
    return $py
  }
  if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
  Write-Step "Creating venv $name (Python 3.11)"
  Invoke-Checked 'uv venv' { & $uv venv --python 3.11 $dir }
  Write-Step "Installing into ${name}: $($packages -join ' ')"
  Invoke-Checked 'uv pip install' {
    & $uv pip install --python $py --extra-index-url $TorchIndex --index-strategy unsafe-best-match @TorchPins @packages
  }
  $check = & $py -c "import torch; print(torch.__version__, torch.cuda.is_available())"
  Write-Host "    torch / cuda: $check"
  if ($check -notmatch 'True') { Write-Warning "CUDA is not available in the $name venv; it would run on the CPU." }
  return $py
}

$want = @{}
foreach ($e in $Engines) { $want[$e] = $true }
$pyCb = $null; $pyParler = $null
if ($want.chatterbox -or $want.whisper) {
  $pyCb = New-Env 'chatterbox' @('chatterbox-tts==0.1.7', 'soundfile', 'huggingface_hub[cli]')
}
if ($want.parler) {
  $pyParler = New-Env 'parler' @('parler-tts==0.2.3', 'soundfile', 'huggingface_hub[cli]')
}

# --- models ------------------------------------------------------------------------------------------------------
function Get-Model([string]$py, [string]$repo, [string]$name, [string]$marker, [string[]]$extra) {
  $dest = Join-Path $tts $name
  if ((Test-Path (Join-Path $dest $marker)) -and -not $Force) {
    Write-Step "Model $name exists, skipping"
    return
  }
  $hf = Join-Path (Split-Path $py) 'hf.exe'
  if (-not (Test-Path $hf)) { $hf = Join-Path (Split-Path $py) 'huggingface-cli.exe' }
  Write-Step "Downloading $repo -> $dest"
  Invoke-Checked "download $repo" { & $hf download $repo @extra --local-dir $dest }
  if (-not (Test-Path (Join-Path $dest $marker))) { throw "Downloaded folder looks incomplete: $dest" }
  $gb = [math]::Round(((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum) / 1GB, 2)
  Write-Step "Installed $dest ($gb GB)"
}

if ($want.chatterbox) {
  Get-Model $pyCb 'ResembleAI/chatterbox' 'chatterbox' 't3_cfg.safetensors' @(
    've.safetensors', 't3_cfg.safetensors', 's3gen.safetensors', 'tokenizer.json', 'conds.pt')
}
if ($want.whisper) {
  Get-Model $pyCb 'openai/whisper-base.en' 'whisper-base.en' 'config.json' @(
    '--exclude', '*.h5', '--exclude', '*.msgpack', '--exclude', 'pytorch_model.bin')
}
if ($want.parler) {
  Get-Model $pyParler "parler-tts/$ParlerModel" $ParlerModel 'config.json' @('--exclude', '*.bin')
}

# --- smoke test (GPU) --------------------------------------------------------------------------------------------
if ($SkipSmoke) { Write-Host 'Skipping the smoke test.'; return }
try {
  $q = Invoke-RestMethod "$ComfyUrl/queue" -TimeoutSec 5
  if ($q.queue_running.Count -or $q.queue_pending.Count) {
    throw "ComfyUI's queue is busy; re-run when it is idle (or with -SkipSmoke)."
  }
} catch [System.Net.WebException] {
  Write-Host "    (ComfyUI not reachable at $ComfyUrl; assuming the GPU is free)"
}
$worker = @((Join-Path $PSScriptRoot 'wizwar_tts\worker.py'), (Join-Path $PSScriptRoot 'comfyui\wizwar_tts\worker.py')) |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $worker) { throw "Can't find wizwar_tts\worker.py next to this script for the smoke test (or use -SkipSmoke)." }

function Test-Worker([string]$py, [hashtable[]]$requests) {
  $lines = ($requests | ForEach-Object { $_ | ConvertTo-Json -Compress }) -join "`n"
  $out = Invoke-Native { $lines | & $py -u $worker }
  $replies = $out | Where-Object { $_ -like '@@WIZWAR@@ *' } | ForEach-Object { $_.Substring(11) | ConvertFrom-Json }
  foreach ($r in $replies) {
    if (-not $r.ok) { throw "Smoke test failed: $($r.error)" }
    Write-Host "    ok: $($r | ConvertTo-Json -Compress -Depth 4)"
  }
  if ($replies.Count -ne $requests.Count) { throw 'Smoke test: the worker stopped early; run it by hand to see the error.' }
}

$tmp = [IO.Path]::GetTempPath()
$wav = Join-Path $tmp 'wizwar-tts-smoke.wav'
if ($want.chatterbox) {
  Write-Step 'Smoke test: Chatterbox says a line (default voice)'
  $reqs = @(@{ op = 'speak'; model_dir = (Join-Path $tts 'chatterbox'); text = 'Welcome, apprentice!'; seed = 1; out = $wav })
  if ($want.whisper) {
    $reqs += @{ op = 'align'; model_dir = (Join-Path $tts 'whisper-base.en'); wav = $wav; text = 'Welcome, apprentice!' }
  }
  Test-Worker $pyCb $reqs
}
if ($want.parler) {
  Write-Step "Smoke test: $ParlerModel designs a voice"
  Test-Worker $pyParler @(@{ op = 'design'; model_dir = (Join-Path $tts $ParlerModel); seed = 1; out = $wav
      description = 'An old man with a warm, deep voice speaks slowly.'; text = 'Hello there.' })
}
Remove-Item $wav -ErrorAction SilentlyContinue

Write-Host ''
Write-Host "Done. TTS is installed in $tts. Next: install-tts-node.ps1, then restart ComfyUI." -ForegroundColor Green
