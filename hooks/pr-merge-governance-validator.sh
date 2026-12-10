#!/bin/bash

# PR merge governance validator hook
# Blocks merges without: (1) correct template, (2) linked issues
# Portable governance guardrail for the LightSpeed .github repository
#
# References:
# - AGENTS.md: PR template routing by branch prefix
# - CLAUDE.md: Branch naming and PR governance rules
# - docs/BRANCHING_STRATEGY.md: Complete branching rules
#
# Reads hook input from stdin

set -e

# Parse hook input from stdin
hook_input=$(cat)
command=$(echo "$hook_input" | jq -r '.tool_input.command // ""')

# Only validate gh pr merge commands
if ! echo "$command" | grep -q "gh pr merge"; then
  exit 0
fi

# gh pr merge accepts a number, URL or branch. Extract the explicit target so
# the hook validates THAT PR, not whatever PR belongs to the current branch.
merge_target=$(printf '%s' "$command" \
  | sed -nE 's/.*gh[[:space:]]+pr[[:space:]]+merge[[:space:]]+([^[:space:]]+).*/\1/p')
case "$merge_target" in -*) merge_target="" ;; esac

if [ -n "$merge_target" ]; then
  # Use the trailing digits of a PR URL as the display label; gh resolves the target.
  pr_number=$(printf '%s' "$merge_target" | grep -oE '[0-9]+$' | head -1)
  if [ -z "$pr_number" ]; then
    pr_number="$merge_target"
  fi
  pr_json=$(gh pr view "$merge_target" --json body,headRefName --jq . 2>/dev/null || echo "")
else
  # No explicit target: validate the current branch's PR.
  pr_number=$(gh pr view --json number --jq '.number' 2>/dev/null || echo "")
  if [ -z "$pr_number" ]; then
    # Not in a PR context, let it through
    exit 0
  fi
  pr_json=$(gh pr view "$pr_number" --json body,headRefName --jq . 2>/dev/null || echo "")
fi

if [ -z "$pr_json" ]; then
  # Fail closed: a governance gate must not allow a merge it could not verify.
  stop_reason="PR merge blocked: could not fetch PR details for PR #$pr_number"
  system_message="⛔ PR #$pr_number merge blocked - governance rules could not be verified because GitHub data was unavailable. Retry once access is restored."
  jq -n --arg stopReason "$stop_reason" --arg systemMessage "$system_message" \
    '{continue: false, stopReason: $stopReason, systemMessage: $systemMessage}'
  exit 0
fi

pr_body=$(echo "$pr_json" | jq -r '.body // ""')
pr_branch=$(echo "$pr_json" | jq -r '.headRefName // ""')

# Extract branch prefix (e.g., "feat" from "feat/issue-triage")
branch_prefix=$(echo "$pr_branch" | cut -d'/' -f1)

# ─────────────────────────────────────────────────────────────────────────────
# Validation Check 1: Template Correctness
# Maps branch prefix to expected template signature sections per AGENTS.md
# ─────────────────────────────────────────────────────────────────────────────

template_valid=false

case "$branch_prefix" in
  feat|feature|perf|api|design|a11y|ux|i18n|ops|proto|ds|telemetry|content|seo|research)
    # feat/ → pr_feature.md requires "## Summary"
    if echo "$pr_body" | grep -qE "^## Summary"; then
      template_valid=true
    fi
    ;;
  fix|hotfix|security|revert)
    # fix/ → pr_bug.md requires "## Root" or "## Problem"
    if echo "$pr_body" | grep -qE "^## (Root|Problem)"; then
      template_valid=true
    fi
    ;;
  refactor|chore|test|build|ci|deps|migrate|qa|uat|config)
    # refactor/chore → pr_chore.md requires "## Motivation" or "## Changes"
    if echo "$pr_body" | grep -qE "^## (Motivation|Changes)"; then
      template_valid=true
    fi
    ;;
  docs)
    # docs → pr_docs.md requires meaningful body
    if [ ${#pr_body} -gt 20 ]; then
      template_valid=true
    fi
    ;;
  release)
    # release → pr_release.md requires version
    if echo "$pr_body" | grep -qE "v[0-9]"; then
      template_valid=true
    fi
    ;;
  *)
    # Unmapped prefixes must have markdown headers
    if echo "$pr_body" | grep -qE "^##"; then
      template_valid=true
    fi
    ;;
esac

# ─────────────────────────────────────────────────────────────────────────────
# Validation Check 2: Linked Issues
# AGENTS.md requires: "Fixes #XXX" or "Relates to #XXX" in PR body
# ─────────────────────────────────────────────────────────────────────────────

has_linked_issues=false

if echo "$pr_body" | grep -qiE "(fixes|resolves|closes|relates to)[[:space:]]+#[0-9]+"; then
  has_linked_issues=true
fi

# ─────────────────────────────────────────────────────────────────────────────
# Output validation result as JSON
# ─────────────────────────────────────────────────────────────────────────────

if [ "$template_valid" = false ] || [ "$has_linked_issues" = false ]; then
  reasons=()
  [ "$template_valid" = false ] && reasons+=("PR template not correct for branch prefix '$branch_prefix'")
  [ "$has_linked_issues" = false ] && reasons+=("No linked issues found (use 'Fixes #123' or 'Relates to #456')")

  stop_reason="PR merge blocked: $(printf '%s; ' "${reasons[@]}" | sed 's/; $//')"
  bullets="$(printf '  • %s\n' "${reasons[@]}")"
  system_message=$(printf \
    '⛔ PR #%s merge blocked - governance rules violated:\n%s\n\nFix the PR by:\n1. Updating the PR body to match the %s branch template (see AGENTS.md PR routing)\n2. Adding linked issues (Fixes #XXX or Relates to #XXX) in the PR body' \
    "$pr_number" "$bullets" "$branch_prefix")
  jq -n --arg stopReason "$stop_reason" --arg systemMessage "$system_message" \
    '{continue: false, stopReason: $stopReason, systemMessage: $systemMessage}'
  exit 0
fi

# All validations passed
exit 0
