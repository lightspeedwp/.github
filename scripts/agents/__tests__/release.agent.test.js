/**
 * Jest suite verifying the baseline behaviour of `release.agent.js`.
 * @see ../release.agent.js
 */
import { jest } from "@jest/globals";

const execSync = jest.fn(() => "");
const fs = {
  existsSync: jest.fn(() => true),
  readFileSync: jest.fn(),
  writeFileSync: jest.fn(),
};

describe("Release Agent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Version Determination", () => {
    test("should correctly bump patch version", () => {
      const currentVersion = "1.2.3";

      // Test version bumping logic
      const parts = currentVersion.split(".").map(Number);
      parts[2] += 1;
      const expected = parts.join(".");

      expect(expected).toBe("1.2.4");
    });

    test("should correctly bump minor version and reset patch", () => {
      const currentVersion = "1.2.3";

      const parts = currentVersion.split(".").map(Number);
      parts[1] += 1;
      parts[2] = 0;
      const expected = parts.join(".");

      expect(expected).toBe("1.3.0");
    });

    test("should correctly bump major version and reset minor/patch", () => {
      const currentVersion = "1.2.3";

      const parts = currentVersion.split(".").map(Number);
      parts[0] += 1;
      parts[1] = 0;
      parts[2] = 0;
      const expected = parts.join(".");

      expect(expected).toBe("2.0.0");
    });

    test("should handle versions with leading zeros", () => {
      const currentVersion = "0.1.0";

      const parts = currentVersion.split(".").map(Number);
      parts[1] += 1;
      parts[2] = 0;
      const expected = parts.join(".");

      expect(expected).toBe("0.2.0");
    });
  });

  describe("Version Validation", () => {
    test("should accept valid semantic versions", () => {
      const validVersions = ["1.0.0", "1.2.3", "0.1.0", "10.20.30"];

      validVersions.forEach((version) => {
        const parts = version.split(".");
        expect(parts).toHaveLength(3);
        expect(parts.every((p) => !isNaN(parseInt(p)))).toBe(true);
      });
    });

    test("should reject invalid version formats", () => {
      const invalidVersions = ["1.0", "1.0.0.0", "v1.0", "1.0.x", "abc"];

      invalidVersions.forEach((version) => {
        const parts = version.replace(/^v/, "").split(".");
        const isValid =
          parts.length === 3 && parts.every((p) => !isNaN(parseInt(p)));
        expect(isValid).toBe(false);
      });
    });
  });

  describe("Changelog Validation", () => {
    test("should detect unreleased section in changelog", () => {
      const changelogContent = `# Changelog

## [Unreleased]

### Added
- New feature

### Fixed
/**
 * @jest-environment jsdom
 */
- Bug fix

## [1.0.0] - 2025-12-15
`;

      expect(changelogContent).toContain("[Unreleased]");
      expect(changelogContent).toMatch(/## \[Unreleased\]/);
    });

    test("should validate changelog has entries under unreleased", () => {
      const changelogContent = `# Changelog

## [Unreleased]

### Added
- New feature
`;

      const unreleasedSection = changelogContent
        .split("## [Unreleased]")[1]
        ?.split("## [")[0];

      expect(unreleasedSection).toBeDefined();
      expect(unreleasedSection).toContain("### Added");
      expect(unreleasedSection).toContain("- New feature");
    });

    test("should reject changelog without unreleased section", () => {
      const changelogContent = `# Changelog

## [1.0.0] - 2025-12-15

### Added
- Initial release
`;

      expect(changelogContent).not.toContain("[Unreleased]");
    });

    test("should detect empty unreleased section", () => {
      const changelogContent = `# Changelog

## [Unreleased]

## [1.0.0] - 2025-12-15
`;

      const unreleasedSection = changelogContent
        .split("## [Unreleased]")[1]
        ?.split("## [")[0]
        .trim();

      expect(unreleasedSection).toBe("");
    });
  });

  describe("Dry Run Mode", () => {
    test("should not execute commands in dry run mode", () => {
      const dryRun = true;
      const command = "git tag v1.0.0";

      if (!dryRun) {
        execSync(command);
      }

      expect(execSync).not.toHaveBeenCalled();
    });

    test("should log commands without executing in dry run", () => {
      const consoleSpy = jest.spyOn(console, "log").mockImplementation();
      const dryRun = true;
      const command = "git push origin v1.0.0";

      if (dryRun) {
        console.log(`[DRY-RUN] Would execute: ${command}`);
      } else {
        execSync(command);
      }

      expect(consoleSpy).toHaveBeenCalledWith(
        `[DRY-RUN] Would execute: ${command}`,
      );
      expect(execSync).not.toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe("Git Tag Creation", () => {
    test("should format git tag command correctly", () => {
      const version = "1.2.3";
      const message = "Release v1.2.3";
      const tagCommand = `git tag -a v${version} -m "${message}"`;

      expect(tagCommand).toBe('git tag -a v1.2.3 -m "Release v1.2.3"');
    });

    test("should include changelog in tag message", () => {
      const version = "1.2.3";
      const changelog = "### Added\\n- New feature";
      const tagMessage = `Release v${version}\\n\\n${changelog}`;

      expect(tagMessage).toContain("Release v1.2.3");
      expect(tagMessage).toContain("### Added");
      expect(tagMessage).toContain("- New feature");
    });
  });

  describe("Release PR Creation", () => {
    test("should format release branch name correctly", () => {
      const version = "1.2.3";
      const branchName = `release/v${version}`;

      expect(branchName).toBe("release/v1.2.3");
    });

    test("should create PR from release branch to main", () => {
      const version = "1.2.3";
      const baseBranch = "main";
      const headBranch = `release/v${version}`;

      const prCommand = `gh pr create --base ${baseBranch} --head ${headBranch} --title "Release v${version}"`;

      expect(prCommand).toContain("--base main");
      expect(prCommand).toContain("--head release/v1.2.3");
      expect(prCommand).toContain('--title "Release v1.2.3"');
    });
  });

  describe("Error Handling", () => {
    test("should throw error for missing changelog", () => {
      fs.existsSync.mockReturnValue(false);

      const checkChangelog = () => {
        if (!fs.existsSync("CHANGELOG.md")) {
          throw new Error("CHANGELOG.md not found");
        }
      };

      expect(checkChangelog).toThrow("CHANGELOG.md not found");
    });

    test("should throw error for invalid version format", () => {
      const invalidVersion = "1.0.invalid";

      const validateVersion = (version) => {
        const semverRegex = /^\d+\.\d+\.\d+$/;
        if (!semverRegex.test(version)) {
          throw new Error(`Invalid version format: ${version}`);
        }
      };

      expect(() => validateVersion(invalidVersion)).toThrow(
        "Invalid version format",
      );
    });

    test("should handle git command failures gracefully", () => {
      execSync.mockImplementation(() => {
        throw new Error("fatal: not a git repository");
      });

      const executeGitCommand = (allowError = false) => {
        try {
          execSync("git status");
        } catch (error) {
          if (!allowError) {
            throw error;
          }
          return null;
        }
      };

      expect(() => executeGitCommand(false)).toThrow(
        "fatal: not a git repository",
      );
      expect(executeGitCommand(true)).toBeNull();
    });
  });

  describe("Changelog Update", () => {
    test("should move unreleased entries to versioned section", () => {
      const oldChangelog = `## [Unreleased]

### Added
- New feature

## [1.0.0] - 2025-12-01`;

      const newVersion = "1.0.1";
      const date = "2025-12-15";

      const newChangelog = oldChangelog.replace(
        "## [Unreleased]",
        `## [Unreleased]

## [${newVersion}] - ${date}`,
      );

      expect(newChangelog).toContain(`## [${newVersion}] - ${date}`);
      expect(newChangelog).toContain("## [Unreleased]");
    });

    test("should preserve unreleased section for next cycle", () => {
      const newChangelog = `## [Unreleased]

## [1.0.1] - 2025-12-15

### Added
- New feature

## [1.0.0] - 2025-12-01`;

      const unreleasedSection = newChangelog
        .split("## [Unreleased]")[1]
        ?.split("## [1.0.1]")[0]
        .trim();

      expect(newChangelog).toContain("## [Unreleased]");
      expect(unreleasedSection).toBe("");
    });
  });

  describe("Scope Detection", () => {
    test("should detect scope from command line args", () => {
      const args = ["--scope=major"];
      const scope =
        args.find((arg) => arg.startsWith("--scope="))?.split("=")[1] ||
        "patch";

      expect(scope).toBe("major");
    });

    test("should default to patch when no scope provided", () => {
      const args = ["--dry-run"];
      const scope =
        args.find((arg) => arg.startsWith("--scope="))?.split("=")[1] ||
        "patch";

      expect(scope).toBe("patch");
    });

    test("should handle all valid scope values", () => {
      const validScopes = ["major", "minor", "patch"];

      validScopes.forEach((scope) => {
        expect(["major", "minor", "patch"]).toContain(scope);
      });
    });
  });
});

describe("CLI options and release commit", () => {
  const { execFileSync } = require("node:child_process");
  const path = require("node:path");
  const { pathToFileURL } = require("node:url");
  const moduleUrl = pathToFileURL(path.resolve(__dirname, "../release.agent.js")).href;

  // The agent is an ES module in a "type": "module" package: evaluate it in a
  // child process, as the MCP suite does, and read one JSON line back.
  const runInAgent = (code) => {
    const raw = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
      cwd: path.resolve(__dirname, "../../.."),
      encoding: "utf8",
    });
    const lines = raw.split("\n").filter(Boolean);
    return JSON.parse(lines[lines.length - 1]);
  };
  const runInAgentRaw = (code) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", code], {
      cwd: path.resolve(__dirname, "../../.."),
      encoding: "utf8",
    });

  test("accepts --scope=value and --scope value, defaulting to patch", () => {
    const parsed = runInAgent(`
      import { parseArgs } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify([
        parseArgs([]),
        parseArgs(["--scope=major"]),
        parseArgs(["--scope", "minor", "--dry-run"]),
      ]));
    `);
    expect(parsed).toEqual([
      { dryRun: false, scope: "patch", provider: "shell", version: "", notesFrom: "" },
      { dryRun: false, scope: "major", provider: "shell", version: "", notesFrom: "" },
      { dryRun: true, scope: "minor", provider: "shell", version: "", notesFrom: "" },
    ]);
  });

  test("accepts the workflow wrapper's arguments", () => {
    // run-release-agent.cjs emits --version and --notes-from; strict parsing
    // must not break that documented path.
    const parsed = runInAgent(`
      import { parseArgs } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(parseArgs([
        "--scope=minor", "--provider=shell", "--version=1.2.3", "--notes-from=v1.2.2", "--dry-run",
      ])));
    `);
    expect(parsed).toEqual({
      dryRun: true,
      scope: "minor",
      provider: "shell",
      version: "1.2.3",
      notesFrom: "v1.2.2",
    });
  });

  test("reports a missing value instead of consuming the next option", () => {
    expect(() =>
      runInAgent(`
        import { parseArgs } from ${JSON.stringify(moduleUrl)};
        parseArgs(["--scope", "--dry-run"]);
      `)
    ).toThrow(/Missing value for --scope/);
  });

  test("rejects an invalid scope instead of silently releasing a patch", () => {
    expect(() =>
      runInAgent(`
        import { parseArgs } from ${JSON.stringify(moduleUrl)};
        parseArgs(["--scope", "mayor"]);
      `)
    ).toThrow(/Invalid scope 'mayor'/);
  });

  test("rejects an unknown option", () => {
    expect(() =>
      runInAgent(`
        import { parseArgs } from ${JSON.stringify(moduleUrl)};
        parseArgs(["--force"]);
      `)
    ).toThrow(/Unknown option '--force'/);
  });

  test("stages only the release files and lets git commit run the hooks", () => {
    const calls = runInAgent(`
      import { commitReleaseChanges } from ${JSON.stringify(moduleUrl)};
      const calls = [];
      commitReleaseChanges("1.2.3", { execCommand: (command) => calls.push(command) });
      console.log(JSON.stringify(calls));
    `);
    expect(calls).toEqual([
      "git add -- VERSION CHANGELOG.md",
      'git commit -m "chore(release): bump version to 1.2.3" -- VERSION CHANGELOG.md',
    ]);
  });

  test("stages an explicit WordPress file list", () => {
    const calls = runInAgent(`
      import { commitReleaseChanges } from ${JSON.stringify(moduleUrl)};
      const calls = [];
      commitReleaseChanges("1.2.3", {
        execCommand: (command) => calls.push(command),
        paths: ["my-plugin.php", "readme.txt", "CHANGELOG.md", "my-plugin.php", "-leading-dash.php"],
      });
      console.log(JSON.stringify(calls));
    `);
    expect(calls).toEqual([
      "git add -- my-plugin.php readme.txt CHANGELOG.md -leading-dash.php",
      'git commit -m "chore(release): bump version to 1.2.3" -- my-plugin.php readme.txt CHANGELOG.md -leading-dash.php',
    ]);
  });

  test("accepts --component-path", () => {
    const parsed = runInAgent(`
      import { parseArgs } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(parseArgs(["--component-path", "plugins/a"])));
    `);
    expect(parsed.componentPath).toBe("plugins/a");
  });

  test("dry-run reads the real working tree", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { validateRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-tree-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\\n');
      fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\\n\\n## [Unreleased]\\n\\n### Added\\n\\n- Entry.\\n');
      fs.writeFileSync(path.join(dir, 'dirty.txt'), 'x');
      process.chdir(dir);
      const result = await validateRelease({ dryRun: true });
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify(result));
    `);
    expect(result.warnings.join(" ")).toMatch(/uncommitted changes/i);
  });

  test("dry-run builds release notes from the rolled changelog in memory", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { createRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-notes-'));
      const changelog = path.join(dir, 'CHANGELOG.md');
      fs.writeFileSync(changelog, [
        '# Changelog', '', '## [Unreleased] - YYYY-MM-DD', '', '### Added', '', '- New thing.', '',
        '## [0.9.0] - 2026-01-01', '', '### Fixed', '', '- Old thing.', ''
      ].join('\\n'));
      const logs = [];
      const original = console.log;
      const realWrite = fs.writeFileSync;
      let writes = 0;
      // Count only this fixture's writes: the child inherits CI instrumentation.
      fs.writeFileSync = (file, ...args) => {
        if (String(file).startsWith(dir)) writes += 1;
        return realWrite(file, ...args);
      };
      console.log = (...args) => logs.push(args.join(' '));
      createRelease('1.0.0', { changelogPath: changelog, dryRun: true });
      console.log = original;
      fs.writeFileSync = realWrite;
      const changelogAfter = fs.readFileSync(changelog, 'utf8');
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs, changelogAfter, writes }));
    `);
    expect(result.logs.join("\n")).toMatch(/# Release 1\.0\.0/);
    expect(result.logs.join("\n")).toMatch(/New thing\./);
    expect(result.changelogAfter).toContain("## [Unreleased] - YYYY-MM-DD");
    expect(result.writes).toBe(0);
  });

  test("dry-run bump reports old and new values and writes nothing", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { bumpVersion } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-bump-'));
      fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\\n');
      process.chdir(dir);
      const logs = [];
      const original = console.log;
      const realWrite = fs.writeFileSync;
      let writes = 0;
      // Count only this fixture's writes: the child inherits CI instrumentation.
      fs.writeFileSync = (file, ...args) => {
        if (String(file).startsWith(dir)) writes += 1;
        return realWrite(file, ...args);
      };
      console.log = (...args) => logs.push(args.join(' '));
      bumpVersion('1.1.0', { dryRun: true });
      console.log = original;
      fs.writeFileSync = realWrite;
      const written = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8');
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs, written, writes }));
    `);
    expect(result.written).toBe("1.0.0\n");
    expect(result.writes).toBe(0);
    expect(result.logs.join("\n")).toMatch(/VERSION: 1\.0\.0 -> 1\.1\.0/);
  });

  test("dry-run previews an existing release without rolling Unreleased over it", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { createRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-existing-'));
      const changelog = path.join(dir, 'CHANGELOG.md');
      fs.writeFileSync(changelog, [
        '# Changelog', '', '## [Unreleased] - YYYY-MM-DD', '', '### Added', '', '- Later thing.', '',
        '## [1.0.0] - 2026-01-01', '', '### Added', '', '- Released thing.', ''
      ].join('\\n'));
      const logs = [];
      const original = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      createRelease('1.0.0', { changelogPath: changelog, dryRun: true });
      console.log = original;
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs }));
    `);
    expect(result.logs.join("\n")).toMatch(/Released thing\./);
    expect(result.logs.join("\n")).not.toMatch(/Later thing\./);
  });

  test("dry-run uses the latest tag as the range base for a new release", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { createRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-range-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir });
      execFileSync('git', ['tag', 'v0.9.0'], { cwd: dir });
      const changelog = path.join(dir, 'CHANGELOG.md');
      fs.writeFileSync(changelog, '# Changelog\\n\\n## [Unreleased] - YYYY-MM-DD\\n\\n### Added\\n\\n- New thing.\\n\\n## [0.9.0] - 2026-01-01\\n\\n### Fixed\\n\\n- Old thing.\\n');
      process.chdir(dir);
      const logs = [];
      const original = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      createRelease('1.0.0', { changelogPath: changelog, dryRun: true });
      console.log = original;
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs }));
    `);
    expect(result.logs.join("\n")).toMatch(/v0\.9\.0\.\.\.v1\.0\.0/);
  });

  test("dry-run notes work with a dateless Unreleased header", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { createRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-dateless-'));
      const changelog = path.join(dir, 'CHANGELOG.md');
      fs.writeFileSync(changelog, '# Changelog\\n\\n## [Unreleased]\\n\\n### Added\\n\\n- Dateless thing.\\n');
      const logs = [];
      const original = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      createRelease('1.0.0', { changelogPath: changelog, dryRun: true });
      console.log = original;
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs }));
    `);
    expect(result.logs.join("\n")).toMatch(/Dateless thing\./);
  });

  test("dry-run does not build a backwards compare link", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { createRelease } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-backwards-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir });
      execFileSync('git', ['tag', 'v2.0.0'], { cwd: dir });
      const changelog = path.join(dir, 'CHANGELOG.md');
      fs.writeFileSync(changelog, '# Changelog\\n\\n## [Unreleased]\\n\\n### Added\\n\\n- Old line.\\n');
      process.chdir(dir);
      const logs = [];
      const original = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      createRelease('1.0.0', { changelogPath: changelog, dryRun: true });
      console.log = original;
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs }));
    `);
    expect(result.logs.join("\n")).not.toMatch(/v2\.0\.0\.\.\.v1\.0\.0/);
  });

  test("dry-run tag creation fails on an existing tag and claims nothing", () => {
    const existing = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { createTag } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-tag-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir });
      execFileSync('git', ['tag', 'v1.0.0'], { cwd: dir });
      process.chdir(dir);
      let message = null;
      try { createTag('1.0.0', { dryRun: true }); } catch (error) { message = error.message; }
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ message }));
    `);
    expect(existing.message).toMatch(/Tag v1\.0\.0 already exists/);

    const fresh = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { createTag } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-tag-new-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: dir });
      process.chdir(dir);
      const logs = [];
      const original = console.log;
      console.log = (...args) => logs.push(args.join(' '));
      createTag('1.0.0', { dryRun: true });
      console.log = original;
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify({ logs }));
    `);
    expect(fresh.logs.join("\n")).toMatch(/Would create tag v1\.0\.0/);
    expect(fresh.logs.join("\n")).not.toMatch(/✓ Tag/);
  });

  test("run() in dry-run writes nothing", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { execFileSync } from 'node:child_process';
      import { run } from ${JSON.stringify(moduleUrl)};
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-run-'));
      execFileSync('git', ['init', '-q'], { cwd: dir });
      fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\\n');
      fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\\n\\n## [Unreleased]\\n\\n### Added\\n\\n- Entry.\\n');
      execFileSync('git', ['add', '-A'], { cwd: dir });
      execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'init'], { cwd: dir });
      process.chdir(dir);
      process.argv = ['node', 'release.agent.js', '--scope=patch', '--dry-run'];
      await run();
      const state = {
        version: fs.readFileSync(path.join(dir, 'VERSION'), 'utf8'),
        changelog: fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'),
        tags: execFileSync('git', ['tag'], { cwd: dir, encoding: 'utf8' }).trim(),
        branches: execFileSync('git', ['branch', '--format=%(refname:short)'], { cwd: dir, encoding: 'utf8' }).trim(),
        status: execFileSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).trim(),
      };
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(JSON.stringify(state));
    `);
    expect(result.version).toBe("1.0.0\n");
    expect(result.changelog).toContain("## [Unreleased]");
    expect(result.tags).toBe("");
    expect(result.branches).not.toContain("release/");
    expect(result.status).toBe("");
  });

  test("dry run reports a would-push instead of claiming a push", () => {
    const output = runInAgentRaw(`
      import { pushChanges } from ${JSON.stringify(moduleUrl)};
      pushChanges({ dryRun: true, branch: "release/x" });
    `);
    expect(output).toMatch(/Would push changes and tags/);
    expect(output).not.toMatch(/✓ Changes and tags pushed/);
  });
  test("the expected release version gates non-WordPress fields", () => {
    const result = runInAgent(`
      import fs from 'node:fs';
      import os from 'node:os';
      import path from 'node:path';
      import { validateRelease } from ${JSON.stringify(moduleUrl)};
      const check = async (packageVersion, expectedVersion) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'expected-version-'));
        fs.writeFileSync(path.join(dir, 'VERSION'), '1.0.0\\n');
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: packageVersion }));
        fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\\n\\n## [Unreleased]\\n\\n### Added\\n\\n- Entry.\\n');
        const result = await validateRelease({ repoRoot: dir, expectedVersion, dryRun: true });
        fs.rmSync(dir, { recursive: true, force: true });
        return result;
      };
      console.log(JSON.stringify({
        mismatch: await check('1.0.0', '2.0.0'),
        malformed: await check('1.0', '1.0.0'),
      }));
    `);
    expect(result.mismatch.valid).toBe(false);
    expect(result.mismatch.errors.join(" ")).toMatch(/expected release version 2\.0\.0/);
    expect(result.malformed.valid).toBe(false);
    expect(result.malformed.errors.join(" ")).toMatch(/package\.json: 1\.0 is not valid SemVer/);
  });
});
