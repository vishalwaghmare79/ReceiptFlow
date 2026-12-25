# Connects this repository to Fly.io. Run it once, in your own terminal, from the project folder:
#   powershell -ExecutionPolicy Bypass -File deploy\connect-fly.ps1
# Passwords and tokens go straight to Fly and GitHub. They are not shown or saved on this computer.
$ErrorActionPreference = "Stop"
$App = "receiptflow"
$Repository = "vishalwaghmare79/ReceiptFlow"

function Assert-Success($What) {
    if ($LASTEXITCODE -ne 0) { throw "$What did not work. Nothing after this step was done." }
}

function Find-Flyctl {
    $command = Get-Command flyctl -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    # Where winget puts it. A terminal that was already open does not know about it yet.
    $link = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\flyctl.exe"
    if (Test-Path $link) { return $link }
    return $null
}

$fly = Find-Flyctl
if (-not $fly) {
    Write-Host "Installing Fly's official tool, flyctl..."
    winget install --id Fly-io.flyctl --exact --source winget --accept-package-agreements --accept-source-agreements
    $fly = Find-Flyctl
    if (-not $fly) { throw "flyctl was not found. Close this terminal, open a new one, and run this again." }
}

Write-Host "`n1. Log in to Fly (your browser may open)"
# Windows PowerShell treats any hidden error text as a failure, so that is allowed for this one check.
$ErrorActionPreference = "Continue"
& $fly auth whoami 2>$null
$loggedIn = $LASTEXITCODE -eq 0
$ErrorActionPreference = "Stop"
if (-not $loggedIn) {
    & $fly auth login
    Assert-Success "Logging in to Fly"
}

Write-Host "`n2. Create the app '$App'"
$apps = & $fly apps list --json | ConvertFrom-Json
Assert-Success "Reading your apps"
if ($apps.Name -contains $App) {
    Write-Host "It already exists."
} else {
    & $fly apps create $App --org personal
    Assert-Success "Creating the app"
}

Write-Host "`n3. Choose the first admin. You will change this password when you first log in."
$email = (Read-Host "Admin email").Trim()
if ($email -notmatch '^\S+@\S+\.\S+$') { throw "That is not an email address." }
$secure = Read-Host "Temporary password, at least 12 characters" -AsSecureString
$password = (New-Object System.Net.NetworkCredential("", $secure)).Password
if ($password -notmatch '^[\x21-\x7E]{12,128}$') {
    throw "Use 12 to 128 letters, numbers and symbols, without spaces."
}
$settings = @("ADMIN_EMAIL=$email", "ADMIN_PASSWORD=$password")

# The AI settings are optional. Without a key, receipts are typed by hand.
$envFile = Join-Path (Split-Path $PSScriptRoot) ".env"
if (Test-Path $envFile) {
    $ai = @(Get-Content $envFile | Where-Object { $_ -match '^AI_[A-Z_]+=\S' })
    if ($ai -match '^AI_API_KEY=') {
        $answer = Read-Host "Use the AI key from your .env file on the live site too? (y/n)"
        if ($answer -eq "y") { $settings += $ai }
    }
}
$settings | & $fly secrets import --app $App --stage
Assert-Success "Saving the settings on Fly"

Write-Host "`n4. Allow GitHub to deploy this one app for a year"
$token = & $fly tokens create deploy --app $App --name "github-actions" --expiry 8760h
Assert-Success "Creating the deploy token"
$token | gh secret set FLY_API_TOKEN --repo $Repository
Assert-Success "Saving the token on GitHub"

Write-Host "`nDone. The next push to main will be deployed to https://$App.fly.dev"
