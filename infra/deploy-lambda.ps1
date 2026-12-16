# Deploys a LogiWise Lambda stack from the package built by lambda/package.mjs.
#   .\infra\deploy-lambda.ps1 -Target test -TestDistribution     # logiwise-lambda-test + temporary CloudFront
#   .\infra\deploy-lambda.ps1 -Target live                       # logiwise-lambda-live (no distribution)
#   .\infra\deploy-lambda.ps1 -Target test -TestDistribution -Region ap-southeast-1   # same stack in Singapore
# SSM settings, secrets and evidence files stay in ap-southeast-5 (one copy); only the code bucket is per region.
# The origin secret is read from SSM and passed as a NoEcho parameter through a temporary file
# that is deleted afterwards. No secret is printed.
param(
  [Parameter(Mandatory)][ValidateSet("test", "live")][string]$Target,
  [switch]$TestDistribution,
  [string]$Profile = "logiwise-sandbox",
  [ValidateSet("ap-southeast-5", "ap-southeast-1")][string]$Region = "ap-southeast-5",
  [string]$SettingsRegion = "ap-southeast-5",
  [ValidateSet(1024, 2048)][int]$MemorySize = 1024,
  # Live: the real link, e.g. https://dwq7sfd64fy2i.cloudfront.net/ . Test: empty uses the test distribution.
  [string]$WarmUrl = ""
)
# Lambda code must be in a bucket in the function's region.
$Bucket = @{ "ap-southeast-5" = "logiwise-deploy-632759407074-aps5"; "ap-southeast-1" = "logiwise-deploy-632759407074-aps1" }[$Region]
$ErrorActionPreference = "Stop"
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
if ($TestDistribution -and $Target -ne "test") { throw "The test distribution is only for Target=test." }
$root = Split-Path $PSScriptRoot -Parent
$zip = Join-Path $root ".lambda-build\logiwise-lambda.zip"
if (-not (Test-Path $zip)) { throw "Build first: npx next build; node lambda/package.mjs" }

$sha = (git -C $root rev-parse --short HEAD).Trim()
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.Substring(0, 12).ToLower()
$key = "lambda/logiwise-lambda-$sha-$hash.zip"
$ErrorActionPreference = "Continue"
$existing = & $aws s3api head-object --bucket $Bucket --key $key --profile $Profile --region $Region --query "ContentLength" --output text 2>$null
$ErrorActionPreference = "Stop"
if (-not $existing) {
  & $aws s3 cp $zip "s3://$Bucket/$key" --profile $Profile --region $Region --only-show-errors
  if ($LASTEXITCODE -ne 0) { throw "Upload failed" }
}
Write-Host "Package s3://$Bucket/$key"

$secret = & $aws ssm get-parameter --profile $Profile --region $SettingsRegion --name "/logiwise-lambda/$Target/ORIGIN_VERIFY_SECRET" --with-decryption --query "Parameter.Value" --output text
if ($LASTEXITCODE -ne 0 -or -not $secret) { throw "Missing /logiwise-lambda/$Target/ORIGIN_VERIFY_SECRET. Run infra\new-origin-secret.ps1 -Target $Target" }
$params = Join-Path $env:TEMP ("lambda-params-" + [guid]::NewGuid() + ".json")
try {
  # A JSON list of Key=Value strings, the file form of --parameter-overrides.
  $json = ConvertTo-Json -InputObject @("Target=$Target", "CodeKey=$key", "CodeBucket=$Bucket", "SettingsRegion=$SettingsRegion", "MemorySize=$MemorySize", "WarmUrl=$WarmUrl", "OriginVerifySecret=$secret", "CreateTestDistribution=$(if ($TestDistribution) { 'true' } else { 'false' })")
  [IO.File]::WriteAllText($params, $json)
  # The CLI writes progress to stderr; show it instead of treating it as a failure.
  $ErrorActionPreference = "Continue"
  & $aws cloudformation deploy --profile $Profile --region $Region --stack-name "logiwise-lambda-$Target" `
    --template-file (Join-Path $PSScriptRoot "template.yaml") --s3-bucket $Bucket --s3-prefix "cloudformation" `
    --capabilities CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND --parameter-overrides "file://$params" --no-fail-on-empty-changeset 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  $ErrorActionPreference = "Stop"
  if ($code -ne 0) { throw "Deploy failed (exit $code)" }
} finally {
  Remove-Item $params -Force -ErrorAction SilentlyContinue
  $secret = $null
}
& $aws cloudformation describe-stacks --profile $Profile --region $Region --stack-name "logiwise-lambda-$Target" --query "Stacks[0].Outputs" --output table
