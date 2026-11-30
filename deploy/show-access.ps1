# Run locally when you need to sign in; do not paste this output into a chat or issue.
$ErrorActionPreference = 'Stop'
$privateDir = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private'
$credentials = Import-Clixml -LiteralPath (Join-Path $privateDir 'aisz-mail.clixml')
$mail = Import-Clixml -LiteralPath (Join-Path $privateDir 'inbox.clixml')
Write-Output 'Web: https://mail.aisz.mom'
Write-Output 'Admin: https://mail.aisz.mom/admin'
Write-Output ('Site password: ' + [Net.NetworkCredential]::new('', $credentials.SITE_PASSWORD).Password)
Write-Output ('Admin password: ' + [Net.NetworkCredential]::new('', $credentials.ADMIN_PASSWORD).Password)
Write-Output ('Mailbox: ' + [Net.NetworkCredential]::new('', $mail.address).Password)
Write-Output ('Mailbox password: ' + [Net.NetworkCredential]::new('', $mail.password).Password)
Write-Output ('Mailbox JWT: ' + [Net.NetworkCredential]::new('', $mail.jwt).Password)
