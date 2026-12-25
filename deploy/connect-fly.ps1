# Lets GitHub deploy this project to Fly.io. Run it in your own terminal:
#   powershell -ExecutionPolicy Bypass -File deploy\connect-fly.ps1
# Later, to replace only the Fly token, add -TokenOnly.
# Everything goes straight to GitHub's secrets. Nothing is shown or saved on this computer.
param([switch]$TokenOnly)
$ErrorActionPreference = "Stop"
$Repository = "vishalwaghmare79/ReceiptFlow"

function Save-Secret($Name, $Value) {
    $Value | gh secret set $Name --repo $Repository
    if ($LASTEXITCODE -ne 0) { throw "Saving $Name on GitHub did not work." }
}

if (-not $TokenOnly) {
    Write-Host "`n1. Choose the first admin. You will change this password when you first log in."
    $email = (Read-Host "Admin email").Trim()
    if ($email -notmatch '^\S+@\S+\.\S+$') { throw "That is not an email address." }
    $secure = Read-Host "Temporary password, at least 12 characters (it stays invisible)" -AsSecureString
    $password = (New-Object System.Net.NetworkCredential("", $secure)).Password
    if ($password -notmatch '^[\x21-\x7E]{12,128}$') {
        throw "Use 12 to 128 letters, numbers and symbols, without spaces."
    }
    $settings = @("ADMIN_EMAIL=$email", "ADMIN_PASSWORD=$password")

    # The AI settings are optional. Without a key, receipts are typed by hand.
    $envFile = Join-Path (Split-Path $PSScriptRoot) ".env"
    if (Test-Path $envFile) {
        $ai = @(Get-Content $envFile | Where-Object { $_ -match '^AI_[A-Z_]+=\S' } |
            ForEach-Object { $_ -replace '^(\w+)=(["''])(.*)\2\s*$', '$1=$3' })
        if ($ai -match '^AI_API_KEY=.') {
            $answer = Read-Host "Use the AI key from your .env file on the live site too? (y/n)"
            if ($answer -eq "y") { $settings += $ai }
        }
    }
    Save-Secret "APP_SETTINGS" ($settings -join "`n")
}

Write-Host "`n2. Create a deploy token on this page and press its copy button. Then come back here."
Write-Host "   https://fly.io/apps/receiptflow/tokens"
Read-Host "Press Enter when the token is copied" | Out-Null
$token = "$(Get-Clipboard -Raw)".Trim()
if ($token -notmatch '^(FlyV1 )?fm\d_\S+$') { throw "The clipboard does not hold a Fly token. Copy it and run this again." }
Save-Secret "FLY_API_TOKEN" $token
Set-Clipboard -Value " "

Write-Host "`nDone. The next push to main will be deployed."
