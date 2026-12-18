import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { runHttpSmokeTests } from "./cloud-smoke.mjs";

const backendDirectory = fileURLToPath(new URL(".", import.meta.url));
const serverProcess = spawn(process.execPath, ["local.mjs"], {
  cwd: backendDirectory,
  env: { ...process.env, PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});

let startupOutput = "";

try {
  const apiBaseUrl = await new Promise((resolve, reject) => {
    const startupTimeout = setTimeout(() => {
      reject(new Error("Timed out while starting the local API"));
    }, 10_000);

    serverProcess.stdout.on("data", (chunk) => {
      startupOutput += chunk.toString();
      const addressMatch = startupOutput.match(
        /WarmRoute API listening at (http:\/\/127\.0\.0\.1:\d+)/,
      );

      if (addressMatch) {
        clearTimeout(startupTimeout);
        resolve(addressMatch[1]);
      }
    });

    serverProcess.once("error", (error) => {
      clearTimeout(startupTimeout);
      reject(error);
    });

    serverProcess.once("exit", (code) => {
      clearTimeout(startupTimeout);
      reject(new Error(`Local API exited before startup (exit code ${code})`));
    });
  });

  console.log(`Running HTTP smoke tests against ${apiBaseUrl}`);
  await runHttpSmokeTests(apiBaseUrl);
} finally {
  serverProcess.kill();
  await once(serverProcess, "exit").catch(() => {});
}
