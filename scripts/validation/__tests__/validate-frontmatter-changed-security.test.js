const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

describe('validate-frontmatter-changed git ref handling', () => {
  it('does not execute shell syntax supplied through BASE_SHA', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontmatter-ref-'));
    const sentinel = path.join(tempDir, 'injected');

    try {
      const result = spawnSync(
        process.execPath,
        [path.resolve(__dirname, '../validate-frontmatter-changed.js')],
        {
          cwd: tempDir,
          env: {
            ...process.env,
            BASE_SHA: `HEAD; touch ${sentinel}; #`,
            HEAD_SHA: 'HEAD',
          },
          encoding: 'utf8',
        }
      );

      expect(result.status).toBe(0);
      expect(fs.existsSync(sentinel)).toBe(false);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
