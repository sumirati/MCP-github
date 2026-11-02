import { repositoryTools, repositoryHandlers } from "./tools/repositories.js";
import { commitTools, commitHandlers } from "./tools/commits.js";
import { pullRequestTools, pullRequestHandlers } from "./tools/pull-requests.js";
import { issueTools, issueHandlers } from "./tools/issues.js";
import { milestoneTools, milestoneHandlers } from "./tools/milestones.js";
import { collaboratorTools, collaboratorHandlers } from "./tools/collaborators.js";
import { variableTools, variableHandlers } from "./tools/variables.js";
import { gistTools, gistHandlers } from "./tools/gists.js";
import { actionTools, actionHandlers } from "./tools/actions.js";
import { releaseTools, releaseHandlers } from "./tools/releases.js";
import { userTools, userHandlers } from "./tools/user.js";
import { extendedTools, extendedHandlers } from "./tools/extended.js";
import { projectOutput, jsonToMarkdown } from "./helpers.js";
import { isReadOnly } from "./client.js";

// Domain classification mapping
function getDomainForTool(name) {
  if (name.includes("topic") || name.includes("webhook") || name.includes("hook")) return "webhooks";
  if (name.includes("dependabot") || name.includes("alert") || name.includes("security")) return "security";
  if (name.includes("status") && name.includes("commit")) return "commits";
  if (name.includes("gist")) return "gists";
  if (name.includes("variable") || name.includes("secret")) return "variables";
  if (name.includes("collaborator") || name.includes("permission")) return "collaborators";
  if (name.includes("milestone")) return "milestones";
  if (name.includes("pull_request") || name.includes("review")) return "pull-requests";
  if (name.includes("issue") || name.includes("label")) return "issues";
  if (name.includes("workflow") || name.includes("job") || name.includes("run") || name.includes("artifact")) return "actions";
  if (name.includes("release") || name.includes("tag")) return "releases";
  if (name.includes("commit")) return "commits";
  if (name.includes("user") || name.includes("organization") || name.includes("health") || name.includes("team")) return "user";
  return "repositories";
}

// Assemble all action modules
const RAW_MODULES = [
  { tools: repositoryTools, handlers: repositoryHandlers, defaultDomain: "repositories" },
  { tools: commitTools, handlers: commitHandlers, defaultDomain: "commits" },
  { tools: pullRequestTools, handlers: pullRequestHandlers, defaultDomain: "pull-requests" },
  { tools: issueTools, handlers: issueHandlers, defaultDomain: "issues" },
  { tools: milestoneTools, handlers: milestoneHandlers, defaultDomain: "milestones" },
  { tools: collaboratorTools, handlers: collaboratorHandlers, defaultDomain: "collaborators" },
  { tools: variableTools, handlers: variableHandlers, defaultDomain: "variables" },
  { tools: gistTools, handlers: gistHandlers, defaultDomain: "gists" },
  { tools: actionTools, handlers: actionHandlers, defaultDomain: "actions" },
  { tools: releaseTools, handlers: releaseHandlers, defaultDomain: "releases" },
  { tools: userTools, handlers: userHandlers, defaultDomain: "user" },
  { tools: extendedTools, handlers: extendedHandlers, defaultDomain: "extended" },
];

export const ACTION_CATALOG = new Map();

for (const mod of RAW_MODULES) {
  for (const tool of mod.tools) {
    const domain = mod.defaultDomain === "extended" ? getDomainForTool(tool.name) : mod.defaultDomain;
    ACTION_CATALOG.set(tool.name, {
      name: tool.name,
      domain,
      description: tool.description,
      inputSchema: tool.inputSchema,
      mutating: Boolean(tool.mutating),
      handler: mod.handlers[tool.name],
    });
  }
}

const DOMAIN_ALIASES = {
  repos: "repositories",
  repo: "repositories",
  repository: "repositories",
  pr: "pull-requests",
  prs: "pull-requests",
  pull_requests: "pull-requests",
  pulls: "pull-requests",
  issue: "issues",
  members: "collaborators",
  member: "collaborators",
  collaborator: "collaborators",
  vars: "variables",
  secrets: "variables",
  gist: "gists",
  ci: "actions",
  workflow: "actions",
  workflows: "actions",
  artifact: "actions",
  artifacts: "actions",
  tags: "releases",
  tag: "releases",
  users: "user",
  webhook: "webhooks",
  hooks: "webhooks",
  alerts: "security",
  dependabot: "security",
  system: "user",
  health: "user",
  diagnostics: "user",
  protection: "repositories",
  branch_protection: "repositories",
  org: "user",
  orgs: "user",
  organization: "user",
  organizations: "user",
  teams: "user",
  team: "user",
};

export const ACTION_ALIASES = {
  // Issues & Comments
  search_issue: "search_issues",
  search_prs: "search_issues",
  search_pull_requests: "search_issues",
  find_issues: "search_issues",
  get_issue_comments: "list_issue_comments",
  get_comments: "list_issue_comments",
  add_issue_comment: "create_issue_comment",
  post_issue_comment: "create_issue_comment",
  comment_issue: "create_issue_comment",

  // Pull Requests
  get_pr: "get_pull_request",
  get_mr: "get_pull_request",
  list_prs: "list_pull_requests",
  list_mrs: "list_pull_requests",
  create_pr: "create_pull_request",
  create_mr: "create_pull_request",
  merge_pr: "merge_pull_request",
  merge_mr: "merge_pull_request",
  get_pr_diff: "get_pull_request_diff",
  get_mr_diff: "get_pull_request_diff",

  // Repositories & Commits
  create_repo: "create_repository",
  create_project: "create_repository",
  get_repo: "get_repository",
  get_project: "get_repository",
  list_repos: "list_accessible_repositories",
  list_projects: "list_accessible_repositories",
  get_commits: "list_commits",
  get_branches: "list_branches",
  get_tags: "list_tags",

  // Actions & CI
  get_job_trace: "get_job_logs",
  get_job_log: "get_job_logs",
  get_workflow_logs: "get_job_logs",
  run_workflow: "trigger_workflow",
  trigger_pipeline: "trigger_workflow",
  run_pipeline: "trigger_workflow",
  list_pipeline_runs: "list_workflow_runs",
  cancel_pipeline: "cancel_workflow_run",
  rerun_pipeline: "rerun_workflow",

  // Releases
  get_latest_release: "get_release",
  publish_release: "create_release",
};

/**
 * Normalizes parameter schema into a token-efficient summary format.
 */
function extractParameterSummary(inputSchema) {
  if (!inputSchema || !inputSchema.properties) {
    return { required: [], properties: {} };
  }
  const required = inputSchema.required || [];
  const properties = {};
  for (const [key, prop] of Object.entries(inputSchema.properties)) {
    properties[key] = {
      type: prop.type || (prop.enum ? "enum" : "any"),
      ...(prop.description ? { description: prop.description } : {}),
      ...(prop.enum ? { enum: prop.enum } : {}),
      ...(prop.default !== undefined ? { default: prop.default } : {}),
    };
  }
  return { required, properties };
}

function formatCompactParamSignature(parameters) {
  if (!parameters || !parameters.properties) return "-";
  const reqSet = new Set(parameters.required || []);
  const keys = Object.keys(parameters.properties);
  if (keys.length === 0) return "-";
  const sorted = [
    ...keys.filter((k) => reqSet.has(k)).map((k) => `\`${k}*\``),
    ...keys.filter((k) => !reqSet.has(k)).map((k) => `\`${k}?\``),
  ];
  return sorted.join(", ");
}

function formatActionsAsMarkdown(result) {
  if (result.message) {
    let md = `## GitHub Action Catalog\n\n${result.message}\n\n`;
    if (result.fast_path_actions && Array.isArray(result.fast_path_actions)) {
      md += `### Fast-Path Daily Driver Actions (Invoke directly via github_execute_action)\n\n`;
      md += `| Action | Domain | Parameters (\`*\` = required) | Description |\n`;
      md += `| :--- | :--- | :--- | :--- |\n`;
      for (const a of result.fast_path_actions) {
        const paramsSig = formatCompactParamSignature(a.parameters);
        const desc = (a.description || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
        md += `| \`${a.action}\` | ${a.domain} | ${paramsSig} | ${desc} |\n`;
      }
      md += `\n`;
    }
    md += `### Available Domains\n\n`;
    for (const [d, count] of Object.entries(result.available_domains || {})) {
      md += `- **${d}**: ${count} actions\n`;
    }
    return md;
  }

  let md = `### GitHub Actions (${result.total_matches} total matches, showing ${result.returned_actions})\n\n`;
  md += `| Action | Domain | Mutating | Parameters (\`*\` = required) | Description |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- |\n`;
  for (const a of result.actions) {
    const mut = a.mutating ? "Yes" : "No";
    const paramsSig = formatCompactParamSignature(a.parameters);
    const desc = (a.description || "").replace(/\|/g, "\\|").replace(/\n/g, " ");
    md += `| \`${a.action}\` | ${a.domain} | ${mut} | ${paramsSig} | ${desc} |\n`;
  }
  return md;
}

/**
 * Searches the action catalog.
 * Supports keyword search, domain filtering, and format toggle ('json' | 'markdown').
 */
export function findActions(queryOrOpts = "", domain = "", format = "markdown") {
  const query = typeof queryOrOpts === "object" ? queryOrOpts.query : queryOrOpts;
  const targetDomainStr = typeof queryOrOpts === "object" ? queryOrOpts.domain : domain;
  const outputFormat = typeof queryOrOpts === "object" ? queryOrOpts.format || "markdown" : format;

  let actions = Array.from(ACTION_CATALOG.values());

  const targetDomain = targetDomainStr ? (DOMAIN_ALIASES[targetDomainStr.toLowerCase()] || targetDomainStr.toLowerCase()) : null;
  if (targetDomain) {
    actions = actions.filter((a) => a.domain.toLowerCase() === targetDomain);
  }

  if (query && query.trim() !== "") {
    const tokens = query.toLowerCase().trim().split(/\s+/);
    actions = actions.filter((a) => {
      const searchSpace = `${a.name} ${a.domain} ${a.description}`.toLowerCase();
      return tokens.every((token) => searchSpace.includes(token));
    });
  }

  // If no filters were provided, return curated top daily drivers directly to eliminate 1-turn discovery tax
  if (!query && !targetDomainStr) {
    const TOP_DAILY_DRIVERS = [
      "list_issues",
      "get_issue",
      "search_issues",
      "create_issue_comment",
      "list_pull_requests",
      "get_pull_request",
      "get_pull_request_diff",
      "create_pull_request",
      "list_commits",
      "get_commit",
      "get_file_contents",
      "get_repository",
      "get_job_logs",
      "list_workflow_runs",
      "get_release",
      "list_releases",
    ];
    const topMatches = TOP_DAILY_DRIVERS.map((name) => ACTION_CATALOG.get(name))
      .filter(Boolean)
      .map((a) => ({
        action: a.name,
        domain: a.domain,
        mutating: a.mutating,
        description: a.description,
        parameters: extractParameterSummary(a.inputSchema),
      }));

    const domainCounts = {};
    for (const a of Array.from(ACTION_CATALOG.values())) {
      domainCounts[a.domain] = (domainCounts[a.domain] || 0) + 1;
    }

    const curatedResult = {
      message: `GitHub Action Catalog (${ACTION_CATALOG.size} actions across ${Object.keys(domainCounts).length} domains). Below are the top ${topMatches.length} daily driver action signatures. For domain-specific actions, pass domain (e.g. 'collaborators', 'webhooks', 'variables') or a keyword query.`,
      total_matches: ACTION_CATALOG.size,
      returned_actions: topMatches.length,
      actions: topMatches,
      fast_path_actions: topMatches,
      available_domains: domainCounts,
    };
    return outputFormat === "markdown" ? formatActionsAsMarkdown(curatedResult) : curatedResult;
  }

  // Cap results at 15 matches with full schemas to preserve token budget
  const matches = actions.slice(0, 15).map((a) => ({
    action: a.name,
    domain: a.domain,
    mutating: a.mutating,
    description: a.description,
    parameters: extractParameterSummary(a.inputSchema),
  }));

  const result = {
    total_matches: actions.length,
    returned_actions: matches.length,
    actions: matches,
    ...(actions.length > 15 ? { notice: `${actions.length - 15} additional actions matched. Refine your query string for narrower results.` } : {}),
  };

  return outputFormat === "markdown" ? formatActionsAsMarkdown(result) : result;
}

/**
 * Dispatches action execution with safety guards and output compression.
 */
export async function executeAction(actionName, params = {}, options = {}) {
  const resolvedName = ACTION_ALIASES[actionName] || actionName;
  const actionDef = ACTION_CATALOG.get(resolvedName);
  if (!actionDef) {
    const available = Array.from(ACTION_CATALOG.keys())
      .filter((k) => k.includes(actionName) || actionName.includes(k.split("_")[0]))
      .slice(0, 5);
    const suggestion = available.length > 0 ? ` Did you mean: ${available.join(", ")}?` : "";
    throw new Error(`Unknown GitHub action: '${actionName}'.${suggestion} Use github_find_actions to search the catalog.`);
  }

  if (isReadOnly() && actionDef.mutating) {
    throw new Error(
      `GitHub MCP server is running in read-only mode (GITHUB_READ_ONLY=true). Action '${actionName}' is a mutating operation and cannot be executed.`
    );
  }

  const rawResult = await actionDef.handler(params);
  // Apply token compression output projection
  const finalResult = projectOutput(rawResult);
  const defaultFormat = process.env.MCP_OUTPUT_FORMAT === "json" ? "json" : "markdown";
  const requestedFormat = (typeof options === "string" ? options : options?.format) || (params && params.format) || defaultFormat;
  if (requestedFormat === "markdown") {
    return jsonToMarkdown(finalResult, resolvedName);
  }
  return finalResult;
}

/**
 * Returns all tools across all domains (for full dump / legacy mode)
 */
export function getAllTools() {
  const available = isReadOnly()
    ? Array.from(ACTION_CATALOG.values()).filter((t) => !t.mutating)
    : Array.from(ACTION_CATALOG.values());

  return available.map((entry) => ({
    name: entry.name,
    title:
      entry.name
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" "),
    description: entry.description,
    inputSchema: entry.inputSchema,
    annotations: {
      readOnlyHint: !entry.mutating,
      destructiveHint: entry.name.startsWith("delete_") || entry.name.startsWith("remove_"),
      idempotentHint: !entry.mutating,
      openWorldHint: false,
    },
    mutating: entry.mutating,
  }));
}
