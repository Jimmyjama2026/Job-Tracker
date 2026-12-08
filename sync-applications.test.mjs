import assert from "node:assert/strict";
import test from "node:test";
import { mergeApplicationScan } from "./sync-applications.mjs";

const tracker = `# Applications

| Company | Role | Stage |
| --- | --- | --- |
| Acme | Engineering Intern | Interview |
| Acme | Design Intern | Applied |

## Acme · Engineering Intern

- 2026-11-18 · Interview · [Gmail](https://mail.google.com/mail/#all/interview) <!-- gmail-message: interview -->

## Acme · Design Intern

- 2026-11-17 · Applied · [Gmail](https://mail.google.com/mail/#all/design) <!-- gmail-message: design -->
`;
const scan = { from: "2026-11-14", through: "2026-11-20", complete: true };
const message = (id, date, stage, fields = {}) => ({
  id, date, stage, url: "https://mail.google.com/mail/#all/" + id, ...fields,
});

test("repeated scans keep one event, review row, and coverage marker", () => {
  const batch = { scan, messages: [
    message("older", "2026-11-14", "Applied", { company: "Acme", role: "Engineering Intern", threadId: "engineering" }),
    message("ambiguous", "2026-11-19", "Interview", { company: "Acme" }),
    message("new", "2026-11-16", "Applied", { company: "Example", role: "Intern", threadId: "example" }),
    message("later", "2026-11-20", "Assessment", { threadId: "example" }),
  ] };
  const merged = mergeApplicationScan(tracker, batch);
  assert.match(merged, /\| Acme \| Engineering Intern \| Interview \|/);
  assert.match(merged, /\| Acme \| Design Intern \| Applied \|/);
  assert.match(merged, /\| Example \| Intern \| Assessment \|/);
  assert.match(merged, /## Gmail review queue\n\n- 2026-11-19.*gmail-message: ambiguous/);
  assert.ok(merged.indexOf("gmail-message: interview") < merged.indexOf("gmail-message: older"));
  assert.equal(mergeApplicationScan(merged, batch), merged);
});

test("preserves stage corrections until cleared and rejects incomplete scans", () => {
  const correction = { company: "Acme", role: "Engineering Intern", stage: "Withdrawn" };
  const corrected = mergeApplicationScan(tracker, { scan, messages: [], corrections: [correction] });
  const updated = mergeApplicationScan(corrected, { scan, messages: [
    message("offer", "2026-11-20", "Offer", { company: correction.company, role: correction.role }),
  ] });
  assert.match(updated, /\| Acme \| Engineering Intern \| Withdrawn \|/);
  const cleared = mergeApplicationScan(updated, { scan, messages: [], corrections: [{ ...correction, stage: null }] });
  assert.match(cleared, /\| Acme \| Engineering Intern \| Offer \|/);
  assert.throws(() => mergeApplicationScan(tracker, { scan: { ...scan, complete: false }, messages: [] }), /fully paginated/);
});
