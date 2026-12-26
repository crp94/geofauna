import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The font files are cached for a year under these names, so a name must match
// its content, and fonts.css, the preload list and the folder must agree.
const root = process.cwd();
const dir = join(root, "public/fonts");
const css = readFileSync(join(root, "src/app/fonts.css"), "utf8");
const page = readFileSync(join(root, "src/views/SiteDocument.tsx"), "utf8");

const files = readdirSync(dir).filter((name) => name.endsWith(".woff2")).sort();
const used = Array.from(css.matchAll(/url\("\/fonts\/([^"]+)"\)/g)).map((m) => m[1]).sort();
assert.ok(files.length > 0, "public/fonts must hold the font files");
assert.deepEqual(used, files, "fonts.css and public/fonts must list the same files");

for (const name of files) {
  const hash = createHash("sha256").update(readFileSync(join(dir, name))).digest("hex").slice(0, 8);
  assert.ok(name.endsWith(`-${hash}.woff2`), `${name} changed: rename it to end in ${hash}`);
}

const preloaded = Array.from(page.matchAll(/"([^"/]+\.woff2)"/g)).map((m) => m[1]).sort();
const latin = files.filter((name) => /-latin-[0-9a-f]{8}\.woff2$/.test(name));
assert.deepEqual(preloaded, latin, "SiteDocument must preload exactly the Latin files");

assert.ok(!/https?:\/\//.test(css), "fonts.css must not load anything from another site");

console.log(`✓ verifyFonts: ${files.length} font files, ${preloaded.length} preloaded`);
