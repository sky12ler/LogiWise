# Creates /logiwise-lambda/<Target>/ORIGIN_VERIFY_SECRET (SecureString) with a random value.
# The value is never printed. Refuses to overwrite an existing secret unless -Rotate is given.
param(
  [Parameter(Mandatory)][ValidateSet("test", "live")][string]$Target,
  [switch]$Rotate,
  [string]$Profile = "logiwise-sandbox",
  [string]$Region = "ap-southeast-5"
)
$ErrorActionPreference = "Stop"
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
$name = "/logiwise-lambda/$Target/ORIGIN_VERIFY_SECRET"

$exists = & $aws ssm describe-parameters --profile $Profile --region $Region --parameter-filters "Key=Name,Values=$name" --query "length(Parameters)" --output text
if ($exists -ne "0" -and -not $Rotate) { Write-Host "$name already exists. Use -Rotate to replace it."; exit 1 }

$bytes = [byte[]]::new(48)
# Create().GetBytes works in Windows PowerShell 5.1 (.NET Framework) and PowerShell 7.
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$value = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
$file = Join-Path $env:TEMP ("origin-secret-" + [guid]::NewGuid() + ".json")
try {
  $json = @{ Name = $name; Type = "SecureString"; Value = $value; Overwrite = [bool]$Rotate; Description = "x-origin-verify header value shared by CloudFront and the LogiWise Lambda" } | ConvertTo-Json
  [IO.File]::WriteAllText($file, $json)
  & $aws ssm put-parameter --profile $Profile --region $Region --cli-input-json "file://$file" --query "Version" --output text | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "put-parameter failed" }
  Write-Host "Saved $name (value not shown)."
} finally {
  Remove-Item $file -Force -ErrorAction SilentlyContinue
  $value = $null
}
