import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const source = new URL("./dashboard.template.html", import.meta.url);
const output = new URL("./public-pages/", import.meta.url);
const template = await readFile(source, "utf8");

if (!/^const records=\[\];\r?$/m.test(template)) {
  throw new Error("The public dashboard template must contain an empty tracker.");
}

const html = template
  .replace(/<html\b/, '<html data-edition="public"')
  .replace(/<script src="\.\/private\/resume-data\.js"><\/script>\r?\n/, "")
  .replace("Local application tracker", "Applications and saved roles are stored in this browser.");

await mkdir(output, { recursive: true });
await Promise.all([
  writeFile(new URL("index.html", output), html),
  ...["discovery.js", "resume-match.js"].map(file =>
    copyFile(new URL(file, import.meta.url), new URL(file, output))
  ),
]);
