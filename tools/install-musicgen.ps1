<#
.SYNOPSIS
  Downloads MusicGen models for the art PC (wiz-war-nzy.3) and installs the Python packages to run them.

.DESCRIPTION
  Models come from Hugging Face (facebook/musicgen-*, CC-BY-NC 4.0, not gated) and are saved as full model folders
  under <Base>\musicgen\<name>, so they load offline with transformers:
      MusicgenForConditionalGeneration.from_pretrained('D:\comfyui-models\musicgen\musicgen-stereo-medium')

  Python packages (transformers, accelerate, scipy) go into the Python you pass with -Python. Point it at ComfyUI's
  own Python (it already has PyTorch with CUDA), e.g. ComfyUI portable's python_embeded\python.exe, so a ComfyUI
  custom node can use MusicGen later. Without -Python it uses the python on PATH.

  Re-running is safe: models already downloaded are skipped unless you pass -Force.

.PARAMETER Base
  Where ComfyUI's models live (a models folder, or a folder containing models\). Default D:\comfyui-models.

.PARAMETER Models
  Which models to fetch. Default: musicgen-stereo-medium (the best fit for an 8 GB card).
  Others: musicgen-small, musicgen-medium, musicgen-melody, musicgen-stereo-small, musicgen-stereo-melody.

.PARAMETER Python
  Path to the python.exe to install the packages into (ideally ComfyUI's). Default: python on PATH.

.PARAMETER SkipPip
  Don't install Python packages, only download models.

.PARAMETER Force
  Download again even if a model folder exists.

.EXAMPLE
  .\install-musicgen.ps1 -Python 'D:\ComfyUI_windows_portable\python_embeded\python.exe'
.EXAMPLE
  .\install-musicgen.ps1 -Models musicgen-stereo-medium,musicgen-melody
#>
[CmdletBinding()]
param(
  [string]$Base = 'D:\comfyui-models',
  [string[]]$Models = @('musicgen-stereo-medium'),
  [string]$Python,
  [switch]$SkipPip,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

function Write-Step($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

$known = 'musicgen-small', 'musicgen-medium', 'musicgen-melody', 'musicgen-large',
  'musicgen-stereo-small', 'musicgen-stereo-medium', 'musicgen-stereo-melody', 'musicgen-stereo-large'
foreach ($m in $Models) {
  if ($known -notcontains $m) { throw "Unknown model '$m'. Choose from: $($known -join ', ')" }
  if ($m -like '*large') { Write-Warning "$m (3.3B) is unlikely to fit in 8 GB of VRAM." }
}

# --- where the models go -----------------------------------------------------------------------------------------
if (-not (Test-Path $Base)) { throw "Base folder not found: $Base" }
$modelsDir = if (Test-Path (Join-Path $Base 'models')) { Join-Path $Base 'models' } else { $Base }
$musicgenDir = Join-Path $modelsDir 'musicgen'
New-Item -ItemType Directory -Force -Path $musicgenDir | Out-Null
Write-Step "MusicGen models folder: $musicgenDir"

# --- Python and packages -----------------------------------------------------------------------------------------
if (-not $Python) {
  $cmd = Get-Command python -ErrorAction SilentlyContinue
  if (-not $cmd) { $cmd = Get-Command py -ErrorAction SilentlyContinue }
  if (-not $cmd) { throw 'No python on PATH. Pass -Python with the path to ComfyUI''s python.exe.' }
  $Python = $cmd.Source
}
if (-not (Test-Path $Python)) { throw "Python not found: $Python" }
Write-Step "Using Python: $Python"

if (-not $SkipPip) {
  Write-Step 'Installing transformers, accelerate, scipy and the Hugging Face CLI'
  & $Python -m pip install --upgrade transformers accelerate scipy 'huggingface_hub[cli]'
  if ($LASTEXITCODE -ne 0) { throw 'pip install failed.' }
}

Write-Step 'Checking PyTorch and CUDA'
$check = & $Python -c "import torch; print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else '-')"
if ($LASTEXITCODE -ne 0) {
  throw 'PyTorch is not installed in this Python. Use ComfyUI''s python.exe (-Python), which already has it.'
}
Write-Host "    torch / cuda / gpu: $check"
if ($check -notmatch 'True') { Write-Warning 'CUDA is not available to this Python; MusicGen would run on the CPU (very slow).' }

# --- the Hugging Face CLI ----------------------------------------------------------------------------------------
$hf = $null
foreach ($name in 'hf', 'huggingface-cli') {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if ($c) { $hf = $c.Source; break }
}
$pyDir = Split-Path $Python
foreach ($cand in (Join-Path $pyDir 'Scripts\hf.exe'), (Join-Path $pyDir 'Scripts\huggingface-cli.exe')) {
  if (-not $hf -and (Test-Path $cand)) { $hf = $cand }
}
if (-not $hf) { throw 'Hugging Face CLI not found. Re-run without -SkipPip, or install huggingface_hub[cli].' }
Write-Step "Using $hf"

# --- download each model as a whole folder ------------------------------------------------------------------------
foreach ($m in $Models) {
  $dest = Join-Path $musicgenDir $m
  if ((Test-Path (Join-Path $dest 'config.json')) -and -not $Force) {
    Write-Step "Already there, skipping: $dest"
    continue
  }
  Write-Step "Downloading facebook/$m (several GB; this can take a while)"
  & $hf download "facebook/$m" --local-dir $dest
  if ($LASTEXITCODE -ne 0) { throw "Download of facebook/$m failed." }
  if (-not (Test-Path (Join-Path $dest 'config.json'))) { throw "Downloaded folder looks incomplete: $dest" }
  $gb = [math]::Round(((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum) / 1GB, 2)
  Write-Step "Installed $dest ($gb GB)"
}

# --- smoke test: load the first model and make one second of audio ---------------------------------------------------
$first = Join-Path $musicgenDir $Models[0]
Write-Step "Smoke test: loading $($Models[0]) and generating 1 second of audio"
$test = @"
import torch, sys
from transformers import AutoProcessor, MusicgenForConditionalGeneration
path = sys.argv[1]
dev = 'cuda' if torch.cuda.is_available() else 'cpu'
dtype = torch.float16 if dev == 'cuda' else torch.float32
proc = AutoProcessor.from_pretrained(path)
model = MusicgenForConditionalGeneration.from_pretrained(path, torch_dtype=dtype).to(dev)
inputs = proc(text=['gentle fantasy harp'], padding=True, return_tensors='pt').to(dev)
out = model.generate(**inputs, max_new_tokens=50)
print('ok', tuple(out.shape), 'sample rate', model.config.audio_encoder.sampling_rate)
"@
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'wizwar-musicgen-test.py'
Set-Content -Path $tmp -Value $test -Encoding UTF8
& $Python $tmp $first
$ok = $LASTEXITCODE -eq 0
Remove-Item $tmp -ErrorAction SilentlyContinue
if (-not $ok) { throw 'The smoke test failed; see the error above.' }

Write-Host ''
Write-Host 'Done. MusicGen is installed and generates audio.' -ForegroundColor Green
Write-Host "Models: $musicgenDir"
