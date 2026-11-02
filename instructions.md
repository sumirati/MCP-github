# GitHub MCP Server Usage Guide

## Repository Identifiers
Always supply both `owner` and `repo` parameters:
- `owner`: GitHub user or organization name (e.g. `"sumirati"` or `"google"`)
- `repo`: Repository name (e.g. `"mcp-github"`)

## Fast-Path Action Reference (Skip Discovery)
You can call `github_execute_action` directly on Turn 1 for routine operations without running `github_find_actions` first:

| Action | Required Parameters (`*`) & Common Options | Purpose |
| :--- | :--- | :--- |
| `list_issues` | `owner*`, `repo*`, `state` ('open'/'closed'/'all'), `labels`, `per_page: 10`, `fields` | Query & filter issues |
| `get_issue` | `owner*`, `repo*`, `issue_number*`, `fields` | Get single issue details |
| `search_issues` | `q*` (or `query*`), `owner`, `repo`, `sort`, `per_page: 10`, `fields` | Full-text search across issues & PRs |
| `create_issue` | `owner*`, `repo*`, `title*`, `body`, `labels`, `assignees` | Open new issue |
| `create_issue_comment` | `owner*`, `repo*`, `issue_number*`, `body*` | Comment or post test verification on issue/PR |
| `list_pull_requests` | `owner*`, `repo*`, `state` ('open'/'closed'/'all'), `per_page: 10`, `fields` | List pull requests |
| `get_pull_request` | `owner*`, `repo*`, `pull_number*`, `fields` | Inspect PR status, checks & branch refs |
| `get_pull_request_diff`| `owner*`, `repo*`, `pull_number*`, `max_lines: 400`, `include_lockfiles` | Inspect PR code diffs |
| `create_pull_request` | `owner*`, `repo*`, `title*`, `head*`, `base*`, `body`, `draft` | Open new PR |
| `merge_pull_request` | `owner*`, `repo*`, `pull_number*`, `merge_method` ('squash'/'merge'/'rebase') | Merge pull request |
| `list_workflow_runs` | `owner*`, `repo*`, `status`, `branch`, `per_page: 10` | Inspect CI workflow runs |
| `get_job_logs` | `owner*`, `repo*`, `job_id` or `run_id*`, `smart_failure: true`, `tail_lines: 200` | Extract error logs & stack traces in 1 turn |
| `trigger_workflow` | `owner*`, `repo*`, `workflow_id*`, `ref*`, `inputs` | Dispatch workflow run |
| `create_commit` | `owner*`, `repo*`, `branch*`, `message*`, `files: [{ path*, content*, action* }]*` | Atomic multi-file remote commit |
| `get_release` | `owner*`, `repo*`, `tag` or `release_id` (defaults to latest), `fields` | Get release details |
| `create_repository` | `name*`, `description`, `private`, `import_url`, `import_vcs` | Create or import new repository |

*Semantic aliases (`search_issue`, `get_pr`, `get_mr`, `get_job_trace`, `run_pipeline`, `create_issue_note`, `push_files`, etc.) are automatically resolved by the server.*

## Issues & Discussions
- **Issue Numbering**: Use the repository-scoped issue `number` (e.g. `14` for `#14`).
- **Comments & Updates**: Use `create_issue_comment` to record execution updates, bug triage notes, or PR discussion comments.
- **Labels & Milestones**: Pass `labels` as an array `["bug", "p1"]` or comma-separated string `"bug, p1"`. Pass `milestone` as the integer milestone `number` (use `list_milestones` to resolve milestone numbers).

## Pull Requests
- **Creating PRs**: Use `create_pull_request` with `head` (source branch e.g. `"feature/auth"`), `base` (target branch e.g. `"main"`), `title`, and markdown `body`.
- **Reviewing PRs**:
  1. Call `get_pull_request` with `pull_number` to inspect mergeability (`clean`, `dirty`, `unstable`), head/base branch refs, and metadata.
  2. Call `get_pull_request_diff` with `pull_number` and `max_lines: 400` to review unified code patches without context blowout.
- **Merging**: Use `merge_pull_request` with `merge_method: "squash" | "merge" | "rebase"`.

## GitHub Actions & CI Observability
- **Checking Run Status**: Call `list_workflow_runs` to inspect execution state (`conclusion`: `success`, `failure`, `cancelled`, or `status`: `in_progress`).
- **Diagnosing CI Failures (1-Turn Auto-Resolution)**:
  - You can pass `run_id` (or `workflow_run_id`) directly to `get_job_logs` without knowing the `job_id`: it automatically locates the failing job and extracts its tail log trace.
  - Or target a specific job with `job_id`. By default, `smart_failure: true` and `strip_ansi: true` automatically scan for failure anchors (errors, panics, assertion failures) and return the failure block and teardown tail without context blowout.
- **Artifacts**: Inspect built packages or logs with `list_workflow_run_artifacts` and `get_workflow_run_artifact`.

## Releases & Version Delivery
- **Releases**: Use `create_release` with `tag_name` (e.g. `"v2.1.0"`), `name`, `body` (markdown release notes), and optional `draft` or `prerelease` flags.
- **Tags & Branches**: Use `create_branch` or `create_tag` to pin releases to specific commit SHAs.

## Atomic Multi-File Commits
- **Batch Commits without Local Git**: When creating, modifying, or deleting multiple files simultaneously (e.g. refactoring code and updating documentation together), do **NOT** invoke `create_or_update_file` in a loop.
- **Use `create_commit` (or `push_files`)**: Provide `branch`, `message`, and an array `files: [{ path: "src/file1.js", content: "..." }, { path: "docs/old.md", action: "delete" }]`. This constructs a single atomic Git commit via GitHub's Git Trees / Git Database API directly on the remote branch without local git cloning.

## Daily Drivers & Token Economy
- **Code Inspection (Outline First)**: Always prefer `get_file_contents` to inspect files without cloning.
  - Set `outline_only: true` on initial file inspection to extract function, class, and method symbol signatures with line numbers in ~50-100 tokens.
  - Follow up with `start_line` and `end_line` (e.g. lines 120–160) to inspect only the targeted function implementation.
- **Commit Inspection**: Use `get_commit` with `max_diff_lines` and optional `path` filter.
- **Smart Diff & Lockfile Truncation**: `get_commit` and `get_pull_request_diff` automatically collapse noisy dependency lockfiles (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `go.sum`, `Cargo.lock`, `bun.lock`, `bun.lockb`, `flake.lock`, `*.min.js`) via `ignore_lockfiles: true` by default. Pass `include_lockfiles: true` (or `ignore_lockfiles: false`) if you explicitly need to inspect lockfile changes.
- **Conservative Pagination**: All list actions default to `per_page: 10` (max: 100) to protect LLM context windows and prevent token waste.
- **Default High-Density Markdown Format**: Discovery (`github_find_actions`), execution (`github_execute_action`), file inspection (`get_file_contents`), repository info (`get_repository`), commit inspection (`get_commit`), and job logs (`get_job_logs`) default to `format: "markdown"`, yielding significant token reduction over raw JSON.
- **Dynamic Discovery**: For all other platform actions (collaborators, variables, webhooks, security alerts), use `github_find_actions(query: "...")` to look up parameter signatures before invoking `github_execute_action`.
