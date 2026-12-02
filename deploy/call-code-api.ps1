param(
    [Parameter(Mandatory=$true)][string]$Account,
    [Parameter(Mandatory=$true)][string]$Sender,
    [Parameter(Mandatory=$true)][string]$Subject,
    [Parameter(Mandatory=$true)][string]$Since,
    [ValidateRange(4,12)][int]$Digits,
    [ValidateSet('auto','numeric','mixed','letters')][string]$Format = 'auto',
    [ValidateRange(30,1800)][int]$MaxAgeSeconds = 600
)
$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private/code-api-tokens.clixml'
$entries = @(Import-Clixml -LiteralPath $path | Where-Object {
    $_.account -eq $Account.Trim().ToLowerInvariant() -and $_.enabled -and [DateTimeOffset]::Parse($_.expires_at) -gt [DateTimeOffset]::UtcNow
})
if ($entries.Count -ne 1) { throw 'Expected one active token for this account' }
$headers = @{ Authorization=('Bearer '+[Net.NetworkCredential]::new('', $entries[0].token).Password) }
$body = @{ account=$entries[0].account; sender=$Sender; subject=$Subject; since=$Since;
    format=$Format.ToLowerInvariant(); max_age_seconds=$MaxAgeSeconds }
if ($PSBoundParameters.ContainsKey('Digits')) { $body.digits=$Digits }
try {
    Invoke-RestMethod 'https://codes.aisz.mom/v1/code' -Method POST -Headers $headers -ContentType 'application/json; charset=utf-8' `
        -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))) | ConvertTo-Json -Compress
} catch {
    if ($_.ErrorDetails.Message) { Write-Output $_.ErrorDetails.Message; exit 2 }
    throw 'Code API request failed; check connectivity and token expiry'
}
