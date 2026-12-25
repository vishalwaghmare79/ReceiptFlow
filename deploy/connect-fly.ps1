# Lets GitHub deploy this project to Fly.io. Run it in your own terminal:
#   powershell -ExecutionPolicy Bypass -File deploy\connect-fly.ps1
# Later, add -TokenOnly to replace only the Fly token, or -AdminOnly to replace a forgotten first password.
# Everything goes straight to GitHub's secrets. Nothing is shown or saved on this computer.
param([switch]$TokenOnly, [switch]$AdminOnly)
$ErrorActionPreference = "Stop"
$Repository = "vishalwaghmare79/ReceiptFlow"

function Save-Secret($Name, $Value) {
    $Value | gh secret set $Name --repo $Repository
    if ($LASTEXITCODE -ne 0) { throw "Saving $Name on GitHub did not work." }
}

function Read-Password($Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    return (New-Object System.Net.NetworkCredential("", $secure)).Password
}

if (-not $TokenOnly) {
    Write-Host "`n1. Choose the first admin. You will change this password when you first log in."
    $email = (Read-Host "Admin email").Trim()
    if ($email -notmatch '^\S+@\S+\.\S+$') { throw "That is not an email address." }
    while ($true) {
        $password = Read-Password "Temporary password, at least 12 characters (it stays invisible)"
        if ($password -notmatch '^[\x21-\x7E]{12,128}$') {
            Write-Host "Use 12 to 128 letters, numbers and symbols, without spaces."
        } elseif ($password -cne (Read-Password "The same password again")) {
            Write-Host "They are different. Try again."
        } else { break }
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

if ($AdminOnly) {
    Write-Host "`nDone. The next deployment will use this password."
    exit
}

Write-Host "`n2. Create a deploy token on this page and press its copy button. Then come back here."
Write-Host "   https://fly.io/apps/receiptflow/tokens"
Read-Host "Press Enter when the token is copied" | Out-Null
$token = "$(Get-Clipboard -Raw)".Trim()
if ($token -notmatch '^(FlyV1 )?fm\d_\S+$') { throw "The clipboard does not hold a Fly token. Copy it and run this again." }
Save-Secret "FLY_API_TOKEN" $token
Set-Clipboard -Value " "

Write-Host "`nDone. The next push to main will be deployed."
