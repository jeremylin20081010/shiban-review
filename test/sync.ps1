# Exercise the non-interactive updater on an isolated Windows runner with a synthetic GitHub response.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or !$env:RUNNER_TEMP) { throw 'Run in GitHub Actions only.' }
$box = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString('N'))
$env:LOCALAPPDATA=$box
$fixture=Join-Path $box 'extension'
$state=Join-Path $box 'ShibanSync'
[void][IO.Directory]::CreateDirectory($state)
[void][IO.Directory]::CreateDirectory($fixture)
$syncScript=Join-Path $PSScriptRoot '..\sync\ShibanSync.ps1'
$utf8=New-Object System.Text.UTF8Encoding($false)
$mockSha='a'*40
$mockEntries=@([pscustomobject]@{path='extension';type='tree';sha=('b'*40)})
$mockArchive=Join-Path $box 'test.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::Open($mockArchive,'Create')
try {
    foreach ($name in @('manifest.json','launch.js','index.html','app.js','flip.js','flip-panel.js','versions.js','lib/symbols.js')) {
        $real=Join-Path $PSScriptRoot ("..\extension\"+$name)
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$real,"shiban-review-$mockSha/extension/$name")
        $object=(& git hash-object --no-filters -- $real)
        $mockEntries += [pscustomobject]@{type='blob';mode='100644';path="extension/$name";size=([IO.FileInfo]$real).Length;sha=$object}
    }
} finally { $zip.Dispose() }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '..\extension\manifest.json') -Destination $fixture
[IO.File]::WriteAllText((Join-Path $fixture 'app.js'),'old',$utf8)
[IO.File]::WriteAllText((Join-Path $fixture 'unrelated.txt'),'keep',$utf8)
$settingsFile=Join-Path $state 'settings.json'
[IO.File]::WriteAllText($settingsFile,(@{target=$fixture;revision='';tree='';pending='';backup='';hashes=@{}} | ConvertTo-Json),$utf8)
function Invoke-RestMethod($Uri,$Headers,$TimeoutSec) {
    if ($Uri -like '*/commits/main') { return @{sha=$mockSha} }
    return @{tree=$mockEntries;truncated=$false}
}
function Invoke-WebRequest($Uri,$Headers,[switch]$UseBasicParsing,$OutFile,$TimeoutSec) {
    Copy-Item -LiteralPath $mockArchive -Destination $OutFile
}
& $syncScript
if (!$?) { throw 'Sync failed.' }
$conf=[IO.File]::ReadAllText($settingsFile) | ConvertFrom-Json
if ($conf.revision -ne $mockSha -or $conf.pending) { throw 'Incomplete sync.' }
if ([IO.File]::ReadAllText((Join-Path $conf.backup 'app.js')) -ne 'old') { throw 'No backup.' }
if ([IO.File]::ReadAllText((Join-Path $fixture 'unrelated.txt')) -ne 'keep') { throw 'Unmanaged file changed.' }
if (![IO.File]::Exists((Join-Path $fixture 'lib\symbols.js'))) { throw 'Library missing.' }
if ([IO.File]::ReadAllText((Join-Path $fixture 'app.js')) -eq 'old') { throw 'Update missing.' }
& $syncScript
if (!$?) { throw 'Repeated sync failed.' }
foreach ($name in @('flip.js','flip-panel.js')) {
    $js = Join-Path $fixture $name
    if (![IO.File]::Exists($js) -or [IO.File]::ReadAllText((Join-Path $fixture 'index.html')) -notlike "*src=`"$name`"*") {
        throw "Missing synchronized script: $name"
    }
}
Write-Host 'Updater fixture passed.'
