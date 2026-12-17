import { readFile } from "node:fs/promises";
import { join } from "node:path";

const id = process.argv[2];
if (!id || !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) {
  console.error("Usage: npm run diagnostics -- <error-reference-uuid>");
  process.exitCode = 1;
} else {
  try {
    const record = JSON.parse(await readFile(join(process.cwd(), ".data", "generation-failures", `${id}.json`), "utf8"));
    console.log(JSON.stringify(record, null, 2));
  } catch {
    console.error("Diagnostic record not found or unavailable.");
    process.exitCode = 1;
  }
}
