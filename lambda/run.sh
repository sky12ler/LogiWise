#!/bin/sh
# Lambda handler for the Web Adapter (AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap).
# .next/cache in the package links to /tmp/next-cache, the only writable folder on Lambda.
mkdir -p /tmp/next-cache
exec node start.mjs
