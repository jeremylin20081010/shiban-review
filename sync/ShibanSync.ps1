# Windows PowerShell 5.1. User-initiated installation, no administrator access.
[CmdletBinding()]
param([switch]$Menu)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'ShibanSync'
$settings = Join-Path $root 'settings.json'
$runner = Join-Path $root 'ShibanSync.ps1'
$account = [Security.Principal.WindowsIdentity]::GetCurrent()
$task = 'ShibanSync-' + $account.User.Value
$repo = 'jeremylin20081010/shiban-review'
$api = "https://api.github.com/repos/$repo"
$headers = @{ 'User-Agent'='Shiban-Sync'; Accept='application/vnd.github+json' }
$utf = New-Object System.Text.UTF8Encoding($false)
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[void][IO.Directory]::CreateDirectory($root)
function Move-ShibanTemp($Temp,$Final) {
    if ([IO.File]::Exists($Final)) {
        $old=$Temp+'.old'
        [IO.File]::Replace($Temp,$Final,$old)
        Remove-Item -LiteralPath $old -ErrorAction SilentlyContinue
    } else { [IO.File]::Move($Temp,$Final) }
}
function Save-ShibanJson($Path,$Data) {
    $tmp = "$Path.$([guid]::NewGuid().ToString('N')).tmp"
    [IO.File]::WriteAllText($tmp,($Data | ConvertTo-Json -Depth 6),$utf)
    Move-ShibanTemp $tmp $Path
}
function Read-ShibanJson($Path) {
    return ([IO.File]::ReadAllText($Path,$utf) | ConvertFrom-Json)
}
function Assert-ShibanFolder($Path) {
    if ($Path -notmatch '^[A-Za-z]:\\' -or ![IO.Directory]::Exists($Path)) { throw '请选择已安装的本机完整插件目录。' }
    $manifest = Read-ShibanJson (Join-Path $Path 'manifest.json')
    if ($manifest.name -ne '拾版 · 秀米图文自动排版' -or $manifest.background.service_worker -ne 'launch.js') { throw '所选文件不是拾版完整插件的 manifest.json。' }
    foreach ($check in @($Path,(Join-Path $Path 'lib'),$root)) {
        if ((Test-Path -LiteralPath $check) -and ((Get-Item -LiteralPath $check -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '同步目录不能使用符号链接。' }
    }
}
function Get-ShibanPath($Dir,$Name) {
    if ($Name -cnotmatch '^(lib/)?[A-Za-z0-9][A-Za-z0-9._-]*\.(js|json|html|css|txt|png)$' -or $Name -eq 'shiban-sync.json') { throw "不允许的文件名 $Name" }
    $file = [IO.Path]::GetFullPath((Join-Path $Dir $Name))
    if (!$file.StartsWith(([IO.Path]::GetFullPath($Dir).TrimEnd('\') + '\'),[StringComparison]::OrdinalIgnoreCase)) { throw '路径越界。' }
    if ([IO.File]::Exists($file) -and ([IO.File]::GetAttributes($file) -band [IO.FileAttributes]::ReparsePoint)) { throw '跳过符号链接。' }
    return $file
}
function Get-ShibanBlob([byte[]]$Bytes) {
    $sha = [Security.Cryptography.SHA1]::Create()
    try {
        $prefix = [Text.Encoding]::ASCII.GetBytes('blob ' + $Bytes.Length + [char]0)
        [void]$sha.TransformBlock($prefix,0,$prefix.Length,$prefix,0)
        [void]$sha.TransformFinalBlock($Bytes,0,$Bytes.Length)
        return [BitConverter]::ToString($sha.Hash).Replace('-','').ToLowerInvariant()
    } finally { $sha.Dispose() }
}
function Write-ShibanCode($File,[byte[]]$Bytes) {
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($File))
    $tmp = "$File.$([guid]::NewGuid().ToString('N')).tmp"
    [IO.File]::WriteAllBytes($tmp,$Bytes)
    Move-ShibanTemp $tmp $File
}
function Restore-ShibanCode($Dir,$Backup) {
    $map = Read-ShibanJson (Join-Path $Backup 'files.json')
    if ($map.target -ne $Dir) { throw '备份所属目录不一致。' }
    foreach ($name in $map.files) {
        $old = Get-ShibanPath $Backup $name
        $dest = Get-ShibanPath $Dir $name
        if ([IO.File]::Exists($old)) { Write-ShibanCode $dest ([IO.File]::ReadAllBytes($old)) }
        elseif ([IO.File]::Exists($dest)) {
            $item = $map.created.PSObject.Properties[$name]
            if ($item -and (Get-ShibanBlob ([IO.File]::ReadAllBytes($dest))) -eq $item.Value) { Remove-Item -LiteralPath $dest }
        }
    }
    Save-ShibanJson (Join-Path $Dir 'shiban-sync.json') @{build=([guid]::NewGuid().ToString('N'));busy=$false}
}
function Invoke-ShibanUpdate($Config) {
    $dir = $Config.target
    Assert-ShibanFolder $dir
    $marker = Join-Path $dir 'shiban-sync.json'
    if ($Config.pending) {
        Restore-ShibanCode $dir $Config.pending
        $Config.pending = ''
        Save-ShibanJson $settings $Config
        throw '上次更新中断，已恢复原文件。下次将重试。'
    }
    $commit = Invoke-RestMethod -Uri "$api/commits/main" -Headers $headers -TimeoutSec 35
    $revision = $commit.sha
    if ($revision -cnotmatch '^[0-9a-f]{40}$') { throw '无法确认 GitHub 提交。' }
    if ($revision -eq $Config.revision) { return '已经同步到最新提交。' }
    $tree = Invoke-RestMethod -Uri "$api/git/trees/$($revision)?recursive=1" -Headers $headers -TimeoutSec 40
    $folder = @($tree.tree | Where-Object { $_.path -ceq 'extension' -and $_.type -ceq 'tree' })
    if ($tree.truncated -or $folder.Count -ne 1) { throw 'GitHub 文件列表不完整。' }
    if ($folder[0].sha -eq $Config.tree) {
        $Config.revision=$revision
        Save-ShibanJson $settings $Config
        return '插件代码没有变化。'
    }
    $files = @($tree.tree | Where-Object { $_.path.StartsWith('extension/') -and $_.type -ne 'tree' })
    if ($files.Count -lt 5 -or $files.Count -gt 300) { throw '插件文件数量异常。' }
    $hashes = @{}
    $change = @{}
    $size = 0
    foreach ($file in $files) {
        $name = $file.path.Substring(10)
        $dest = Get-ShibanPath $dir $name
        $size += $file.size
        if ($file.type -ne 'blob' -or $file.mode -ne '100644' -or $hashes.ContainsKey($name) -or $size -gt 30000000) { throw '插件文件校验失败。' }
        $hashes[$name]=$file.sha
        if ([IO.File]::Exists($dest)) {
            $have=Get-ShibanBlob ([IO.File]::ReadAllBytes($dest))
            if ($have -eq $file.sha) { continue }
            $tracked=$Config.hashes.PSObject.Properties[$name]
            if ($Config.revision -and (!$tracked -or $tracked.Value -ne $have)) { throw "存在本机修改，已停止更新 $name" }
        }
        $change[$name]=$file.sha
    }
    foreach ($name in @('manifest.json','index.html','app.js','launch.js')) {
        if (!$hashes.ContainsKey($name)) { throw "缺少 $name" }
    }
    if ($change.Count) {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip=Join-Path $root ([guid]::NewGuid().ToString('N')+'.zip')
        $verified=@{}
        try {
            Invoke-WebRequest -Uri "https://codeload.github.com/$repo/zip/$revision" -Headers $headers -UseBasicParsing -OutFile $zip -TimeoutSec 100
            $archive=[IO.Compression.ZipFile]::OpenRead($zip)
            try {
                foreach ($name in $change.Keys) {
                    $entry=$archive.GetEntry("shiban-review-$revision/extension/$name")
                    if (!$entry -or $entry.Length -gt 30000000) { throw "压缩包不完整 $name" }
                    $stream=$entry.Open()
                    $mem=New-Object IO.MemoryStream
                    try { $stream.CopyTo($mem); $bytes=$mem.ToArray() }
                    finally { $stream.Dispose(); $mem.Dispose() }
                    if ((Get-ShibanBlob $bytes) -ne $hashes[$name]) { throw "文件与 GitHub 提交不一致 $name" }
                    $verified[$name]=$bytes
                }
            } finally { $archive.Dispose() }
        } finally { if ([IO.File]::Exists($zip)) { Remove-Item -LiteralPath $zip } }
        if ($verified.ContainsKey('manifest.json')) {
            $new=($utf.GetString($verified['manifest.json']) | ConvertFrom-Json)
            if ($new.name -ne '拾版 · 秀米图文自动排版' -or $new.manifest_version -ne 3 -or $new.background.service_worker -ne 'launch.js') { throw '目标插件身份不匹配。' }
        }
        $backup=Join-Path $root ('backup-'+[guid]::NewGuid().ToString('N'))
        [void][IO.Directory]::CreateDirectory($backup)
        $created=@{}
        foreach ($name in $change.Keys) {
            $dest=Get-ShibanPath $dir $name
            if ([IO.File]::Exists($dest)) { Write-ShibanCode (Get-ShibanPath $backup $name) ([IO.File]::ReadAllBytes($dest)) }
            else { $created[$name]=$change[$name] }
        }
        Save-ShibanJson (Join-Path $backup 'files.json') @{target=$dir;files=@($change.Keys);created=$created}
        $Config.pending=$backup
        Save-ShibanJson $settings $Config
        try {
            Save-ShibanJson $marker @{build=$revision;busy=$true}
            foreach ($name in $verified.Keys) {
                Write-ShibanCode (Get-ShibanPath $dir $name) $verified[$name]
            }
            Assert-ShibanFolder $dir
            Save-ShibanJson $marker @{build=$revision;busy=$false}
        } catch {
            Restore-ShibanCode $dir $backup
            $Config.pending=''
            Save-ShibanJson $settings $Config
            throw
        }
        $Config.pending=''
        $Config.backup=$backup
    } else { Save-ShibanJson $marker @{build=$revision;busy=$false} }
    $Config.hashes=[pscustomobject]$hashes
    $Config.revision=$revision
    $Config.tree=$folder[0].sha
    Save-ShibanJson $settings $Config
    return "同步成功，共更新 $($change.Count) 个文件。首次安装后请在 Chrome 重新加载拾版。"
}
function Enable-ShibanSync {
    $action = New-ScheduledTaskAction -Execute "$PSHOME\powershell.exe" -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "'+$runner+'"')
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(30) -RepetitionInterval (New-TimeSpan -Minutes 30)
    $options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 7)
    $principal = New-ScheduledTaskPrincipal -UserId $account.Name -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $options -Principal $principal -Description '拾版插件代码同步，每 30 分钟检查 GitHub main。可在拾版同步菜单暂停。' -Force | Out-Null
}
function Disable-ShibanSync {
    if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $task -Confirm:$false
    }
}
$guard=[Threading.Mutex]::new($false,("Local\"+$task))
$holding=$false
try {
    $holding=$guard.WaitOne(0)
    if (!$holding) { throw '已有同步程序正在运行，请稍后再试。' }
    $config=$null
    if ([IO.File]::Exists($settings)) { $config=Read-ShibanJson $settings }
    if ($Menu) {
        Write-Host '拾版 · 插件代码同步' -ForegroundColor Cyan
        Write-Host '仅从 jeremylin20081010/shiban-review 的 main 分支更新 extension 文件。'
        Write-Host '首次请选 1。后续更新无需发布 Release。若 GitHub 或本机权限受限，请使用手动安装。'
        if ($config) { Write-Host ('当前目录  '+$config.target) }
        if ([IO.File]::Exists((Join-Path $root 'last.txt'))) { Write-Host ([IO.File]::ReadAllText((Join-Path $root 'last.txt'),$utf)) }
        $choice=Read-Host '1 安装或改目录   2 立即同步   3 停止自动同步   4 恢复自动同步   5 暂停并回退上次更新   0 退出'
        if ($choice -eq '0') { return }
        if ($choice -eq '3') { Disable-ShibanSync; Write-Host '已停止并移除计划任务。'; return }
        if ($choice -eq '1') {
            Add-Type -AssemblyName System.Windows.Forms
            $dialog=New-Object System.Windows.Forms.OpenFileDialog
            $dialog.Title='选择 Chrome 正在使用的拾版完整插件文件夹里的 manifest.json'
            $dialog.Filter='拾版 manifest.json|manifest.json'
            if ($dialog.ShowDialog() -ne 'OK') { return }
            $target=[IO.Path]::GetDirectoryName($dialog.FileName)
            Assert-ShibanFolder $target
            Write-Host "将备份并更新 $target 中的插件代码，并创建当前用户每 30 分钟运行的计划任务。"
            Write-Host '首次会覆盖同名插件文件。以后检测到本地修改将暂停该次更新。只在信任此仓库时开启。'
            if ((Read-Host '确认启用请输入 YES') -cne 'YES') { return }
            if (!$config -or $config.target -ne $target) {
                $config=[pscustomobject]@{target=$target;revision='';tree='';hashes=[pscustomobject]@{};backup='';pending=''}
            }
            if ($PSCommandPath -ne $runner) { [IO.File]::Copy($PSCommandPath,$runner,$true) }
            Write-Host (Invoke-ShibanUpdate $config)
            Enable-ShibanSync
            Write-Host '已开启自动同步。首次安装后请到 chrome://extensions/ 重新加载拾版。'
            return
        }
        if (!$config) { throw '请先安装。' }
        if ($choice -eq '4') { Enable-ShibanSync; Write-Host '已恢复自动同步。'; return }
        if ($choice -eq '5') {
            $backup=$config.backup
            if (!$backup -or $config.pending) { throw '没有可用的上一次更新备份。' }
            Assert-ShibanFolder $config.target
            if ((Read-Host '将暂停同步并用上次备份覆盖变更文件，请关闭工作台。确认请输入 YES') -cne 'YES') { return }
            Disable-ShibanSync
            Restore-ShibanCode $config.target $backup
            $config.revision=''; $config.tree=''; $config.backup=''; $config.hashes=[pscustomobject]@{}
            Save-ShibanJson $settings $config
            Write-Host '已回退并暂停自动同步，请在 Chrome 重新加载拾版。'
            return
        }
        if ($choice -ne '2') { return }
    }
    if (!$config) { throw '请先运行 Sync.cmd 完成安装。' }
    $result=Invoke-ShibanUpdate $config
    [IO.File]::WriteAllText((Join-Path $root 'last.txt'),((Get-Date -Format 'yyyy-MM-dd HH:mm')+'  '+$result),$utf)
    if ($Menu) { Write-Host $result }
} catch {
    $errorText='同步未完成。'+$_.Exception.Message
    [IO.File]::WriteAllText((Join-Path $root 'last.txt'),((Get-Date -Format 'yyyy-MM-dd HH:mm')+'  '+$errorText),$utf)
    if ($Menu) { Write-Host $errorText -ForegroundColor Red }
    exit 1
} finally { if ($holding) { $guard.ReleaseMutex() }; $guard.Dispose() }
