import { z } from "zod";
import { zodToJsonSchema, RepoParamsSchema, normalizeRepoParams } from "../schemas.js";
import { githubRequest } from "../client.js";
import { summarizeWorkflow, summarizeWorkflowRun, summarizeWorkflowJob, summarizeArtifact, tailLog, extractSmartJobLog } from "../helpers.js";

export const ListWorkflowsSchema = RepoParamsSchema.extend({
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of workflows per page (default: 10, max: 100)"),
});

export const ListWorkflowRunsSchema = RepoParamsSchema.extend({
  workflow_id: z.union([z.string(), z.number()]).optional().describe("Workflow ID number or workflow YAML file name (e.g. 'ci.yml', 'release.yaml')"),
  branch: z.string().optional().describe("Filter runs by head branch name (e.g. 'main', 'feature/auth')"),
  event: z.string().optional().describe("Filter runs by triggering event type (e.g. 'push', 'pull_request', 'workflow_dispatch')"),
  status: z
    .enum(["completed", "action_required", "cancelled", "failure", "neutral", "skipped", "stale", "success", "timed_out", "in_progress", "queued", "requested", "waiting"])
    .optional()
    .describe("Filter runs by execution status or conclusion (e.g. 'completed', 'success', 'failure', 'in_progress', 'queued')"),
  actor: z.string().optional().describe("Filter workflow runs triggered by a specific GitHub username"),
  created: z.string().optional().describe("Filter workflow runs created with date query (e.g. '>2026-10-01' or '2026-10-01..2026-10-15')"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of workflow runs per page (default: 10, max: 100)"),
});

export const GetWorkflowRunSchema = RepoParamsSchema.extend({
  run_id: z.number().describe("Unique numeric identifier of the workflow run"),
});

export const ListWorkflowRunJobsSchema = RepoParamsSchema.extend({
  run_id: z.number().describe("Unique numeric identifier of the workflow run"),
  filter: z.enum(["latest", "all"]).optional().default("latest").describe("Filter jobs: 'latest' (latest execution attempt) or 'all' (all attempts)"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of jobs per page (default: 10, max: 100)"),
});

export const GetJobLogsSchema = RepoParamsSchema.extend({
  job_id: z.number().optional().describe("Unique numeric identifier of the job (optional if run_id is provided)"),
  run_id: z.number().optional().describe("Workflow run ID: auto-resolves the failing job and extracts its trace log in 1 turn without requiring a prior list_jobs call"),
  workflow_run_id: z.number().optional().describe("Alias for run_id"),
  tail_lines: z.number().optional().default(200).describe("Number of trailing log lines to return to preserve LLM token context (default: 200)"),
  strip_ansi: z.boolean().optional().default(true).describe("Strip ANSI color/escape sequences from build logs to eliminate token overhead (default: true)"),
  smart_failure: z.boolean().optional().default(true).describe("Scan for failure anchor (error, panic, FAIL) and return failure block plus teardown tail (default: true)"),
});

export const TriggerWorkflowSchema = RepoParamsSchema.extend({
  workflow_id: z.union([z.string(), z.number()]).describe("Workflow ID or YAML filename containing a workflow_dispatch trigger (e.g. 'deploy.yml')"),
  ref: z.string().describe("Git branch or tag name on which to run the workflow (e.g. 'main')"),
  inputs: z.record(z.any()).optional().describe("Input parameters dictionary matching workflow_dispatch input definitions"),
});

export const CancelWorkflowRunSchema = RepoParamsSchema.extend({
  run_id: z.number().describe("Numeric identifier of the active workflow run to cancel"),
});

export const RerunWorkflowSchema = RepoParamsSchema.extend({
  run_id: z.number().describe("Numeric identifier of the completed or failed workflow run to re-run"),
});

export const ListWorkflowRunArtifactsSchema = RepoParamsSchema.extend({
  run_id: z.number().describe("Unique numeric identifier of the workflow run"),
  page: z.number().optional().default(1).describe("Page number for pagination (default: 1)"),
  per_page: z.number().min(1).max(100).optional().default(10).describe("Number of artifacts per page (default: 10, max: 100)"),
});

export const GetWorkflowRunArtifactSchema = RepoParamsSchema.extend({
  artifact_id: z.number().describe("Unique numeric identifier of the artifact"),
});

export const actionTools = [
  {
    name: "list_workflows",
    description: "List GitHub Actions CI/CD workflow files configured in a repository (.github/workflows). Use to discover workflow names and IDs before triggering or inspecting runs.",
    inputSchema: zodToJsonSchema(ListWorkflowsSchema),
  },
  {
    name: "list_workflow_run_artifacts",
    description: "List artifacts produced by a specific GitHub Actions workflow run, including file size, download archive URLs, and expiration timestamps. Use to discover generated build outputs, test logs, or release binaries.",
    inputSchema: zodToJsonSchema(ListWorkflowRunArtifactsSchema),
  },
  {
    name: "get_workflow_run_artifact",
    description: "Retrieve metadata and download archive URL for a specific GitHub Actions build artifact by its numeric artifact ID. Use when downloading build deliverables or inspecting individual artifacts.",
    inputSchema: zodToJsonSchema(GetWorkflowRunArtifactSchema),
  },
  {
    name: "list_workflow_runs",
    description: "List workflow execution runs with status, conclusion ('success', 'failure'), triggering event, and commit SHA. Use to check CI/CD pipeline health or find run IDs.",
    inputSchema: zodToJsonSchema(ListWorkflowRunsSchema),
  },
  {
    name: "get_workflow_run",
    description: "Get detailed status, timing, and conclusion for a specific workflow execution run. Use when monitoring CI pipeline completion.",
    inputSchema: zodToJsonSchema(GetWorkflowRunSchema),
  },
  {
    name: "list_workflow_run_jobs",
    description: "List all individual jobs and step breakdown within a workflow run. Use to identify which specific job or step failed during a build.",
    inputSchema: zodToJsonSchema(ListWorkflowRunJobsSchema),
  },
  {
    name: "get_job_logs",
    description: "Fetch plain text execution logs for an Actions job with smart failure extraction and ANSI stripping. Behavioral safety: scans for errors/panics to extract failure blocks and trims massive logs to preserve LLM token context.",
    inputSchema: zodToJsonSchema(GetJobLogsSchema),
  },
  {
    name: "trigger_workflow",
    description: "Dispatch a workflow run on a branch or tag via workflow_dispatch event with custom inputs. Requires write permissions and GITHUB_READ_ONLY=false. The target workflow file must define a workflow_dispatch trigger.",
    inputSchema: zodToJsonSchema(TriggerWorkflowSchema),
    mutating: true,
  },
  {
    name: "cancel_workflow_run",
    description: "Cancel a queued or currently executing GitHub Actions workflow run. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(CancelWorkflowRunSchema),
    mutating: true,
  },
  {
    name: "rerun_workflow",
    description: "Re-execute all jobs in a completed or failed GitHub Actions workflow run. Requires write permissions and GITHUB_READ_ONLY=false.",
    inputSchema: zodToJsonSchema(RerunWorkflowSchema),
    mutating: true,
  },
];

export const actionHandlers = {
  list_workflows: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListWorkflowsSchema.parse(args);
    const q = new URLSearchParams({
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/repos/${owner}/${repo}/actions/workflows?${q.toString()}`);
    return {
      total_count: res.total_count,
      workflows: (res.workflows || []).map(summarizeWorkflow),
    };
  },

  list_workflow_runs: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListWorkflowRunsSchema.parse(args);
    const q = new URLSearchParams({
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    if (parsed.branch) q.set("branch", parsed.branch);
    if (parsed.event) q.set("event", parsed.event);
    if (parsed.status) q.set("status", parsed.status);
    if (parsed.actor) q.set("actor", parsed.actor);
    if (parsed.created) q.set("created", parsed.created);

    const endpoint = parsed.workflow_id
      ? `/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(parsed.workflow_id)}/runs?${q.toString()}`
      : `/repos/${owner}/${repo}/actions/runs?${q.toString()}`;

    const res = await githubRequest(endpoint);
    return {
      total_count: res.total_count,
      workflow_runs: (res.workflow_runs || []).map(summarizeWorkflowRun),
    };
  },

  get_workflow_run: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = GetWorkflowRunSchema.parse(args);
    const res = await githubRequest(`/repos/${owner}/${repo}/actions/runs/${parsed.run_id}`);
    return summarizeWorkflowRun(res);
  },

  list_workflow_run_jobs: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListWorkflowRunJobsSchema.parse(args);
    const q = new URLSearchParams({
      filter: parsed.filter,
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/repos/${owner}/${repo}/actions/runs/${parsed.run_id}/jobs?${q.toString()}`);
    return {
      total_count: res.total_count,
      jobs: (res.jobs || []).map(summarizeWorkflowJob),
    };
  },

  get_job_logs: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = GetJobLogsSchema.parse(args);
    let jobId = parsed.job_id;
    let resolvedJobName = null;

    if (!jobId && (parsed.run_id || parsed.workflow_run_id)) {
      const runId = parsed.run_id || parsed.workflow_run_id;
      const jobsRes = await githubRequest(`/repos/${owner}/${repo}/actions/runs/${runId}/jobs?per_page=50`);
      const jobs = jobsRes.jobs || [];
      const failedJob = jobs.find((j) => j.conclusion === "failure" || j.conclusion === "timed_out") ||
                        jobs.find((j) => j.status === "completed") ||
                        jobs[0];
      if (!failedJob) {
        throw new Error(`No jobs found for workflow run ${runId}`);
      }
      jobId = failedJob.id;
      resolvedJobName = failedJob.name;
    }

    if (!jobId) {
      throw new Error("Either 'job_id' or 'run_id' must be provided to get_job_logs.");
    }

    const rawLogs = await githubRequest(
      `/repos/${owner}/${repo}/actions/jobs/${jobId}/logs`,
      {
        redirect: "follow",
      },
      "text"
    );
    return {
      job_id: jobId,
      ...(resolvedJobName ? { job_name: resolvedJobName } : {}),
      logs: extractSmartJobLog(rawLogs, {
        tail_lines: parsed.tail_lines,
        strip_ansi: parsed.strip_ansi,
        smart_failure: parsed.smart_failure,
      }),
    };
  },

  trigger_workflow: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = TriggerWorkflowSchema.parse(args);
    const body = {
      ref: parsed.ref,
      ...(parsed.inputs ? { inputs: parsed.inputs } : {}),
    };
    return await githubRequest(
      `/repos/${owner}/${repo}/actions/workflows/${encodeURIComponent(parsed.workflow_id)}/dispatches`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
  },

  cancel_workflow_run: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = CancelWorkflowRunSchema.parse(args);
    return await githubRequest(`/repos/${owner}/${repo}/actions/runs/${parsed.run_id}/cancel`, {
      method: "POST",
    });
  },

  rerun_workflow: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = RerunWorkflowSchema.parse(args);
    return await githubRequest(`/repos/${owner}/${repo}/actions/runs/${parsed.run_id}/rerun`, {
      method: "POST",
    });
  },

  list_workflow_run_artifacts: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = ListWorkflowRunArtifactsSchema.parse(args);
    const q = new URLSearchParams({
      page: parsed.page.toString(),
      per_page: parsed.per_page.toString(),
    });
    const res = await githubRequest(`/repos/${owner}/${repo}/actions/runs/${parsed.run_id}/artifacts?${q.toString()}`);
    return {
      total_count: res.total_count,
      artifacts: (res.artifacts || []).map(summarizeArtifact),
    };
  },

  get_workflow_run_artifact: async (args) => {
    const { owner, repo } = normalizeRepoParams(args);
    const parsed = GetWorkflowRunArtifactSchema.parse(args);
    const res = await githubRequest(`/repos/${owner}/${repo}/actions/artifacts/${parsed.artifact_id}`);
    return summarizeArtifact(res);
  },
};
