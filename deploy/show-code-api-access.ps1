param([Parameter(Mandatory=$true)][string]$Account)
$ErrorActionPreference = 'Stop'
$path = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private/code-api-tokens.clixml'
$entries = @(Import-Clixml -LiteralPath $path | Where-Object {
    $_.account -eq $Account.Trim().ToLowerInvariant() -and $_.enabled -and [DateTimeOffset]::Parse($_.expires_at) -gt [DateTimeOffset]::UtcNow
})
if ($entries.Count -ne 1) { throw 'Expected one active token for this account; inspect local policies' }
$entry = $entries[0]
[pscustomobject]@{ endpoint='https://codes.aisz.mom/v1/code'; account=$entry.account; expires_at=$entry.expires_at;
    token=[Net.NetworkCredential]::new('', $entry.token).Password } | Format-List
