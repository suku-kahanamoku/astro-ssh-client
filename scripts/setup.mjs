import {
  accessSync,
  constants,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";

if (process.argv.length > 4)
  throw new Error(
    "Použití: npm run setup -- [adresář projektů] [cesta k opencode]",
  );
const [workspace = join(homedir(), "Workspace"), binary = "opencode"] =
  process.argv.slice(2);
const candidates = binary.includes("/")
  ? [resolve(binary)]
  : (process.env.PATH ?? "").split(delimiter).map((dir) => join(dir, binary));
const executable = candidates.find((path) => {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
});
if (!executable)
  throw new Error(
    "OpenCode nebyl nalezen. Zadej cestu k programu jako druhý argument.",
  );
if (!statSync(workspace).isDirectory())
  throw new Error("Workspace musí být adresář.");
const root = realpathSync(workspace);
if (root === "/" || /["\r\n]/.test(root + executable))
  throw new Error("Zkontroluj cesty pro .env.");
accessSync(root, constants.R_OK | constants.X_OK);
writeFileSync(
  ".env",
  'OPENCODE_PATH="' +
    resolve(executable) +
    '"\nWORKSPACE_PATH="' +
    root +
    '"\n',
  { flag: "wx", mode: 0o600 },
);
console.log("Vytvořen .env. Další změny cest proveď přímo v tomto souboru.");
