# Run on your own Windows device. Credentials are entered/read locally, never
# printed, passed as command-line arguments, or written to deployment settings.
[CmdletBinding()]
param([string]$OAuthFile)
$ErrorActionPreference = 'Stop'
$repoPath = Split-Path -Parent $PSScriptRoot
function Stop-Setup([string]$Reason) { throw ('LAUNCH_SETUP: ' + $Reason) }
function Unseal-Text([Security.SecureString]$Value) {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}
try {
    $settings = Get-Content -LiteralPath (Join-Path $repoPath 'deployment.settings.json') -Raw | ConvertFrom-Json
    if ($settings.accountId -notmatch '^[a-f0-9]{32}$' -or $settings.workerName -notmatch '^[a-z0-9-]+$' -or $settings.domain -notmatch '^[a-z0-9.-]+$') { Stop-Setup 'Invalid local deployment settings.' }
    if ($settings.googleClientId) { Stop-Setup 'This deployment currently sets the Google client ID as a build variable. Remove googleClientId from deployment settings and the Cloudflare build settings, deploy, then run this helper.' }
    $redirect = 'https://' + $settings.domain + '/auth/gmail/callback'
    if (-not $OAuthFile) { $OAuthFile = Read-Host 'Path to the OAuth client JSON downloaded from Google (do not paste its contents)' }
    $OAuthFile = $OAuthFile.Trim().Trim('"')
    $google = (Get-Content -LiteralPath $OAuthFile -Raw | ConvertFrom-Json).web
    if (-not $google -or $google.client_id -notmatch '^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$' -or $google.client_secret.Length -lt 10) { Stop-Setup 'Choose the downloaded Web application OAuth client JSON.' }
    if ($google.redirect_uris -notcontains $redirect) { Stop-Setup ('Google client must include this exact redirect URI: ' + $redirect) }
    $wranglerPath = Join-Path $repoPath 'node_modules/wrangler/bin/wrangler.js'
    $authorizationOutput = & node $wranglerPath auth token --json 2>$null
    if ($LASTEXITCODE -ne 0) { Stop-Setup 'Cloudflare login is required. Run npx wrangler login from this project, then retry.' }
    $authorization = ($authorizationOutput -join "`n") | ConvertFrom-Json
    if (-not $authorization.token) { Stop-Setup 'Cloudflare authorization is unavailable.' }
    $apiBase = 'https://api.cloudflare.com/client/v4/accounts/' + $settings.accountId + '/workers/scripts/' + $settings.workerName + '/secrets'
    $apiHeaders = @{ Authorization = 'Bearer ' + $authorization.token }
    $existing = Invoke-RestMethod -Method Get -Uri $apiBase -Headers $apiHeaders
    if (-not $existing.success) { Stop-Setup 'Could not check the existing Cloudflare secrets.' }
    $secretNames = @($existing.result | ForEach-Object { $_.name })
    $secrets = [ordered]@{ GOOGLE_CLIENT_ID = [string]$google.client_id; GOOGLE_CLIENT_SECRET = [string]$google.client_secret }
    if ($secretNames -notcontains 'OWNER_ACCESS_KEY') {
        Write-Host 'Create a random owner key in your password manager (32 to 256 characters). Save it there; you will use it to unlock Launch.'
        $ownerSecure = Read-Host 'Owner key (hidden)' -AsSecureString
        $ownerRepeat = Read-Host 'Repeat owner key (hidden)' -AsSecureString
        $ownerText = Unseal-Text $ownerSecure
        if ($ownerText.Length -lt 32 -or $ownerText.Length -gt 256 -or $ownerText -cne (Unseal-Text $ownerRepeat)) { Stop-Setup 'Owner keys must match and contain 32 to 256 characters.' }
        $secrets['OWNER_ACCESS_KEY'] = $ownerText
    }
    if ($secretNames -notcontains 'TOKEN_ENCRYPTION_KEY') {
        $randomBytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
        $tokenKey = [Convert]::ToBase64String($randomBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
        $backupPath = Join-Path $repoPath '.local/private/gmail-token-key.dpapi.txt'
        if (Test-Path -LiteralPath $backupPath) {
            $tokenKey = Unseal-Text ((Get-Content -LiteralPath $backupPath -Raw).Trim() | ConvertTo-SecureString)
            if ($tokenKey -notmatch '^[A-Za-z0-9_-]{43}$') { Stop-Setup 'The local encryption-key backup is invalid.' }
        }
        New-Item -ItemType Directory -Path (Split-Path -Parent $backupPath) -Force | Out-Null
        # Windows DPAPI: recoverable by this Windows user on this device.
        if (-not (Test-Path -LiteralPath $backupPath)) {
            $protectedKey = ConvertTo-SecureString $tokenKey -AsPlainText -Force | ConvertFrom-SecureString
            Set-Content -LiteralPath $backupPath -Value $protectedKey -Encoding UTF8
        }
        $secrets['TOKEN_ENCRYPTION_KEY'] = $tokenKey
    }
    foreach ($secretName in $secrets.Keys) {
        $body = @{ name = $secretName; text = $secrets[$secretName]; type = 'secret_text' } | ConvertTo-Json -Compress
        $result = Invoke-RestMethod -Method Put -Uri $apiBase -Headers $apiHeaders -ContentType 'application/json' -Body $body
        if (-not $result.success) { Stop-Setup ('Cloudflare did not save ' + $secretName + '.') }
        Write-Host ('Configured ' + $secretName)
    }
    Write-Host ('Open https://' + $settings.domain + '/auth/login and unlock this device with the owner key.')
    Write-Host 'Then open Accounts, choose Connect read-only Gmail, approve access in Google, and select Scan emails now.'
    Write-Host 'Keep the downloaded Google JSON in a private password-manager attachment, outside this repository. The encryption-key backup under .local/private is Windows-user/device bound; preserve the key securely for recovery on another device.'
} catch {
    # Avoid rendering provider response bodies, headers or credential objects.
    if ($_.Exception -is [System.Net.WebException] -or $_.Exception.GetType().Name -eq 'HttpResponseException') { Write-Error 'The provider request failed. Check your Cloudflare login and Worker permissions, then retry.' }
    elseif ($_.Exception.Message.StartsWith('LAUNCH_SETUP: ')) { Write-Error $_.Exception.Message.Substring(14) }
    else { Write-Error 'Setup failed. Check the local deployment settings, downloaded Google Web client JSON, and Windows encryption-key backup. Credentials have not been printed.' }
    exit 1
} finally {
    $authorization=$null; $authorizationOutput=$null; $apiHeaders=$null; $google=$null; $secrets=$null; $body=$null; $tokenKey=$null; $ownerText=$null
}
