(() => {
  const form = document.getElementById("discovery");
  const status = document.getElementById("discovery-status");
  const listings = document.getElementById("listings");
  const button = form.querySelector("button");
  const defaults = new Map([["vercel", "Vercel"], ["scaleai", "Scale AI"]]);
  const skills = [
    "AWS", "Azure", "C#", "C++", "CSS", "Docker", "Figma", "Git", "Go (Golang)",
    "HTML", "Java", "JavaScript", "Kotlin", "Kubernetes", "Linux", "Machine learning",
    "MongoDB", "Node.js", "PostgreSQL", "Python", "React", "REST APIs", "Ruby", "Rust",
    "Software development", "SQL", "Swift", "Tableau", "TensorFlow", "TypeScript"
  ];
  const aliases = new Map([
    ["go (golang)", ["golang"]],
    ["node.js", ["node.js", "nodejs"]],
    ["postgresql", ["postgresql", "postgres"]],
    ["rest apis", ["rest api", "rest apis"]]
  ]);
  const season = "(summer|spring|fall|autumn|winter)";
  const year = "(20\\d{2}|['’]\\d{2})";
  const seasonFirst = new RegExp("\\b" + season + "[\\s/-]+(?:of\\s+)?" + year + "\\b", "gi");
  const yearFirst = new RegExp("(?<!\\w)" + year + "[\\s/-]+" + season + "\\b", "gi");
  const priorInternship = /\b(?:prior|previous|one or more|at least one)\s+(?:(?:technical|relevant)\s+)?internship(?:s| experience)?\b/i;
  let searchResult;

  function descriptionText(html) {
    const textarea = document.createElement("textarea");
    let text = typeof html === "string" ? html : "";
    for (let i = 0; i < 2; i++) {
      // Greenhouse descriptions may contain both HTML tags and escaped markup.
      textarea.innerHTML = text.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      text = textarea.value;
    }
    return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  }

  function explicitTerms(text) {
    const terms = [];
    for (const [, name, year] of text.matchAll(seasonFirst)) terms.push([name, year]);
    for (const [, year, name] of text.matchAll(yearFirst)) terms.push([name, year]);
    return terms;
  }

  function classifyTerm(title, description) {
    const titleTerms = explicitTerms(title);
    if (!titleTerms.length && (/\b(?:spring|fall|autumn|winter)\b/i.test(title) ||
        /\b20(?!27)\d{2}\b/.test(title))) return "other";
    const terms = titleTerms.length ? titleTerms : explicitTerms(description);
    if (terms.length) {
      return terms.some(([name, year]) => name.toLowerCase() === "summer" &&
        (year === "2027" || /['’]27/.test(year))) ? "summer" : "other";
    }
    return "unconfirmed";
  }

  function canonicalPosting(url) {
    const canonical = new URL(url);
    canonical.hash = "";
    for (const key of [...canonical.searchParams.keys()]) {
      if (/^(?:utm_.*|gh_src)$/i.test(key)) canonical.searchParams.delete(key);
    }
    canonical.searchParams.sort();
    return canonical.href;
  }

  function preparePosting(company, job, keywords) {
    const title = typeof job?.title === "string" ? job.title : "";
    if (!/\bintern(?:ship)?s?\b/i.test(title) || !title.toLowerCase().includes(keywords)) return null;
    let url;
    try { url = new URL(job.absolute_url); } catch { return null; }
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const description = descriptionText(job.content);
    const term = classifyTerm(title, description);
    if (term === "other") return null;
    return { company, job, description, term, url };
  }

  function skillAliases(skill) {
    return aliases.get(skill.toLowerCase()) || [skill.toLowerCase()];
  }

  function hasSkill(text, alias) {
    const escaped = alias.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, "\\$&");
    return new RegExp("(?<![\\w+#])" + escaped + "(?![\\w+#])", "i").test(text);
  }

  function confirmedSkills(value) {
    return new Set(String(value || "").split(",")
      .map(skill => skill.trim().toLowerCase()).filter(Boolean).flatMap(skillAliases));
  }

  function scorePosting(description, profile) {
    const profileSkills = confirmedSkills(profile?.skills);
    const projectSkills = confirmedSkills(profile?.projectSkills);
    const recognized = skills.filter(skill => skillAliases(skill).some(alias => hasSkill(description, alias)));
    const matches = recognized.filter(skill => skillAliases(skill)
      .some(alias => profileSkills.has(alias) || projectSkills.has(alias)));
    const projectMatches = matches.filter(skill => skillAliases(skill).some(alias => projectSkills.has(alias)));
    const gaps = recognized.filter(skill => !matches.includes(skill));
    const callsForInternship = priorInternship.test(description);
    const experienceMatches = profile?.experience === "prior internship";
    const hasEvidence = Boolean(profileSkills.size || projectSkills.size ||
      (callsForInternship && (experienceMatches || profile?.experience === "projects")));
    const criteriaCount = recognized.length + Number(callsForInternship);
    const matchedCount = matches.length + Number(callsForInternship && experienceMatches);
    return {
      score: hasEvidence && criteriaCount ? Math.round(100 * matchedCount / criteriaCount) : null,
      matches, projectMatches, gaps, callsForInternship, experienceMatches
    };
  }

  function renderResults() {
    const profile = window.getConfirmedResumeProfile?.();
    const ranked = searchResult.postings.map(posting => ({
      ...posting, ...scorePosting(posting.description, profile)
    })).sort((a, b) => Number(b.term === "summer") - Number(a.term === "summer")
      || (b.score ?? -1) - (a.score ?? -1) || a.job.title.localeCompare(b.job.title));

    listings.replaceChildren();
    for (const result of ranked) {
      const { company, job, url, term, score, matches, projectMatches, gaps, callsForInternship, experienceMatches } = result;
      const item = document.createElement("li");
      const posting = document.createElement("a");
      posting.href = url.href;
      posting.textContent = job.title;
      const save = document.createElement("button");
      save.type = "button";
      save.textContent = "Save internship";
      save.onclick = () => {
        if (window.saveShortlistPosting({ company, role: job.title, url: url.href })) {
          save.textContent = "Saved";
        }
      };
      const evidence = document.createElement("p");
      const experience = callsForInternship
        ? (experienceMatches ? " Prior internship: matched." : " Prior internship: unconfirmed.")
        : "";
      evidence.textContent = score === null
        ? (profile?.skills?.trim() || profile?.projectSkills?.trim()
          ? "No scoring criteria recognized in this posting."
          : "Save your profile skills to see a fit score.")
        : score + "% fit. Matched skills: " + (matches.join(", ") || "none")
          + ". Unconfirmed skills mentioned: " + (gaps.join(", ") || "none") + "."
          + (projectMatches.length ? " Project evidence: " + projectMatches.join(", ") + "." : "")
          + experience;
      item.append(posting, " · " + company + " · " + (term === "summer" ? "Summer 2027" : "Term unconfirmed")
        + " · " + (job.location?.name || "Location unlisted"), evidence, save);
      listings.append(item);
    }

    const { checked, failures, lastCheck } = searchResult;
    status.textContent = ranked.length + " matching internships. Greenhouse boards checked: "
      + (checked.join(", ") || "none") + "."
      + (failures.length ? " Unavailable: " + failures.join(", ") + "." : "")
      + " Last checked " + lastCheck.toLocaleString() + "."
      + (ranked.some(result => result.score !== null)
        ? " Fit is the share of recognized posting skills and prior-internship criteria supported by your profile, with equal weight per criterion."
        : "");
  }

  async function readJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Board unavailable");
    return response.json();
  }

  async function readBoard(board) {
    const url = "https://boards-api.greenhouse.io/v1/boards/" + encodeURIComponent(board);
    const [listing, details] = await Promise.all([
      readJson(url + "/jobs?content=true"),
      defaults.has(board) ? null : readJson(url).catch(() => null)
    ]);
    const { jobs } = listing;
    if (!Array.isArray(jobs)) throw new Error("Invalid board response");
    const name = typeof details?.name === "string" && details.name.trim();
    return { jobs, company: defaults.get(board) || name || board };
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    const input = form.elements.board.value.trim().toLowerCase();
    const boards = input ? [...new Set(input.split(",").map(board => board.trim()).filter(Boolean))] : [...defaults.keys()];
    if (!boards.length || boards.some(board => !/^[a-z0-9][a-z0-9_-]*$/.test(board))) {
      status.textContent = "Enter valid Greenhouse board names separated by commas.";
      return;
    }
    const keywords = form.elements.keywords.value.trim().toLowerCase();
    button.disabled = true;
    searchResult = null;
    status.textContent = "Checking " + boards.length + " public Greenhouse boards…";
    listings.replaceChildren();
    try {
      const responses = await Promise.allSettled(boards.map(readBoard));
      const checked = [];
      const failures = [];
      const candidates = [];
      responses.forEach((response, index) => {
        const board = boards[index];
        if (response.status === "rejected") {
          failures.push(board);
          return;
        }
        checked.push(board);
        const { jobs, company } = response.value;
        for (const job of jobs) {
          const posting = preparePosting(company, job, keywords);
          if (posting) candidates.push(posting);
        }
      });
      candidates.sort((a, b) => Number(b.term === "summer") - Number(a.term === "summer"));
      const urls = new Set();
      const requisitions = new Set();
      const postings = candidates.filter(({ company, job, url }) => {
        const canonical = canonicalPosting(url);
        const requisition = job.requisition_id || job.internal_job_id;
        const identity = requisition && JSON.stringify([
          company.toLowerCase(), job.requisition_id ? "requisition" : "internal", String(requisition)
        ]);
        if (urls.has(canonical) || requisitions.has(identity)) return false;
        urls.add(canonical);
        if (identity) requisitions.add(identity);
        return true;
      });
      searchResult = { postings, checked, failures, lastCheck: new Date() };
      renderResults();
    } catch {
      searchResult = null;
      listings.replaceChildren();
      status.textContent = "Could not display these internship results. Try checking the boards again.";
    } finally {
      button.disabled = false;
    }
  };

  window.addEventListener("resume-profile-changed", () => {
    if (searchResult) renderResults();
  });
})();
