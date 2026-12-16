# Loads the Turso URL and token for one target from SSM (in memory only) and runs copy-sqlite-to-turso.mjs.
#   .\infra\copy-to-turso.ps1 -Source ec2-backup.db -Target test
#   .\infra\copy-to-turso.ps1 -Source ec2-final.db -Target live -Replace   # Stage 3 re-copy only
param(
  [Parameter(Mandatory)][string]$Source,
  [Parameter(Mandatory)][ValidateSet("test", "live")][string]$Target,
  [switch]$Replace,
  [string]$Profile = "logiwise-sandbox",
  [string]$Region = "ap-southeast-5"
)
$ErrorActionPreference = "Stop"
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
try {
  foreach ($key in "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN") {
    $value = & $aws ssm get-parameter --profile $Profile --region $Region --name "/logiwise-lambda/$Target/$key" --with-decryption --query "Parameter.Value" --output text
    if ($LASTEXITCODE -ne 0 -or -not $value) { throw "Missing /logiwise-lambda/$Target/$key" }
    [Environment]::SetEnvironmentVariable($key, $value)
  }
  $extra = @(); if ($Replace) { $extra += "--replace" }
  # Node writes errors to stderr; let them through instead of stopping PowerShell on the first line.
  $ErrorActionPreference = "Continue"
  node (Join-Path $PSScriptRoot "copy-sqlite-to-turso.mjs") --source $Source --target $Target @extra 2>&1 | ForEach-Object { "$_" }
  $ErrorActionPreference = "Stop"
  if ($LASTEXITCODE -ne 0) { throw "Copy failed or found differences (exit $LASTEXITCODE)" }
} finally {
  foreach ($key in "TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN") { [Environment]::SetEnvironmentVariable($key, $null) }
  $value = $null
}
