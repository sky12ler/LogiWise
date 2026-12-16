# Points the live CloudFront (E2PFBBY6EEYF02) back to EC2 by applying the config saved before the switch.
#   .\infra\switch-back-to-ec2.ps1 -Saved cloudfront-E2PFBBY6EEYF02-ec2-<stamp>.json
# The saved file is also in s3://logiwise-deploy-632759407074-aps5/cloudfront/. EC2 must be running.
# It takes a few minutes for CloudFront to finish. Changes made on Lambda after the switch stay in logiwise-live only.
param([Parameter(Mandatory)][string]$Saved, [string]$Profile = "logiwise-sandbox")
$ErrorActionPreference = "Stop"
$env:AWS_PAGER = ""
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"
$tmp = Join-Path $env:TEMP ("cf-ec2-" + [guid]::NewGuid() + ".json")
try {
  # Node copies DistributionConfig exactly as saved (PowerShell's JSON round trip can change arrays).
  node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync(process.argv[1],'utf8')).DistributionConfig;if(c.DefaultCacheBehavior.TargetOriginId!=='logiwise-ec2')throw new Error('not the EC2 config');fs.writeFileSync(process.argv[2],JSON.stringify(c))" $Saved $tmp
  if ($LASTEXITCODE -ne 0) { throw "$Saved is not the EC2 config." }
  $etag = & $aws cloudfront get-distribution-config --id E2PFBBY6EEYF02 --profile $Profile --query "ETag" --output text
  & $aws cloudfront update-distribution --id E2PFBBY6EEYF02 --if-match $etag --distribution-config "file://$tmp" --profile $Profile --query "Distribution.Status" --output text
  if ($LASTEXITCODE -ne 0) { throw "update failed" }
} finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
& $aws cloudfront wait distribution-deployed --id E2PFBBY6EEYF02 --profile $Profile
& $aws cloudfront get-distribution --id E2PFBBY6EEYF02 --profile $Profile --query "Distribution.[Status,DistributionConfig.DefaultCacheBehavior.TargetOriginId,DistributionConfig.Origins.Items[0].DomainName]" --output text
