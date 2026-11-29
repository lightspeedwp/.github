---
name: "{{NAME}}"
description: "{{DESCRIPTION}}"
file_type: "agent"
title: "{{DISPLAY_NAME_YAML}}"
category: "{{CATEGORY}}"
status: "{{STATUS}}"
version: "{{VERSION}}"
created_date: "{{CREATED_DATE}}"
last_updated: "{{LAST_UPDATED}}"
author: "{{AUTHOR}}"
{{#IMPLEMENTATION}}
implementation: "{{IMPLEMENTATION}}"
{{/IMPLEMENTATION}}
{{#TOOLS}}
tools:
  {{TOOLS}}
{{/TOOLS}}
---

# {{DISPLAY_NAME}}

## Purpose

{{PURPOSE}}

## Core Responsibilities

1. **First Responsibility** – Description of what the agent does
2. **Second Responsibility** – Another key responsibility
3. **Third Responsibility** – Additional responsibility

## Key Features

- Feature one
- Feature two
- Feature three

## Operating Modes

**Mode One** - Description of first mode
**Mode Two** - Description of second mode
{{#IMPLEMENTATION}}

## Implementation Reference

- **Folder:** `{{IMPLEMENTATION}}`
- **Entry Point:** [SKILL.md](./{{IMPLEMENTATION_LINK}}/SKILL.md)
- **Related:** [README.md](./{{IMPLEMENTATION_LINK}}/README.md)
{{/IMPLEMENTATION}}
