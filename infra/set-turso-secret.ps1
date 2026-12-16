# Stores one Turso database URL and token in SSM Parameter Store as SecureString, without showing the token.
# Run it yourself in PowerShell (not through chat), once per database:
#   powershell -ExecutionPolicy Bypass -File infra\set-turso-secret.ps1 -Target test
#   powershell -ExecutionPolicy Bypass -File infra\set-turso-secret.ps1 -Target live
# The token is typed at a hidden prompt, passed to the AWS CLI through a temporary file that is deleted at once,
# and never written to the screen, the shell history or the repository.
param([Parameter(Mandatory = $true)][ValidateSet("live", "test")][string]$Target)
$ErrorActionPreference = "Stop"
$env:AWS_PAGER = ""
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
$prefix = "/logiwise-lambda/$Target"

$url = (Read-Host "Database URL for logiwise-$Target (starts with libsql://)").Trim()
if ($url -notmatch '^libsql://[a-z0-9-]+\.[a-z0-9.-]+\.turso\.io$') { throw "That does not look like a Turso URL (libsql://<name>-<org>.<region>.turso.io)." }
if ($url -notmatch "^libsql://logiwise-$Target-") { throw "The URL is not for the database logiwise-$Target. Check that you copied the right one." }
$secure = Read-Host "Token for logiwise-$Target (hidden)" -AsSecureString
$token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($token.Length -lt 40) { throw "The token looks too short. Nothing was saved." }

foreach ($item in @(@{ Name = "TURSO_DATABASE_URL"; Value = $url }, @{ Name = "TURSO_AUTH_TOKEN"; Value = $token })) {
  $file = [IO.Path]::GetTempFileName()
  try {
    [IO.File]::WriteAllText($file, $item.Value)
    & $aws ssm put-parameter --profile logiwise-sandbox --region ap-southeast-5 --name "$prefix/$($item.Name)" --type SecureString --overwrite --value "file://$file" --no-cli-pager --output text | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Saving $prefix/$($item.Name) failed." }
  } finally { Remove-Item $file -Force -ErrorAction SilentlyContinue }
}
$token = $null
Write-Host "Saved $prefix/TURSO_DATABASE_URL and $prefix/TURSO_AUTH_TOKEN as SecureString (database host: $(([uri]($url -replace '^libsql:', 'https:')).Host))."
