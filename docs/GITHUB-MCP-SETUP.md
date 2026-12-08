---
file_type: documentation
title: GitHub MCP server setup for agent profiles
description: Opt-in setup, toolsets, token scope and fallback for the agent profiles that call the GitHub MCP server.
version: 'v1.0'
last_updated: '2026-12-06'
author: LightSpeed Team
maintainer: LightSpeed Team
tags: ['agents', 'mcp', 'github', 'setup']
status: active
owners: ['LightSpeed Team']
stability: stable
domain: governance
language: 'en-GB'
---

# GitHub MCP server setup for agent profiles

The marketplace plugin ships agent profiles only. It does not install the
[GitHub MCP server](https://github.com/github/github-mcp-server), so the profiles below can read
or write GitHub only after you add the server yourself.

## Which profile needs which toolset

The profiles are listed in the [agent index](AGENT-INDEX.md) and described in the [agents README](../agents/README.md); their operating requirements are in the [agent standards](AGENT_STANDARDS.md).

Toolset ids and tool membership are from the server's README (checked 2026-12-06).

| Profile                                       | Tools it calls                                                                                                | Toolsets to enable                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `ai-team-producer`                            | `issue_read`, `list_issues`, `search_issues`, `add_issue_comment`, `pull_request_read`, `list_pull_requests`  | `issues`, `pull_requests`                       |
| `ai-team-qa`                                  | `issue_read`, `issue_write`, `search_issues`, `add_issue_comment`, `pull_request_read`                        | `issues`, `pull_requests`                       |
| `ai-team-dev`                                 | issue and pull request tools plus `create_branch`, `push_files`, `create_pull_request`, `update_pull_request` | `issues`, `pull_requests`, `repos`              |
| `address-comments`                            | `pull_request_read`, `add_reply_to_pull_request_comment`, `add_issue_comment`, `issue_read`                   | `issues`, `pull_requests`                       |
| `tech-debt-remediation-plan`                  | `issue_read`, `list_issues`, `search_issues`, `issue_write`                                                   | `issues`                                        |
| `github-actions-expert`                       | `actions_list`, `actions_get`, `get_job_logs`                                                                 | `actions`                                       |
| `prd`, `tdd-red`, `tdd-green`, `tdd-refactor` | see each profile's own prerequisite                                                                           | `issues` (`pull_requests` for the TDD profiles) |

## Add the server

```mermaid
flowchart TD
    accTitle: GitHub MCP server setup
    accDescr: Pick a profile and toolsets, add the server, supply the token, enable toolsets and confirm the profile's tools appear. If they do, run the profile; if they do not, check toolsets, read-only mode, tool filters and folder trust, then retry.
    A[Pick the profile and its toolsets] --> B[Add the server for your host]
    B --> C[Supply the token from your secret store]
    C --> D[Enable the toolsets]
    D --> E{Do the tools the profile names show up?}
    E -- yes --> F[Run the profile]
    E -- no --> G[Check toolsets, read-only mode, tool filters and folder trust]
    G --> D
```

_Setup flow: add the server, supply the token, enable toolsets, then confirm the profile's tools are listed before running it._

- **Claude Code:** follow the
  [official install guide](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-claude.md)
  and register it under the name `github`; check it with `claude mcp list`.
- **VS Code:** add it in your own project's `.vscode/mcp.json` (under `servers`) or your user MCP
  configuration. The plugin does not ship this repository's `.vscode/mcp.json`.
- **GitHub Copilot CLI:** it does not read `.vscode/mcp.json`. Add the server to `.github/mcp.json`
  under `mcpServers`, and export the token as `GITHUB_MCP_TOKEN` from your secret store. The CLI
  reads `${VAR}` references. Avoid typing the token into `/mcp add` or `--header`: the CLI saves what
  you enter in its configuration file. Set `tools` to the tools your profile needs (`["*"]` allows
  every tool):

  ```json
  {
    "mcpServers": {
      "github": {
        "type": "http",
        "url": "https://api.githubcopilot.com/mcp/",
        "headers": { "Authorization": "Bearer ${GITHUB_MCP_TOKEN}" },
        "tools": ["issue_read", "issue_write", "list_issues", "search_issues", "add_issue_comment"]
      }
    }
  }
  ```

- Supply the token from your secret store. Never commit it.

## Enable the toolsets

A server added with no toolset setting uses its default toolsets, which do not include `actions`
(and may not include every toolset a profile needs). Set them explicitly, using the names in the
table above (`default,actions` keeps the defaults and adds Actions):

- **Remote server:** send the header `X-MCP-Toolsets: issues,pull_requests` (or the URL form
  `/x/{toolset}` from the server's configuration guide).
- **Local server:** pass `--toolsets=issues,pull_requests` or set `GITHUB_TOOLSETS`.

After connecting, confirm the tools are listed: in Claude Code run `/mcp` in a session and select the
server to see its tools; in an editor use the tools picker. If a tool a profile names is missing, check four
causes before concluding anything: the toolset is not enabled, read-only mode is on (it removes every write
tool, and enabling the toolset does not bring them back), or a tool filter excludes it, or (Copilot CLI) the project folder is not trusted, so `.github/mcp.json` is not loaded: confirm trust for the folder, or in prompt mode (`copilot -p`) set `GITHUB_COPILOT_PROMPT_MODE_WORKSPACE_MCP=true`. Do not turn off a
read-only restriction that was set on purpose. See the server's
[configuration guide](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md).

## Token

The server's documentation names the `repo` scope for a personal access token, and a classic token
reaches every repository its owner can. A fine-grained token limited to the target repository is a
narrower option the documentation does not list, so confirm it can do what the profile needs
before relying on it. Prefer a read-only token for the profiles that only read.

## When the server is unavailable

Say so. Continue with the steps that need no GitHub access, never claim an issue, comment, branch
or pull request was read or created, and ask the user for the missing content (an issue body, a
diff, a log excerpt) instead of guessing.
