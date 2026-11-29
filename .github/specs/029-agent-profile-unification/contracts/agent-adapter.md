# Agent Adapter Contract

The adapter is a Claude Code plugin rooted at `agents/`.

```json
{
  "name": "lightspeed-agents",
  "version": "1.0.0",
  "description": "LightSpeed organisation agent profiles.",
  "author": {
    "name": "LightSpeed Team"
  },
  "agents": ["./example.agent.md"]
}
```

Rules:

- Every listed path starts with `./` and names a Markdown file under `agents/`.
- The list is explicit and complete for active profiles. A thin platform adapter may map a canonical prompt to platform-specific fields without copying the prompt body.
- Every exported profile with an explicit `tools` list must resolve at least one Claude Code tool; unknown identifiers do not count.
- The key replaces default agent scanning, so legacy reference documents are excluded.
- No profile is copied or symlinked into another source tree.
- Plugin-unsupported frontmatter is moved to supported plugin configuration.
- The pinned platform validator exits 0.

The root marketplace contains:

```json
{
  "name": "lightspeed-agent-marketplace",
  "owner": {
    "name": "LightSpeed Team"
  },
  "plugins": [
    {
      "name": "lightspeed-agents",
      "source": "./agents"
    }
  ]
}
```
