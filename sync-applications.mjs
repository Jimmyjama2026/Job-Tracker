import { open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const stages = new Set(["Applied", "Response", "Assessment", "Interview", "Offer", "Rejected", "Withdrawn", "Closed"]);
const identifier = /^[\w.-]+$/;
const field = /^[^\r\n|<>]+$/;
const key = (company, role) => JSON.stringify([company, role].map(value =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
));

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().startsWith(value);
}

function marker(line, name) {
  return line.match(new RegExp("<!-- " + name + ": ([\\w.-]+) -->"))?.[1];
}

export function mergeApplicationScan(markdown, { scan, messages, corrections = [] }) {
  if (!validDate(scan?.from) || !validDate(scan?.through) || scan.from > scan.through ||
      scan.complete !== true || !Array.isArray(messages) || !Array.isArray(corrections)) {
    throw new Error("Provide a fully paginated scan with valid from and through dates.");
  }
  const newline = markdown.includes("\r\n") ? "\r\n" : "\n";
  const [intro, ...sections] = markdown.replaceAll("\r\n", "\n").split(/^## /m);
  const summary = intro.trimEnd().split("\n");
  const separator = summary.indexOf("| --- | --- | --- |");
  if (separator < 0) throw new Error("The tracker is missing its application summary table.");
  const records = [];
  const headings = new Map();
  const seen = new Set();
  for (const section of sections) {
    const [heading, ...lines] = section.trimEnd().split("\n");
    if (headings.has(heading)) throw new Error("The tracker contains duplicate section headings.");
    headings.set(heading, lines);
    for (const line of lines) {
      const id = marker(line, "gmail-message");
      if (id) seen.add(id);
    }
  }
  for (let index = separator + 1; index < summary.length; index++) {
    const row = summary[index].match(/^\| (.+?) \| (.+?) \| (.+?) \|$/);
    if (!row) break;
    const [, company, role, stage] = row;
    const lines = headings.get(company + " · " + role);
    if (!lines) throw new Error("An application summary row is missing its timeline.");
    records.push({ company, role, stage, lines, index });
  }

  function setStage(record, stage) {
    record.stage = stage;
    summary[record.index] = `| ${record.company} | ${record.role} | ${stage} |`;
  }

  for (const correction of corrections) {
    const { company, role, stage } = correction;
    const matches = records.filter(record => record.company === company && record.role === role);
    if (matches.length !== 1 || !(stage === null || stages.has(stage))) {
      throw new Error("Each correction must identify one application and supply a valid stage or null.");
    }
    const [record] = matches;
    const previous = record.lines.findIndex(line => line.startsWith("<!-- manual-stage: "));
    if (previous >= 0) record.lines.splice(previous, 1);
    if (stage) {
      record.lines.push(`<!-- manual-stage: ${stage} -->`);
      setStage(record, stage);
    } else {
      const latest = record.lines
        .map(line => line.match(/^- (\d{4}-\d{2}-\d{2}) · ([^·]+?) · /))
        .filter(match => match && stages.has(match[2]))
        .sort((a, b) => b[1].localeCompare(a[1]))[0];
      setStage(record, latest?.[2] ?? "Needs review");
    }
  }

  for (const message of [...messages].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const { id, date, stage, company, role, url, threadId, requisitionId } = message;
    if (typeof id !== "string" || !identifier.test(id) || !validDate(date) ||
        date < scan.from || date > scan.through ||
        typeof url !== "string" || !/^https:\/\/mail\.google\.com\/[^\s)<>]+$/.test(url) ||
        [threadId, requisitionId].some(value => value != null &&
          (typeof value !== "string" || !identifier.test(value)))) {
      throw new Error("Each message needs a valid Gmail ID, in-range date, and Gmail link.");
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const named = [company, role].every(value => typeof value === "string" && value.trim() &&
      field.test(value) && !value.includes(" · "));
    const eligible = records.filter(record => record.stage !== "Needs review");
    const withMarker = (name, value) => value ? eligible.filter(record =>
      record.lines.some(line => marker(line, name) === value)) : [];
    const byThread = withMarker("gmail-thread", threadId);
    const byRequisition = withMarker("requisition", requisitionId);
    const exact = named ? eligible.filter(record => key(record.company, record.role) === key(company, role)) : [];
    const identified = [...new Set([...byThread, ...byRequisition])];
    const candidates = identified.length ? identified : exact;
    const conflict = identified.length === 1 && named &&
      key(identified[0].company, identified[0].role) !== key(company, role);
    let record = candidates.length === 1 && !conflict ? candidates[0] : null;
    if (message.review !== true && !record && !candidates.length && named && stage === "Applied" &&
        !headings.has(company + " · " + role)) {
      const lines = [""];
      const index = separator + 1 + records.length;
      summary.splice(index, 0, "");
      record = { company, role, stage, lines, index };
      records.push(record);
      headings.set(company + " · " + role, lines);
      setStage(record, stage);
    }

    const metadata = ` <!-- gmail-message: ${id} -->` +
      (threadId ? ` <!-- gmail-thread: ${threadId} -->` : "") +
      (requisitionId ? ` <!-- requisition: ${requisitionId} -->` : "");
    const link = `[Gmail](${url})${metadata}`;
    if (!record || !stages.has(stage) || message.review === true) {
      if (!headings.has("Gmail review queue")) headings.set("Gmail review queue", [""]);
      const label = named ? ` (${company} · ${role})` : "";
      headings.get("Gmail review queue").push(`- ${date} · ${stages.has(stage) ? stage : "Needs review"}${label} · ${link}`);
      continue;
    }

    const event = `- ${date} · ${stage} · ${link}`;
    const firstEarlier = record.lines.findIndex(line => /^- \d{4}-\d{2}-\d{2} · /.test(line) &&
      line.slice(2, 12) < date);
    const newestDate = record.lines.reduce((newest, line) => {
      const day = line.match(/^- (\d{4}-\d{2}-\d{2}) · /)?.[1];
      return day && day > newest ? day : newest;
    }, "");
    record.lines.splice(firstEarlier < 0 ? record.lines.length : firstEarlier, 0, event);
    if (date > newestDate && !record.lines.some(line => line.startsWith("<!-- manual-stage: "))) {
      setStage(record, stage);
    }
  }

  const coverage = `<!-- gmail-scan: ${scan.from} through ${scan.through} -->`;
  if (!summary.includes(coverage)) {
    const table = summary.indexOf("| Company | Role | Stage |");
    summary.splice(table < 0 ? 1 : table, 0, coverage);
  }
  return [summary.join("\n").trimEnd(), ...Array.from(headings, ([heading, lines]) =>
    ["## " + heading, ...lines].join("\n").trimEnd()
  )].join("\n\n").concat("\n").replaceAll("\n", newline);
}

async function main() {
  const [batchPath, trackerPath = fileURLToPath(new URL("./private/applications.md", import.meta.url))] = process.argv.slice(2);
  if (!batchPath) throw new Error("Usage: node sync-applications.mjs <scan.json> [applications.md]");
  const batch = JSON.parse(await readFile(batchPath, "utf8"));
  const tracker = resolve(trackerPath);
  const lock = await open(tracker + ".sync-lock", "wx");
  const temporary = tracker + ".sync-new";
  try {
    const before = await readFile(tracker, "utf8");
    const after = mergeApplicationScan(before, batch);
    if (after !== before) {
      await writeFile(temporary, after, { flag: "wx" });
      try {
        if (await readFile(tracker, "utf8") !== before) throw new Error("The tracker changed during sync. Retry the batch.");
        await rename(temporary, tracker);
      } catch (error) {
        await unlink(temporary);
        throw error;
      }
    }
    console.log(`Applied Gmail scan coverage from ${batch.scan.from} through ${batch.scan.through}.`);
  } finally {
    await lock.close();
    await unlink(tracker + ".sync-lock");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
