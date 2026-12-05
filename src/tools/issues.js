import { z } from "zod";
import { zodToJsonSchema, RepoParamsSchema, normalizeRepoParams } from "../schemas.js";
import { githubRequest, formatLabels } from "../client.js";
import { summarizeIssue, filterFields } from "../helpers.js";

export const ListIssuesSchema = RepoParamsSchema.extend({
  state: z.enum(["open", "closed", "all"]).optional().default("open").describe("Filter issues by state: 'open' (default), 'closed', or 'all'"),
  labels: z.union([z.string(), z.array(z.string())]).optional().describe("Label names to filter by (comma-separated string or array of strings, e.g. 'bug,enhancement')"),
  assignee: z.string().optional().describe("Filter by assignee username, or '*' for any assigned issue, or 'none' for unassigned"),
  creator: z.string().optional().describe("Filter issues created by this GitHub username"),
  mentioned: z.string().optional().describe("Filter issues to those that mention this GitHub username directly pushed upstream"),
  milestone: z.union([z.string(), z.number()]).optional().describe("Filter by milestone number, or '*' for any milestone, or 'none' for no milestone"),
  since: z.string().optional().describe("Only show issues updated at or after this time (ISO 8601 or YYYY-MM-DDTHH:MM:SSZ)"),
  sort: z.enum(["created", "updated", "comments"]).optional().default("created").describe("Sort issues by: 'created', 'updated', or 'comments' (default: 'created')"),
  direction: z.enum(["asc", "desc"]).optional().default("desc").describe("Sort direction: 'asc' or 'desc' (default: 'desc')"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of issues per page (default: 10, max: 100)"),
  fields: z.array(z.string()).optional().describe("Selective field projection: array of specific fields to return (e.g. ['number', 'title', 'state', 'user'])"),
});

export const SearchIssuesSchema = z.object({
  q: z.string().optional().describe("Search query containing keywords and GitHub qualifiers (e.g. 'is:open author:username bug', 'repo:owner/repo error')"),
  query: z.string().optional().describe("Alias for q"),
  owner: z.string().optional().describe("Optional repository owner to restrict search scope"),
  repo: z.string().optional().describe("Optional repository name to restrict search scope"),
  sort: z.enum(["comments", "reactions", "reactions-+1", "reactions--1", "reactions-smile", "reactions-thinking_face", "reactions-heart", "reactions-tada", "interactions", "created", "updated"]).optional().default("updated").describe("Sort field (default: 'updated')"),
  order: z.enum(["asc", "desc"]).optional().default("desc").describe("Sort order (default: 'desc')"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of results per page (default: 10, max: 100)"),
  fields: z.array(z.string()).optional().describe("Selective field projection: array of specific fields to return (e.g. ['number', 'title', 'state'])"),
});

export const GetIssueSchema = RepoParamsSchema.extend({
  issue_number: z.number().describe("The issue ticket number (e.g. 42)"),
  fields: z.array(z.string()).optional().describe("Selective field projection: array of specific fields to return"),
});

export const CreateIssueSchema = RepoParamsSchema.extend({
  title: z.string().describe("Descriptive title for the issue ticket"),
  body: z.string().optional().describe("Markdown text containing detailed issue description, reproduction steps, or context"),
  assignees: z.array(z.string()).optional().describe("Array of GitHub usernames to assign to this issue"),
  labels: z.union([z.string(), z.array(z.string())]).optional().describe("Array or comma-separated string of label names to attach"),
  milestone: z.number().optional().describe("Milestone number to associate with this issue"),
});

export const UpdateIssueSchema = RepoParamsSchema.extend({
  issue_number: z.number().describe("The issue ticket number to update"),
  title: z.string().optional().describe("Updated title for the issue"),
  body: z.string().optional().describe("Updated description markdown text"),
  state: z.enum(["open", "closed"]).optional().describe("New state: 'open' or 'closed'"),
  state_reason: z.enum(["completed", "not_planned", "duplicate", "reopened"]).optional().describe("Reason for closing or reopening: 'completed', 'not_planned', 'duplicate', or 'reopened'"),
  duplicate_issue_id: z.number().optional().describe("The ID of the issue that this issue duplicates, used when marking this issue as a duplicate with state_reason: 'duplicate'"),
  assignees: z.array(z.string()).optional().describe("Updated array of assigned usernames (replaces existing assignees)"),
  labels: z.union([z.string(), z.array(z.string())]).optional().describe("Updated array of label names (replaces existing labels)"),
  milestone: z.number().nullable().optional().describe("Milestone number to associate, or null to remove milestone association"),
});

export const ListIssueCommentsSchema = RepoParamsSchema.extend({
  issue_number: z.number().describe("Issue number to retrieve comments for"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of comments per page (default: 10, max: 100)"),
});

export const CreateIssueCommentSchema = RepoParamsSchema.extend({
  issue_number: z.number().describe("Issue number to post comment on"),
  body: z.string().describe("Markdown text of the comment"),
});

export const ListLabelsSchema = RepoParamsSchema.extend({
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of labels per page (default: 10, max: 100)"),
});

export const CreateLabelSchema = RepoParamsSchema.extend({
  name: z.string().describe("Label name (e.g. 'bug', 'documentation', 'p1')"),
  color: z.string().describe("6-character hexadecimal color code without '#' symbol (e.g. 'f29513', '0075ca')"),
  description: z.string().optional().describe("Brief description explaining when this label should be applied"),
});

export const GetIssueCommentSchema = RepoParamsSchema.extend({
  comment_id: z.number().describe("The numeric ID of the issue comment to retrieve"),
});

export const issueTools = [
  {
    name: "list_issues",
    description: "Search and filter repository issue tickets with upstream indexed parameters (state, labels, assignee, creator, mentioned, milestone, since), selective field projection (fields: [...]), and capped pagination (max 100). Filters out pull requests. If the issue number is already known, prefer 'get_issue' for exact O(1) lookup.",
    inputSchema: zodToJsonSchema(ListIssuesSchema),
  },
  {
    name: "search_issues",
    description: "Search issues and pull requests across GitHub or within a repository using GitHub's issue search qualifiers (e.g. 'is:open author:username bug', 'repo:owner/repo label:security'). Supports selective field projection (fields: [...]).",
    inputSchema: zodToJsonSchema(SearchIssuesSchema),
  },
  {
    name: "get_issue",
    description: "Get full details of a specific issue ticket, including markdown body, assignees, milestone, state reason, and comment count. Supports selective field projection (fields: [...]). Use when investigating a bug report or reading issue specifications.",
    inputSchema: zodToJsonSchema(GetIssueSchema),
  },
  {
    name: "create_issue",
    description: "Create a new issue ticket in a repository with optional labels, assignees, and milestone. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(CreateIssueSchema),
    mutating: true,
  },
  {
    name: "update_issue",
    description: "Update an existing issue's title, body, state ('open'/'closed'), state reason ('completed'/'not_planned'/'duplicate'/'reopened'), duplicate_issue_id, labels, assignees, or milestone. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(UpdateIssueSchema),
    mutating: true,
  },
  {
    name: "list_issue_comments",
    description: "List discussion comments on an issue ticket chronologically. Use to read conversation history, debugging updates, or user feedback on an issue.",
    inputSchema: zodToJsonSchema(ListIssueCommentsSchema),
  },
  {
    name: "get_issue_comment",
    description: "Retrieve a specific issue comment by its numeric comment ID. Use when inspecting a direct discussion note or review reference.",
    inputSchema: zodToJsonSchema(GetIssueCommentSchema),
  },
  {
    name: "create_issue_comment",
    description: "Add a markdown comment to an issue ticket. Use to reply to discussions, log progress, or provide resolution details. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(CreateIssueCommentSchema),
    mutating: true,
  },
  {
    name: "list_labels",
    description: "List all labels configured in a repository with their names, descriptions, and hex color codes. Use to discover available tags before creating or updating issues.",
    inputSchema: zodToJsonSchema(ListLabelsSchema),
  },
  {
    name: "create_label",
    description: "Create a new label in a repository with a name, description, and 6-character hex color code. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(CreateLabelSchema),
    mutating: true,
  },
];

export const issueHandlers = {
  list_issues: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListIssuesSchema.parse(args);
    const q = new URLSearchParams({
      state: parsed.state,
      sort: parsed.sort,
      direction: parsed.direction,
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    if (parsed.assignee) q.set("assignee", parsed.assignee);
    if (parsed.creator) q.set("creator", parsed.creator);
    if (parsed.mentioned) q.set("mentioned", parsed.mentioned);
    if (parsed.milestone !== undefined) q.set("milestone", parsed.milestone.toString());
    if (parsed.since) q.set("since", parsed.since);
    if (parsed.labels) {
      const formatted = formatLabels(parsed.labels);
      if (formatted && formatted.length > 0) {
        q.set("labels", formatted.join(","));
      }
    }

    const res = await githubRequest(`/repos/${owner}/${repo}/issues?${q.toString()}`);
    const items = Array.isArray(res) ? res : res.items || [];
    // Filter out pull requests as GitHub returns PRs under issues endpoint
    const summarized = items.filter((item) => !item.pull_request).map((issue) => summarizeIssue(issue, true));
    if (parsed.fields && parsed.fields.length > 0) {
      const filtered = filterFields(summarized, parsed.fields);
      filtered._fields = parsed.fields;
      return filtered;
    }
    return summarized;
  },

  search_issues: async (args) => {
    const parsed = SearchIssuesSchema.parse(args);
    let queryStr = parsed.q || parsed.query || "";
    if (parsed.owner && parsed.repo && !queryStr.includes("repo:")) {
      queryStr = `repo:${parsed.owner}/${parsed.repo} ${queryStr}`.trim();
    }
    const q = new URLSearchParams({
      q: queryStr,
      sort: parsed.sort,
      order: parsed.order,
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/search/issues?${q.toString()}`);
    const rawItems = res.items || [];
    const summarized = rawItems.map((issue) => summarizeIssue(issue, true));
    if (parsed.fields && parsed.fields.length > 0) {
      const filtered = filterFields(summarized, parsed.fields);
      filtered._fields = parsed.fields;
      return { total_count: res.total_count, items: filtered };
    }
    return { total_count: res.total_count, items: summarized };
  },

  get_issue: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = GetIssueSchema.parse(args);
    const res = await githubRequest(`/repos/${owner}/${repo}/issues/${parsed.issue_number}`);
    const summarized = summarizeIssue(res, false);
    if (parsed.fields && parsed.fields.length > 0) {
      return filterFields(summarized, parsed.fields);
    }
    return summarized;
  },

  create_issue: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = CreateIssueSchema.parse(args);
    const body = {
      title: parsed.title,
      body: parsed.body,
      assignees: parsed.assignees,
      milestone: parsed.milestone,
    };
    if (parsed.labels) {
      body.labels = formatLabels(parsed.labels);
    }
    const res = await githubRequest(`/repos/${owner}/${repo}/issues`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    return summarizeIssue(res, false);
  },

  update_issue: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = UpdateIssueSchema.parse(args);
    const body = {};
    if (parsed.title !== undefined) body.title = parsed.title;
    if (parsed.body !== undefined) body.body = parsed.body;
    if (parsed.state !== undefined) body.state = parsed.state;
    if (parsed.state_reason !== undefined) body.state_reason = parsed.state_reason;
    if (parsed.duplicate_issue_id !== undefined) body.duplicate_issue_id = parsed.duplicate_issue_id;
    if (parsed.assignees !== undefined) body.assignees = parsed.assignees;
    if (parsed.milestone !== undefined) body.milestone = parsed.milestone;
    if (parsed.labels !== undefined) {
      body.labels = formatLabels(parsed.labels);
    }

    const res = await githubRequest(`/repos/${owner}/${repo}/issues/${parsed.issue_number}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    return summarizeIssue(res, false);
  },

  list_issue_comments: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListIssueCommentsSchema.parse(args);
    const q = new URLSearchParams({
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/repos/${owner}/${repo}/issues/${parsed.issue_number}/comments?${q.toString()}`);
    const items = Array.isArray(res) ? res : res.items || [];
    return items.map((c) => ({
      id: c.id,
      user: c.user ? c.user.login : null,
      created_at: c.created_at,
      updated_at: c.updated_at,
      body: c.body,
      html_url: c.html_url,
    }));
  },

  get_issue_comment: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = GetIssueCommentSchema.parse(args);
    const res = await githubRequest(`/repos/${owner}/${repo}/issues/comments/${parsed.comment_id}`);
    return {
      id: res.id,
      user: res.user ? res.user.login : null,
      created_at: res.created_at,
      updated_at: res.updated_at,
      body: res.body,
      html_url: res.html_url,
    };
  },

  create_issue_comment: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = CreateIssueCommentSchema.parse(args);
    const body = { body: parsed.body };
    return await githubRequest(`/repos/${owner}/${repo}/issues/${parsed.issue_number}/comments`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  list_labels: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListLabelsSchema.parse(args);
    const q = new URLSearchParams({
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/repos/${owner}/${repo}/labels?${q.toString()}`);
    const items = Array.isArray(res) ? res : res.items || [];
    return items.map((l) => ({
      id: l.id,
      name: l.name,
      color: l.color,
      description: l.description,
    }));
  },

  create_label: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = CreateLabelSchema.parse(args);
    const body = {
      name: parsed.name,
      color: parsed.color.replace(/^#/, ""),
      description: parsed.description,
    };
    return await githubRequest(`/repos/${owner}/${repo}/labels`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },
};
