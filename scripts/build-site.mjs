// GitHub Pages için saf statik site üretir: yalnızca tarayıcıda gereken dosyalar.
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "_site");
const entries = ["index.html", "css", "js"];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const entry of entries) {
  await cp(join(root, entry), join(out, entry), { recursive: true });
}

// Jekyll'in alt çizgiyle başlayan yolları yok saymasını engelle.
await writeFile(join(out, ".nojekyll"), "");

console.log(`Statik site hazır: ${out}`);
