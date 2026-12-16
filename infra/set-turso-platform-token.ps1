# Stores a Turso platform API token in SSM Parameter Store as SecureString, without showing it.
# Run it yourself in PowerShell (not through chat):
#   powershell -ExecutionPolicy Bypass -File infra\set-turso-platform-token.ps1
# The token is typed at a hidden prompt, passed to the AWS CLI through a temporary file that is deleted at once,
# and never written to the screen, the shell history or the repository. Delete the token in Turso when setup is done.
$ErrorActionPreference = "Stop"
$env:AWS_PAGER = ""
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
$name = "/logiwise-lambda/setup/TURSO_PLATFORM_TOKEN"

$secure = Read-Host "Turso platform API token (hidden)" -AsSecureString
$token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($token.Length -lt 40) { throw "The token looks too short. Nothing was saved." }
$file = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($file, $token)
  & $aws ssm put-parameter --profile logiwise-sandbox --region ap-southeast-5 --name $name --type SecureString --overwrite --value "file://$file" --no-cli-pager --output text | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Saving $name failed." }
} finally { Remove-Item $file -Force -ErrorAction SilentlyContinue }
$token = $null
Write-Host "Saved $name as SecureString."
