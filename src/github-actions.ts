export interface WorkflowJob {
  id: string;
  name?: string;
  needs: string[];
}

export interface GitHubActionsWorkflow {
  name?: string;
  jobs: WorkflowJob[];
}

const JOB_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const ENTRY = /^(?:([A-Za-z_][A-Za-z0-9_-]*)|"([A-Za-z_][A-Za-z0-9_-]*)"|'([A-Za-z_][A-Za-z0-9_-]*)')\s*:\s*(.*)$/;

function stripComment(line: string): string {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (quote === '"' && ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if ((ch === '"' || ch === "'") && (i === 0 || /[\s:[,]/.test(line[i - 1]))) {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function scalar(value: string): string {
  const text = value.trim();
  if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  if (text.startsWith('"') && text.endsWith('"')) {
    try { return JSON.parse(text); } catch { throw new Error("Unsupported quoted workflow value: " + text); }
  }
  return text;
}

function parseName(value: string): string {
  if (/^[&*!{|>\[]/.test(value)) throw new Error("Unsupported workflow name: " + value);
  return scalar(value);
}

export function isGitHubActionsSource(text: string): boolean {
  return /^(?:jobs|"jobs"|'jobs')[ \t]*:/m.test(text.replace(/^\uFEFF/, ""));
}

/** Reads the block-mapping subset used by workflow job definitions, not steps. */
export function parseGitHubActions(yaml: string): GitHubActionsWorkflow {
  const workflow: GitHubActionsWorkflow = { jobs: [] };
  let inJobs = false;
  let jobIndent: number | undefined;
  let propertyIndent: number | undefined;
  let job: WorkflowJob | undefined;
  let blockNeeds = false;
  let sawBlockNeed = false;
  let inlineNeeds: string | undefined;

  const addNeeds = (value: string): void => {
    const isList = value.startsWith("[") && value.endsWith("]");
    const values = isList ? value.slice(1, -1).split(",") : [value];
    if (isList && !values[values.length - 1].trim()) values.pop();
    for (const item of values) {
      const id = scalar(item);
      if (!JOB_ID.test(id)) throw new Error("Unsupported workflow needs value: " + item);
      if (!job!.needs.includes(id)) job!.needs.push(id);
    }
  };

  for (const raw of yaml.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const indent = raw.search(/\S/);
    const line = stripComment(raw.trim());
    if (!line) continue;
    if (inlineNeeds !== undefined) {
      if (indent <= propertyIndent! && line !== "]") throw new Error("Unclosed workflow needs list");
      inlineNeeds += " " + line;
      if (line.endsWith("]")) {
        addNeeds(inlineNeeds);
        inlineNeeds = undefined;
      }
      continue;
    }

    if (blockNeeds && job && propertyIndent !== undefined && indent >= propertyIndent && /^-\s+/.test(line)) {
      addNeeds(line.replace(/^-\s+/, ""));
      sawBlockNeed = true;
      continue;
    }
    if (blockNeeds) {
      if (!sawBlockNeed || indent > propertyIndent!) throw new Error("Expected a workflow needs list");
      blockNeeds = false;
    }

    const entry = ENTRY.exec(line);
    const key = entry?.[1] || entry?.[2] || entry?.[3];
    const value = entry?.[4] ?? "";
    if (indent === 0) {
      if (key === "jobs" && value) throw new Error("Expected a block mapping for workflow jobs");
      inJobs = key === "jobs";
      if (key === "name") workflow.name = parseName(value);
      continue;
    }
    if (!inJobs) continue;
    if (jobIndent === undefined) jobIndent = indent;
    if (indent === jobIndent) {
      if (!key || !JOB_ID.test(key) || value) throw new Error("Unsupported workflow job: " + line);
      if (workflow.jobs.some(item => item.id === key)) throw new Error("Duplicate workflow job: " + key);
      job = { id: key, needs: [] };
      workflow.jobs.push(job);
      propertyIndent = undefined;
      continue;
    }
    if (!job || indent < jobIndent) throw new Error("Invalid workflow job indentation");
    if (propertyIndent === undefined) propertyIndent = indent;
    if (indent !== propertyIndent) continue;
    if (/^(<<|"<<"|'<<')\s*:/.test(line)) throw new Error("Unsupported workflow job merge key");
    if (!entry) throw new Error("Unsupported workflow job property: " + line);
    if (key === "name") job.name = parseName(value);
    if (key === "needs") {
      if (!value) {
        blockNeeds = true;
        sawBlockNeed = false;
      } else if (value.startsWith("[") && !value.endsWith("]")) inlineNeeds = value;
      else addNeeds(value);
    }
  }

  if (inlineNeeds !== undefined) throw new Error("Unclosed workflow needs list");
  if (blockNeeds && !sawBlockNeed) throw new Error("Expected a workflow needs list");
  return workflow;
}

function escapeLabel(value: string): string {
  return value.replace(/[\r\n\t]/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function convertGitHubActionsToWirepulse(yaml: string, options: { title?: string } = {}): string {
  const { name, jobs } = parseGitHubActions(yaml);
  if (!jobs.length) throw new Error("No GitHub Actions jobs found. Expected a top-level jobs: block.");
  const title = (name || options.title || "GitHub Actions Workflow").replace(/[\r\n\t]/g, " ");
  const out = ['title: "' + title + '"', "subtitle: GitHub Actions workflow", "theme: auto", "direction: LR", ""];
  for (const job of jobs) {
    out.push('node ' + job.id + ' label="' + escapeLabel(job.name || job.id) + '" icon=box color=cyan');
  }
  out.push("");
  const ids = new Set(jobs.map(job => job.id));
  for (const job of jobs) {
    for (const need of job.needs) {
      if (!ids.has(need)) throw new Error("Unknown workflow dependency: " + need);
      out.push('edge ' + need + ' -> ' + job.id + ' "needs" flow=packet color=cyan');
    }
  }
  return out.join("\n") + "\n";
}
