import PicnicClient from "picnic-api";
import readline from "readline";
import dotenv from "dotenv";

// Load .env file explicitly
const result = dotenv.config();
if (result.error) {
  console.error("Failed to load .env file:", result.error.message);
}

async function getAuthKey() {
  const email = process.env.PICNIC_EMAIL;
  const password = process.env.PICNIC_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "Missing PICNIC_EMAIL or PICNIC_PASSWORD in .env file.\n" +
        "Edit .env and add your credentials.",
    );
  }

  const client = new PicnicClient({
    countryCode: process.env.PICNIC_COUNTRY_CODE || "NL",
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

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    console.log("\nEnter the 2FA code:");
    const code = await new Promise((resolve) => {
      rl.question("> ", (answer) => resolve(answer.trim()));
    });
    rl.close();

    console.log("Verifying code...");
    const verifyResult = await client.auth.verify2FACode(code);

    if (verifyResult && verifyResult.authKey) {
      console.log("\nAuth key:", verifyResult.authKey);
      return;
    }
  }

  // Get auth key from http client
  const authKey = client.http?.authKey;

  if (authKey) {
    console.log("\nAuth key:", authKey);
  } else {
    throw new Error("No auth key received. Check your credentials.");
  }
}

getAuthKey().catch((err) => {
  console.error("\nError:", err.message);
  process.exit(1);
});
