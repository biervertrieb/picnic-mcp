import PicnicClient from "picnic-api";
import { promises as fs } from "node:fs";
import { Writable } from "node:stream";
import readline from "node:readline/promises";

class MutedOutput extends Writable {
  muted = false;

  _write(chunk, encoding, callback) {
    if (!this.muted) {
      process.stdout.write(chunk, encoding);
    }
    callback();
  }
}

const output = new MutedOutput();
const rl = readline.createInterface({
  input: process.stdin,
  output,
  terminal: true,
});

async function promptRequired(question, { hidden = false } = {}) {
  while (true) {
    const answerPromise = rl.question(question);
    output.muted = hidden;
    const answer = await answerPromise;
    output.muted = false;
    if (hidden) process.stdout.write("\n");

    if (answer.length > 0) return answer;
    console.log("A value is required.");
  }
}

async function promptCountryCode() {
  while (true) {
    const answer = (await rl.question("Country code [NL/DE/FR] (NL): "))
      .trim()
      .toUpperCase();
    const countryCode = answer || "NL";
    if (["NL", "DE", "FR"].includes(countryCode)) return countryCode;
    console.log("Please enter NL, DE, or FR.");
  }
}

async function getAuthKey() {
  const email = (await promptRequired("Picnic email: ")).trim();
  const password = await promptRequired("Picnic password: ", { hidden: true });
  const countryCode = await promptCountryCode();

  const client = new PicnicClient({
    countryCode,
  });

  console.log("Logging in...");

  let result;
  try {
    result = await client.auth.login(email, password);
  } catch (err) {
    throw new Error(`Login failed: ${err.message}`);
  }

  // Handle 2FA if required
  if (result.second_factor_authentication_required) {
    console.log("2FA required. Sending code to your phone...");
    await client.auth.generate2FACode("SMS");

    const code = (await promptRequired("2FA code: ")).trim();

    console.log("Verifying code...");
    const verifyResult = await client.auth.verify2FACode(code);

    if (verifyResult && verifyResult.authKey) {
      return { authKey: verifyResult.authKey, countryCode };
    }
  }

  // Get auth key from http client
  const authKey = client.http?.authKey;

  if (authKey) {
    return { authKey, countryCode };
  }

  throw new Error("No auth key received. Check your credentials.");
}

try {
  const { authKey, countryCode } = await getAuthKey();
  const env = [
    `PICNIC_AUTH_KEY=${authKey}`,
    `PICNIC_COUNTRY_CODE=${countryCode}`,
    "PICNIC_API_VERSION=15",
    "",
  ].join("\n");

  await fs.writeFile(".env", env, { mode: 0o600 });
  await fs.chmod(".env", 0o600);

  console.log("\nAuth key:", authKey);
  console.log("\nCreated .env with permissions 0600.");
} catch (err) {
  console.error("\nError:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  rl.close();
}
