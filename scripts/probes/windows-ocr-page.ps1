<#
  Spike: OCR one image with the Windows built-in engine (WinRT OcrEngine) — the same
  engine Edge and PowerToys Text Extractor use. Fixed script: the image path travels
  in an environment variable, nothing comes from the command line.

  Windows PowerShell 5.1 host (pwsh 7 on this machine cannot load WinRT projections).
  PS 5.1 exposes neither .AsTask() nor GetResults() on a raw WinRT op, so each op is
  bridged to a Task through the generic System.WindowsRuntimeSystemExtensions.AsTask<T>
  invoked by reflection (the interface QI works there, unlike a PS cast).

    powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ocr-page.ps1
    with PI_OUTPOST_OCR_IMAGE set to the image path.
#>
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Media, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType=WindowsRuntime] | Out-Null

$script:asTaskOp = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1

function Wait-WinRt($operation, [type]$resultType) {
  $task = $script:asTaskOp.MakeGenericMethod($resultType).Invoke($null, @(, $operation))
  if (-not $task.Wait(120000)) { throw "WinRT operation did not complete in 120 s" }
  return $task.Result
}

$image = $env:PI_OUTPOST_OCR_IMAGE
if (-not $image) { [Console]::Error.WriteLine('PI_OUTPOST_OCR_IMAGE is not set'); exit 1 }
$image = $image -replace '/', '\'   # WinRT rejects forward slashes

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
  [Console]::Error.WriteLine('No OCR language is installed for this Windows profile')
  exit 1
}
$langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
Write-Host ("OCR languages available: " + ($langs -join ', '))

$file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($image)) ([Windows.Storage.StorageFile])
$stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
try {
  $decoder = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Wait-WinRt ($decoder.GetSoftwareBitmapAsync(
    [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
    [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
  )) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $result = Wait-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  [Console]::Out.Write($result.Text)
} finally {
  $stream.Dispose()
}
