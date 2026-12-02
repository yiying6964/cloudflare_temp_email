param(
    [Parameter(Mandatory=$true)][string]$Sender,
    [Parameter(Mandatory=$true)][string]$Subject,
    [Parameter(Mandatory=$true)][string]$Since,
    [ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')][string]$Mailbox = 'inbox',
    [ValidateRange(4,12)][int]$Digits,
    [string]$Account,
    [ValidateSet('auto','numeric','mixed','letters')][string]$Format = 'auto'
)
$ErrorActionPreference = 'Stop'
$privateDir = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private'
$credentials = Import-Clixml -LiteralPath (Join-Path $privateDir 'aisz-mail.clixml')
$mail = Import-Clixml -LiteralPath (Join-Path $privateDir "$Mailbox.clixml")
$oldJwt = $env:MAIL_ADDRESS_JWT
$oldPassword = $env:MAIL_SITE_PASSWORD
$oldBase = $env:MAIL_API_BASE
try {
    $env:MAIL_ADDRESS_JWT = [Net.NetworkCredential]::new('', $mail.jwt).Password
    $env:MAIL_SITE_PASSWORD = [Net.NetworkCredential]::new('', $credentials.SITE_PASSWORD).Password
    $env:MAIL_API_BASE = 'https://mail.aisz.mom'
    $address = [Net.NetworkCredential]::new('', $mail.address).Password
    $accountArgs = @()
    if ($Account) { $accountArgs = @('--account', $Account) }
    $lengthArgs = @()
    if ($PSBoundParameters.ContainsKey('Digits')) { $lengthArgs = @('--digits', $Digits) }
    node (Join-Path $PSScriptRoot '../scripts/read-verification-code.mjs') --address $address --sender $Sender --subject $Subject --since $Since @lengthArgs --format $Format.ToLowerInvariant() @accountArgs
    $result = $LASTEXITCODE
} finally {
    $env:MAIL_ADDRESS_JWT = $oldJwt
    $env:MAIL_SITE_PASSWORD = $oldPassword
    $env:MAIL_API_BASE = $oldBase
}
exit $result
