$ErrorActionPreference = 'Stop'
$repo = 'yiying6964/cloudflare_temp_email'
$privateDir = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.private'
$credentialPath = Join-Path $privateDir 'aisz-mail.clixml'
if (!(Test-Path -LiteralPath $privateDir)) {
    New-Item -ItemType Directory -Path $privateDir | Out-Null
}
if (!(Test-Path -LiteralPath $credentialPath)) {
    $credentials = @{}
    foreach ($name in @('JWT_SECRET', 'SITE_PASSWORD', 'ADMIN_PASSWORD')) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        $value = [Convert]::ToBase64String($bytes)
        $credentials[$name] = ConvertTo-SecureString $value -AsPlainText -Force
    }
    # Export-Clixml protects SecureString values with the current Windows user's DPAPI key.
    $credentials | Export-Clixml -LiteralPath $credentialPath
}
$credentials = Import-Clixml -LiteralPath $credentialPath
$runtime = @{
    JWT_SECRET = [Net.NetworkCredential]::new('', $credentials.JWT_SECRET).Password
    PASSWORDS = ConvertTo-Json -Compress -InputObject @([Net.NetworkCredential]::new('', $credentials.SITE_PASSWORD).Password)
    ADMIN_PASSWORDS = ConvertTo-Json -Compress -InputObject @([Net.NetworkCredential]::new('', $credentials.ADMIN_PASSWORD).Password)
}
$runtime | ConvertTo-Json -Compress | gh secret set MAIL_RUNTIME_SECRETS --repo $repo
if ($LASTEXITCODE -ne 0) { throw 'Saving MAIL_RUNTIME_SECRETS failed' }
'2d36c898774f7478116a8393a85d9270' | gh secret set CLOUDFLARE_ACCOUNT_ID --repo $repo
if ($LASTEXITCODE -ne 0) { throw 'Saving account ID failed' }
$runtime = $null
Write-Output 'Deployment configuration saved. Local credentials are DPAPI-protected.'
