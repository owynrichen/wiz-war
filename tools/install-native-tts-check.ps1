<#
.SYNOPSIS
  Read-only check of native (in ComfyUI's own Python) TTS nodes for the art PC (wiz-war-nzy.4).

.DESCRIPTION
  1. Snapshots ComfyUI Desktop's venv: `pip freeze` (or `uv pip freeze`) into
     %USERPROFILE%\wizwar-pip-snapshots\<timestamp>.txt, plus the torch / torchaudio / transformers / numpy /
     onnxruntime versions.
  2. For each candidate node, downloads its current requirements file from GitHub and asks the resolver what it
     WOULD do: `python -m pip install --dry-run --report` (or `uv pip install --dry-run` when the venv has no pip).
     Nothing is installed. Each candidate gets GREEN (only new packages), AMBER (upgrades of non-critical
     packages) or RED (anything that changes torch, torchaudio, torchvision, numpy, transformers, onnxruntime, av,
     or a downgrade, or the resolver fails).
  3. -Verify <snapshot>: after an install, compares the venv with a snapshot and lists what changed.

  Rollback after an install that went wrong (ComfyUI closed):
      uv pip sync --python <venv python> <snapshot.txt> --extra-index-url https://download.pytorch.org/whl/cu130
  (or `python -m pip install --no-deps --force-reinstall <pkg>==<old>` for each changed package from -Verify).

.PARAMETER Python
  The Desktop venv's python.exe. Default: found from ComfyUI's /system_stats argv, or <Documents>\ComfyUI\.venv.

.PARAMETER Candidates
  Which nodes to check (default: all): wm-chatterbox, qwen3-tts, supertonic3, kokoro-onnx, vibevoice, zonos2,
  scenema, tts-audio-suite.

.PARAMETER Verify
  A snapshot file to compare the venv against (after installing something).

.EXAMPLE
  .\install-native-tts-check.ps1
.EXAMPLE
  .\install-native-tts-check.ps1 -Candidates wm-chatterbox
.EXAMPLE
  .\install-native-tts-check.ps1 -Verify "$env:USERPROFILE\wizwar-pip-snapshots\20261203-101500.txt"
#>
[CmdletBinding()]
param(
  [string]$Python,
  [string[]]$Candidates,
  [string]$Verify,
  [string]$ComfyUrl = 'http://127.0.0.1:8188'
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

# requirement files as the ComfyUI Manager would install them (requirements.txt; extra lines in `add`)
$All = [ordered]@{
  'wm-chatterbox'   = @{ repo = 'wildminder/ComfyUI-Chatterbox'; add = @('soundfile') }
  'qwen3-tts'       = @{ repo = 'flybirdxx/ComfyUI-Qwen-TTS' }
  'supertonic3'     = @{ repo = 'Anonymzx/ComfyUI-Supertonic3TTS' }
  'kokoro-onnx'     = @{ repo = $null; add = @('kokoro-onnx', 'onnxruntime', 'numpy') }
  'vibevoice'       = @{ repo = 'wildminder/ComfyUI-VibeVoice' }
  'zonos2'          = @{ repo = $null; add = @('accelerate', 'huggingface-hub', 'safetensors', 'tqdm') }
  'scenema'         = @{ repo = 'Scenema/ComfyUI-ScenemaAudio' }
  'tts-audio-suite' = @{ repo = 'diodiogod/TTS-Audio-Suite'; note = 'requirements.txt only; its install.py adds ~30 more packages with --no-deps' }
}
$Critical = 'torch', 'torchaudio', 'torchvision', 'numpy', 'transformers', 'tokenizers', 'onnxruntime', 'onnxruntime-gpu', 'av', 'safetensors', 'comfy-aimdo', 'comfy-kitchen'

# --- find the Desktop venv python --------------------------------------------------------------------------------
if (-not $Python) {
  try {
    $stats = Invoke-RestMethod "$ComfyUrl/system_stats" -TimeoutSec 5
    $exe = $stats.system.python_executable
    if (-not $exe) { $exe = ($stats.system.argv | Where-Object { $_ -like '*python*.exe' } | Select-Object -First 1) }
    if ($exe -and (Test-Path $exe)) { $Python = $exe }
  } catch { }
}
if (-not $Python) {
  $cand = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ComfyUI\.venv\Scripts\python.exe'
  if (Test-Path $cand) { $Python = $cand }
}
if (-not $Python -or -not (Test-Path $Python)) { throw 'ComfyUI Desktop venv python.exe not found; pass -Python.' }
Write-Step "ComfyUI Python: $Python"

$hasPip = $true
Invoke-Native { & $Python -m pip --version } | Out-Null
if ($LASTEXITCODE -ne 0) { $hasPip = $false }
$uv = (Get-Command uv -ErrorAction SilentlyContinue).Source
if (-not $uv) {
  # ComfyUI Desktop ships its own uv next to its resources
  $uv = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs\ComfyUI", "$env:ProgramFiles\ComfyUI" -Recurse -Filter uv.exe -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
}
if (-not $hasPip -and -not $uv) { throw 'The venv has no pip and uv was not found; install uv (https://docs.astral.sh/uv/) or pass a python with pip.' }
Write-Host "    resolver: $(if ($hasPip) { 'pip' } else { "uv ($uv)" })"

function Get-Freeze {
  $lines = if ($hasPip) { & $Python -m pip freeze --all } else { & $uv pip freeze --python $Python }
  $map = @{}
  foreach ($l in $lines) {
    if ($l -match '^([A-Za-z0-9_.\-]+)==(.+)$') { $map[$Matches[1].ToLower().Replace('_', '-')] = $Matches[2] }
    elseif ($l -match '^([A-Za-z0-9_.\-]+) @ ') { $map[$Matches[1].ToLower().Replace('_', '-')] = $l }
  }
  return @{ lines = $lines; map = $map }
}

function Compare-Version($a, $b) {
  try { return ([version](($a -split '[+a-z]')[0])).CompareTo([version](($b -split '[+a-z]')[0])) } catch { return [string]::Compare($a, $b) }
}

# --- verify mode ---------------------------------------------------------------------------------------------------
if ($Verify) {
  $old = @{}
  foreach ($l in Get-Content $Verify) { if ($l -match '^([A-Za-z0-9_.\-]+)==(.+)$') { $old[$Matches[1].ToLower().Replace('_', '-')] = $Matches[2] } }
  $now = (Get-Freeze).map
  $changed = 0
  foreach ($k in ($old.Keys + $now.Keys | Sort-Object -Unique)) {
    if ($old[$k] -ne $now[$k]) {
      $changed++
      $tag = if ($Critical -contains $k) { ' CRITICAL' } else { '' }
      Write-Host ("  {0,-32} {1,-24} -> {2}{3}" -f $k, $old[$k], $now[$k], $tag) -ForegroundColor $(if ($tag) { 'Red' } else { 'Yellow' })
    }
  }
  if (-not $changed) { Write-Host 'No package changed.' -ForegroundColor Green }
  & $Python -c "import torch; print('torch', torch.__version__, 'cuda', torch.cuda.is_available())"
  return
}

# --- snapshot ------------------------------------------------------------------------------------------------------
$snapDir = Join-Path $env:USERPROFILE 'wizwar-pip-snapshots'
New-Item -ItemType Directory -Force -Path $snapDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$snap = Join-Path $snapDir "$stamp.txt"
$freeze = Get-Freeze
$freeze.lines | Set-Content -Path $snap -Encoding UTF8
Write-Step "Snapshot: $snap ($($freeze.map.Count) packages)"
foreach ($k in 'torch', 'torchaudio', 'torchvision', 'transformers', 'numpy', 'onnxruntime', 'onnxruntime-gpu', 'av', 'librosa', 'soundfile') {
  Write-Host ("    {0,-16} {1}" -f $k, $(if ($freeze.map[$k]) { $freeze.map[$k] } else { '-' }))
}

# --- dry runs ------------------------------------------------------------------------------------------------------
$names = if ($Candidates) { $Candidates } else { $All.Keys }
$tmp = Join-Path ([IO.Path]::GetTempPath()) "wizwar-native-tts-$stamp"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$summary = @()
foreach ($n in $names) {
  $c = $All[$n]
  if (-not $c) { Write-Warning "unknown candidate $n"; continue }
  Write-Step "Dry run: $n$(if ($c.note) { " ($($c.note))" })"
  $reqs = @()
  if ($c.repo) {
    $txt = $null
    foreach ($b in 'main', 'master') {
      try { $txt = (Invoke-WebRequest "https://raw.githubusercontent.com/$($c.repo)/$b/requirements.txt" -UseBasicParsing).Content; break } catch { }
    }
    if (-not $txt) { Write-Warning "no requirements.txt for $($c.repo)"; continue }
    $reqs += ($txt -split "`r?`n" | ForEach-Object { ($_ -replace '#.*$', '').Trim() } | Where-Object { $_ })
  }
  if ($c.add) { $reqs += $c.add }
  $reqFile = Join-Path $tmp "$n.txt"
  $reqs | Set-Content -Path $reqFile -Encoding ASCII
  $changes = @()
  $failed = $null
  if ($hasPip) {
    $report = Join-Path $tmp "$n.report.json"
    $out = Invoke-Native { & $Python -m pip install --dry-run --quiet --report $report -r $reqFile }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $report)) { $failed = ($out | Select-Object -Last 8) -join "`n" }
    else {
      foreach ($i in (Get-Content -Raw $report | ConvertFrom-Json).install) {
        $changes += @{ name = $i.metadata.name.ToLower().Replace('_', '-'); version = $i.metadata.version }
      }
    }
  } else {
    $out = Invoke-Native { & $uv pip install --dry-run --python $Python -r $reqFile }
    if ($LASTEXITCODE -ne 0) { $failed = ($out | Select-Object -Last 8) -join "`n" }
    else {
      foreach ($l in $out) { if ("$l" -match '^\s*\+\s+([A-Za-z0-9_.\-]+)==(\S+)') { $changes += @{ name = $Matches[1].ToLower().Replace('_', '-'); version = $Matches[2] } } }
    }
  }
  $grade = 'GREEN'
  $lines = @()
  if ($failed) {
    $grade = 'RED'
    $lines += "resolver failed:`n$failed"
  }
  foreach ($ch in $changes) {
    $old = $freeze.map[$ch.name]
    if (-not $old) { $lines += "  + $($ch.name) $($ch.version)"; continue }
    $cmp = Compare-Version $ch.version $old
    $what = if ($cmp -lt 0) { 'DOWNGRADE' } elseif ($cmp -gt 0) { 'upgrade' } else { 'reinstall' }
    $crit = $Critical -contains $ch.name
    if ($crit -or $what -eq 'DOWNGRADE') { $grade = 'RED' } elseif ($grade -eq 'GREEN') { $grade = 'AMBER' }
    $lines += "  ~ $($ch.name) $old -> $($ch.version) ($what$(if ($crit) { ', CRITICAL' }))"
  }
  $color = @{ GREEN = 'Green'; AMBER = 'Yellow'; RED = 'Red' }[$grade]
  Write-Host "  $grade" -ForegroundColor $color
  $lines | ForEach-Object { Write-Host $_ }
  $summary += [pscustomobject]@{ candidate = $n; grade = $grade; new = ($changes | Where-Object { -not $freeze.map[$_.name] }).Count; changed = ($changes | Where-Object { $freeze.map[$_.name] }).Count }
}

Write-Host ''
Write-Step 'Summary (nothing was installed)'
$summary | Format-Table -AutoSize | Out-String | Write-Host
Write-Host "Snapshot for rollback: $snap"
Write-Host "Requirement files and reports: $tmp"
