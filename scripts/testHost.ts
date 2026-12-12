import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const root = fileURLToPath(new URL("../", import.meta.url));
const testDirectory = path.join(root, ".vscode-test");
await mkdir(testDirectory, { recursive: true });
const run = await mkdtemp(path.join(testDirectory, "host-"));
const workspace = path.join(run, "workspace");
await mkdir(path.join(workspace, ".vscode"), { recursive: true });
await writeFile(
  path.join(workspace, ".vscode", "settings.json"),
  JSON.stringify({
    "rustedwarfaremodsupport.enablePerfLogs": true,
    "rustedwarfaremodsupport.customFileExtensions": [".rwunit"],
  }),
);
// VS Code resolves the test module format from its owning extension. A dedicated
// ESM test extension lets the same suite exercise an untouched extracted VSIX.
const probe = path.join(run, "probe");
await mkdir(probe);
await writeFile(
  path.join(probe, "package.json"),
  JSON.stringify({
    name: "rw-host-tests",
    publisher: "local",
    version: "0.0.1",
    engines: { vscode: "^1.125.0" },
    type: "module",
  }),
);
await copyFile(path.join(root, "test", "extensionHost.js"), path.join(probe, "extensionHost.js"));
console.log("VS Code smoke test profile:", run);
await runTests({
  vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH,
  version: process.env.VSCODE_TEST_VERSION || "stable",
  extensionDevelopmentPath: [process.env.VSCODE_TEST_EXTENSION_PATH || root, probe],
  extensionTestsPath: path.join(probe, "extensionHost.js"),
  launchArgs: [
    workspace,
    "--disable-extensions",
    "--disable-gpu",
    "--user-data-dir=" + path.join(run, "profile"),
    "--extensions-dir=" + path.join(run, "extensions"),
  ],
});
