import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const temporaryDirectory = await mkdtemp(
  path.join(tmpdir(), "picnic-mcp-package-"),
);

try {
  const { stdout } = await exec(
    "npm",
    ["pack", "--json", "--pack-destination", temporaryDirectory],
    { cwd: process.cwd() },
  );
  const [{ filename }] = JSON.parse(stdout);
  const tarball = path.join(temporaryDirectory, filename);
  const installation = path.join(temporaryDirectory, "installation");

  await exec(
    "npm",
    ["install", "--ignore-scripts", "--prefix", installation, tarball],
    { cwd: process.cwd() },
  );

  const packageDirectory = path.join(
    installation,
    "node_modules",
    "picnic-mcp",
  );
  const packageJson = JSON.parse(
    await readFile(path.join(packageDirectory, "package.json"), "utf8"),
  );

  await Promise.all([
    access(path.join(packageDirectory, "dist", "index.js")),
    access(path.join(packageDirectory, "dist", "server.js")),
    access(path.join(packageDirectory, "scripts", "get-auth-key.mjs")),
    access(path.join(packageDirectory, ".env.example")),
  ]);

  if (packageJson.scripts?.["get-auth-key"] !== "node scripts/get-auth-key.mjs") {
    throw new Error("Published get-auth-key command is invalid.");
  }
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
