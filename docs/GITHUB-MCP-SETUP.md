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

- **Claude Code:** follow the
  [official install guide](https://github.com/github/github-mcp-server/blob/main/docs/installation-guides/install-claude.md)
  and register it under the name `github`; check it with `claude mcp list`.
- **VS Code:** add it in your own project's `.vscode/mcp.json` (under `servers`) or your user MCP
  configuration. The plugin does not ship this repository's `.vscode/mcp.json`.
- **GitHub Copilot CLI:** it does not read `.vscode/mcp.json`. Run `/mcp add` in an interactive
  session and enter the remote (HTTP) server `https://api.githubcopilot.com/mcp/` under the name
  `github` with the header `Authorization: Bearer <token>`, or add it to `.github/mcp.json` under
  `mcpServers`.
- Supply the token from your secret store. Never commit it.

## Enable the toolsets

A server added with no toolset setting uses its default toolsets, which do not include `actions`
(and may not include every toolset a profile needs). Set them explicitly, using the names in the
table above (`default,actions` keeps the defaults and adds Actions):

- **Remote server:** send the header `X-MCP-Toolsets: issues,pull_requests` (or the URL form
  `/x/{toolset}` from the server's configuration guide).
- **Local server:** pass `--toolsets=issues,pull_requests` or set `GITHUB_TOOLSETS`.

After connecting, confirm the tools are listed (`claude mcp list`, or the tools picker in your
editor) and that every tool the profile names is present. If one is missing, the toolset is not
enabled. See the server's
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
