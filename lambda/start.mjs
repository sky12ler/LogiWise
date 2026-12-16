// Starts the LogiWise Next.js server on AWS Lambda (behind the Lambda Web Adapter).
// Lambda can't hold SecureString parameters as environment variables, so the secrets are read
// from SSM Parameter Store here, put into this process's environment, and only then the server
// starts. Secret values are never printed; only their names appear in errors.
import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";

const names = (process.env.SSM_PARAMETERS ?? "").split(",").map((name) => name.trim()).filter(Boolean);

if (names.length) {
  // SSM_REGION: where the parameters live, when the function runs in another region. One copy of each secret.
  const client = new SSMClient({ maxAttempts: 3, region: process.env.SSM_REGION?.trim() || undefined });
  const values = new Map();
  // GetParameters takes at most 10 names per call.
  for (let i = 0; i < names.length; i += 10) {
    const reply = await client.send(new GetParametersCommand({ Names: names.slice(i, i + 10), WithDecryption: true }));
    if (reply.InvalidParameters?.length) throw new Error(`Missing SSM parameters: ${reply.InvalidParameters.join(", ")}`);
    for (const parameter of reply.Parameters ?? []) values.set(parameter.Name, parameter.Value ?? "");
  }
  for (const name of names) {
    // The environment variable is the last part of the parameter name, e.g. /logiwise/GOOGLE_GMAIL_CLIENT_ID.
    const key = name.slice(name.lastIndexOf("/") + 1);
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`Unexpected SSM parameter name: ${name}`);
    process.env[key] = values.get(name) ?? "";
  }
}

await import("./server.js");
