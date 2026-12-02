param(
    [string[]]$Accounts = @(),
    [string]$Destination = 'inbox@in.aisz.mom',
    [ValidateRange(1,365)][int]$LifetimeDays = 90,
    [string]$RevokeId,
    [switch]$Rotate
)
$ErrorActionPreference = 'Stop'
$repo = 'yiying6964/cloudflare_temp_email'
$privateDir = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private'
$path = Join-Path $privateDir 'code-api-tokens.clixml'
$entries = @()
if (Test-Path -LiteralPath $path) { $entries = @(Import-Clixml -LiteralPath $path) }
if ($RevokeId) {
    $matches = @($entries | Where-Object id -eq $RevokeId)
    if ($matches.Count -ne 1) { throw 'Unknown token ID' }
    $matches[0].enabled = $false
}
if ($Destination -notmatch '^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$') { throw 'Invalid receiving address' }
$Destination = $Destination.Trim().ToLowerInvariant()
foreach ($item in $Accounts) {
    $account = $item.Trim().ToLowerInvariant()
    if ($account -notmatch '^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$' -or $account -eq $Destination) { throw 'Invalid source account' }
    $existing = @($entries | Where-Object { $_.account -eq $account -and $_.enabled -and [DateTimeOffset]::Parse($_.expires_at) -gt [DateTimeOffset]::UtcNow })
    if ($existing.Count -gt 0 -and -not $Rotate) { continue }
    foreach ($entry in $existing) { $entry.enabled = $false }
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $token = 'aisz_code_' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($token)))).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose() }
    $entries += [pscustomobject]@{ id=$hash.Substring(0,12); hash=$hash; account=$account; destination=$Destination;
        expires_at=[DateTimeOffset]::UtcNow.AddDays($LifetimeDays).ToString('yyyy-MM-ddTHH:mm:ssZ'); enabled=$true;
        token=(ConvertTo-SecureString $token -AsPlainText -Force) }
}
if (-not $entries.Count) { throw 'Supply source accounts for initial token creation' }
if (-not (Test-Path -LiteralPath $privateDir)) { New-Item -ItemType Directory -Path $privateDir | Out-Null }
$entries | Export-Clixml -LiteralPath $path -Depth 5
$policies = @($entries | Select-Object id,hash,account,destination,expires_at,enabled)
ConvertTo-Json -InputObject $policies -Depth 5 -Compress | gh secret set CODE_API_POLICIES --repo $repo
if ($LASTEXITCODE -ne 0) { throw 'Uploading policies failed; local tokens retained for retry' }
$entries | Select-Object id,account,expires_at,enabled
Write-Output 'Policies uploaded. Dispatch Deploy Aisz Code API to apply creation, revocation or rotation.'
