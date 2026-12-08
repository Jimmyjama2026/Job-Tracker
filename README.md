# Internship Pipeline

The [public dashboard](https://jimmyjama2026.github.io/Job-Tracker/) deploys from `new-test` through GitHub Actions. Run `node build-pages.mjs` to preview the same public build in `public-pages/index.html`. The build packages the shareable template with an empty tracker and the two browser scripts.

Open dashboard.template.html to view the shareable dashboard without personal history. Run node refresh-dashboard.mjs to build dashboard.html from private/applications.md. Open dashboard.html for your personal view.

Keep your résumé, profile seed, and application history in private/. The generated dashboard embeds personal application records and is ignored by Git. Browser uploads and profile edits stay in browser storage. New résumé uploads require updating the profile fields if details changed.

The curated matching list filters by published graduation windows. **Find internships** searches an editable list of public Greenhouse boards, ranks Summer 2027 and term-unconfirmed listings, and shows match evidence and search coverage.

Use **Mark applied** on a saved posting to add it to the pipeline in this browser. The dashboard combines it with a later Gmail confirmation when the employer and role identify a unique match.

For Gmail sync, ask Codex to sync applications from a chosen date using the connected Gmail account. See the batch format in [plan.md](plan.md). After a successful merge, run `node refresh-dashboard.mjs` to update the dashboard.

See plan.md and roadmap.md for project scope.
