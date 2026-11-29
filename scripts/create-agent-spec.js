#!/usr/bin/env node

/**
 * Agent Specification Generator CLI
 *
 * Interactive tool to scaffold new agent specifications.
 * Usage: npm run create:agent
 * Usage: npm run create:agent -- --category governance
 * Usage: npm run create:agent -- --profile-only
 * Usage: npm run create:agent -- --batch agents.json
 *
 * @module scripts/create-agent-spec
 */

import fs from 'fs';
import path from 'path';
import url from 'url';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

// Configuration
const PROJECT_ROOT = path.join(__dirname, '..');
const AGENTS_DIR = path.join(PROJECT_ROOT, 'agents');
const TEMPLATE_PATH = path.join(__dirname, 'templates/agent.template.md');
const VALID_CATEGORIES = [
  'governance',
  'automation',
  'planning',
  'tooling',
  'integration',
  'mode',
  'analysis',
  'infrastructure',
  'data',
  'communication',
];
const VALID_STATUSES = ['active', 'draft', 'deprecated'];
const DEFAULT_VERSION = 'v1.0.0';

/**
 * Parse command-line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const result = {
    category: null,
    batchFile: null,
    profileOnly: false,
    help: false,
    verbose: false,
  };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--category' && args[i + 1]) {
      result.category = args[++i];
    } else if (args[i] === '--batch' && args[i + 1]) {
      result.batchFile = args[++i];
    } else if (args[i] === '--profile-only') {
      result.profileOnly = true;
    } else if (args[i] === '--help' || args[i] === '-h') {
      result.help = true;
    } else if (args[i] === '--verbose' || args[i] === '-v') {
      result.verbose = true;
    }
  }

  return result;
}

/**
 * Print help message
 */
function printHelp() {
  console.log(`
Agent Specification Generator CLI

Usage:
  npm run create:agent [options]

Options:
  --category <name>    Pre-fill category (governance, automation, planning, tooling, integration, mode, analysis, infrastructure, data, communication)
  --batch <file>       Generate multiple agents from JSON file
  --profile-only       Create only the root profile, without an implementation folder
  --verbose            Show detailed output
  --help               Show this help message

Examples:
  npm run create:agent
  npm run create:agent -- --category governance
  npm run create:agent -- --profile-only
  npm run create:agent -- --batch agents.json

Batch File Format (agents.json):
[
  {
    "name": "simple-agent",
    "description": "A profile-only agent",
    "profileOnly": true,
    "tools": ["read/readFile", "search/codebase"]
  },
  {
    "name": "complex-agent",
    "description": "An agent with implementation files",
    "implementation": "agents/complex-agent/"
  }
]

Omit profileOnly and implementation to keep the complex-agent default.
Set profileOnly to true, or implementation to null/false, for a profile-only agent.
Tools may be supplied as a YAML-style list of strings or a comma-separated string.
`);
}

/**
 * Validate agent name (kebab-case)
 */
function validateAgentName(name) {
  if (!name || name.trim().length === 0) {
    return { valid: false, error: 'Agent name cannot be empty' };
  }

  const trimmed = name.trim();

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed)) {
    return {
      valid: false,
      error: 'Agent name must be lowercase kebab-case (e.g., "my-agent")',
    };
  }

  if (trimmed.length < 3) {
    return { valid: false, error: 'Agent name must be at least 3 characters' };
  }

  if (trimmed.length > 50) {
    return {
      valid: false,
      error: 'Agent name must be no more than 50 characters',
    };
  }

  const agentPath = path.join(AGENTS_DIR, `${trimmed}.agent.md`);
  if (fs.existsSync(agentPath)) {
    return { valid: false, error: `Agent "${trimmed}" already exists` };
  }

  return { valid: true };
}

/**
 * Validate description
 */
function validateDescription(desc) {
  if (!desc || desc.trim().length === 0) {
    return { valid: false, error: 'Description cannot be empty' };
  }

  if (desc.trim().length < 10) {
    return {
      valid: false,
      error: 'Description must be at least 10 characters',
    };
  }

  if (desc.trim().length > 200) {
    return {
      valid: false,
      error: 'Description must be no more than 200 characters',
    };
  }

  return { valid: true };
}

/**
 * Validate category
 */
function validateCategory(category) {
  if (!VALID_CATEGORIES.includes(category)) {
    return {
      valid: false,
      error: `Invalid category. Choose from: ${VALID_CATEGORIES.join(', ')}`,
    };
  }

  return { valid: true };
}

/**
 * Validate status
 */
function validateStatus(status) {
  if (!VALID_STATUSES.includes(status)) {
    return {
      valid: false,
      error: `Invalid status. Choose from: ${VALID_STATUSES.join(', ')}`,
    };
  }

  return { valid: true };
}

/**
 * Validate author name
 */
function validateAuthor(author) {
  if (!author || author.trim().length === 0) {
    return { valid: false, error: 'Author cannot be empty' };
  }

  if (author.trim().length < 2) {
    return { valid: false, error: 'Author name must be at least 2 characters' };
  }

  return { valid: true };
}

/**
 * Validate version format (semantic versioning)
 */
function validateVersion(version) {
  if (!version || version.trim().length === 0) {
    return { valid: false, error: 'Version cannot be empty' };
  }

  if (!/^v?\d+\.\d+\.\d+(?:-[a-z0-9]+)?$/.test(version.trim())) {
    return {
      valid: false,
      error: 'Version must be in semantic format (e.g., "v1.0.0" or "1.0.0")',
    };
  }

  return { valid: true };
}

/**
 * Validate and normalise optional agent tools.
 */
function validateTools(tools) {
  if (tools === undefined || tools === null) {
    return { valid: true, tools: [] };
  }

  let values;
  if (typeof tools === 'string') {
    if (!tools.trim()) {
      return { valid: true, tools: [] };
    }
    values = tools.split(',');
  } else if (Array.isArray(tools)) {
    values = tools;
  } else {
    return {
      valid: false,
      error: 'Tools must be an array of strings or a comma-separated string',
    };
  }

  const normalised = [];
  for (const tool of values) {
    if (typeof tool !== 'string' || !tool.trim()) {
      return {
        valid: false,
        error: 'Every tool must be a non-empty string',
      };
    }

    const value = tool.trim();
    if (/[\r\n]/.test(value)) {
      return { valid: false, error: 'Tool names cannot contain line breaks' };
    }
    normalised.push(value);
  }

  return { valid: true, tools: normalised };
}

/**
 * Resolve an optional implementation folder within agents/.
 * Undefined keeps the complex-agent default; null, false and empty strings
 * explicitly select a profile-only agent.
 */
function resolveImplementationDirectory(agentName, implementation) {
  if (implementation === undefined) {
    return `agents/${agentName}/`;
  }

  if (
    implementation === null ||
    implementation === false ||
    (typeof implementation === 'string' && !implementation.trim())
  ) {
    return null;
  }

  if (typeof implementation !== 'string') {
    throw new Error('implementation must be a path string, null, or false');
  }

  const root = path.resolve(PROJECT_ROOT);
  const agentsRoot = path.resolve(AGENTS_DIR);
  const implementationPath = path.resolve(root, implementation.trim());
  const relativePath = path.relative(agentsRoot, implementationPath);

  if (
    !relativePath ||
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error('implementation path outside agents directory');
  }

  const repositoryPath = path.join('agents', relativePath);
  return `${repositoryPath.split(path.sep).join('/')}/`;
}

/**
 * Get current date in YYYY-MM-DD format
 */
function getCurrentDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Interactive prompt for user input
 */
async function prompt(question, defaultValue = null, validator = null) {
  const { createInterface } = await import('readline');
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    const promptText = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;

    rl.question(promptText, (answer) => {
      rl.close();
      const value = answer.trim() || defaultValue;

      if (validator) {
        const result = validator(value);
        if (!result.valid) {
          console.error(`❌ ${result.error}`);
          resolve(null);
          return;
        }
      }

      resolve(value);
    });
  });
}

/**
 * Interactive flow to gather agent specification details
 */
async function gatherAgentDetails(prefilledCategory = null, profileOnly = false) {
  console.log('\n🚀 Agent Specification Generator\n');
  console.log('Answer the following questions to create your agent specification.\n');

  // Agent name
  let agentName = null;
  while (!agentName) {
    agentName = await prompt("Agent name (kebab-case, e.g., 'my-agent')", null, validateAgentName);
  }

  // Display name and governance title
  const displayName = agentName
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  // Description
  let description = null;
  while (!description) {
    description = await prompt('Short description (10-200 characters)', null, validateDescription);
  }

  // Category
  let category = prefilledCategory;
  if (!category || !VALID_CATEGORIES.includes(category)) {
    console.log(`\nValid categories: ${VALID_CATEGORIES.join(', ')}`);
    while (!category) {
      category = await prompt('Category', 'automation', validateCategory);
    }
  } else {
    console.log(`Category: ${category} (pre-filled)`);
  }

  // Status
  let status = null;
  console.log(`\nValid statuses: ${VALID_STATUSES.join(', ')}`);
  while (!status) {
    status = await prompt('Status', 'draft', validateStatus);
  }

  // Version
  let version = null;
  while (!version) {
    version = await prompt('Version', DEFAULT_VERSION, validateVersion);
  }

  // Author
  let author = null;
  while (!author) {
    author = await prompt('Author name', 'LightSpeed Team', validateAuthor);
  }

  // Purpose
  let purpose = null;
  while (!purpose) {
    purpose = await prompt('Purpose description (2-3 sentences)', null, (val) =>
      val.length > 0 ? { valid: true } : { valid: false, error: 'Purpose cannot be empty' }
    );
  }

  // Optional tools
  let toolsInput = null;
  while (toolsInput === null) {
    toolsInput = await prompt('Tools (comma-separated, optional)', '', validateTools);
  }
  const tools = validateTools(toolsInput).tools;

  // Implementation directory
  const implementationDir = profileOnly ? null : `agents/${agentName}/`;
  if (implementationDir) {
    console.log(`Implementation directory: ${implementationDir}`);
  } else {
    console.log('Profile-only mode: no implementation directory will be created.');
  }

  const createdDate = getCurrentDate();
  const lastUpdated = getCurrentDate();

  return {
    agentName,
    displayName,
    description,
    category,
    status,
    version,
    author,
    purpose,
    tools,
    implementationDir,
    createdDate,
    lastUpdated,
  };
}

/**
 * Escape YAML string values to ensure valid YAML output
 */
function escapeYamlString(value) {
  if (typeof value !== 'string') return String(value);
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

/**
 * Include or remove an optional template block.
 */
function renderTemplateBlock(content, name, include) {
  if (include) {
    return content.replace(new RegExp(`{{#${name}}}\\n?|{{/${name}}}\\n?`, 'g'), '');
  }

  return content.replace(new RegExp(`{{#${name}}}[\\s\\S]*?{{/${name}}}\\n?`, 'g'), '');
}

/**
 * Generate spec file content from template and values
 */
function generateSpecContent(details) {
  let content = fs.readFileSync(TEMPLATE_PATH, 'utf-8');
  const hasImplementation = Boolean(details.implementationDir);
  const toolsValidation = validateTools(details.tools);

  if (!toolsValidation.valid) {
    throw new Error(toolsValidation.error);
  }

  content = renderTemplateBlock(content, 'IMPLEMENTATION', hasImplementation);
  content = renderTemplateBlock(content, 'TOOLS', toolsValidation.tools.length > 0);

  // Give the frontmatter scalar its own YAML-safe value while keeping the raw path available.
  content = content.replace(
    'implementation: "{{IMPLEMENTATION}}"',
    'implementation: "{{IMPLEMENTATION_YAML}}"'
  );

  const implementation = hasImplementation ? details.implementationDir : '';
  const implementationFolder = hasImplementation
    ? path
        .relative(AGENTS_DIR, path.resolve(PROJECT_ROOT, implementation))
        .split(path.sep)
        .join('/')
    : '';
  const implementationLink = implementationFolder
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29'))
    .join('/');
  const toolsYaml = toolsValidation.tools.map((tool) => `- ${JSON.stringify(tool)}`).join('\n  ');

  const replacements = {
    '{{NAME}}': escapeYamlString(details.agentName),
    '{{DISPLAY_NAME_YAML}}': escapeYamlString(details.displayName),
    '{{DISPLAY_NAME}}': details.displayName,
    '{{DESCRIPTION}}': escapeYamlString(details.description),
    '{{CATEGORY}}': escapeYamlString(details.category),
    '{{STATUS}}': escapeYamlString(details.status),
    '{{VERSION}}': escapeYamlString(details.version),
    '{{CREATED_DATE}}': escapeYamlString(details.createdDate),
    '{{LAST_UPDATED}}': escapeYamlString(details.lastUpdated),
    '{{AUTHOR}}': escapeYamlString(details.author),
    '{{IMPLEMENTATION_YAML}}': escapeYamlString(implementation),
    '{{IMPLEMENTATION}}': implementation,
    '{{IMPLEMENTATION_FOLDER}}': implementationFolder,
    '{{IMPLEMENTATION_LINK}}': implementationLink,
    '{{TOOLS}}': toolsYaml,
    '{{PURPOSE}}': details.purpose,
  };

  // Resolve placeholders once so values containing placeholders or dollar sequences stay literal.
  content = content.replace(/\{\{[A-Z_]+\}\}/g, (placeholder) =>
    Object.hasOwn(replacements, placeholder) ? replacements[placeholder] : placeholder
  );

  return content;
}

/**
 * Write spec file to disk
 */
function writeSpecFile(details, content) {
  const specFilePath = path.join(AGENTS_DIR, `${details.agentName}.agent.md`);
  fs.writeFileSync(specFilePath, content, 'utf-8');
  return specFilePath;
}

/**
 * Create directory structure for implementation
 */
function createImplementationDirectory(details) {
  if (!details.implementationDir) {
    return false;
  }

  const implementationDir = resolveImplementationDirectory(
    details.agentName,
    details.implementationDir
  );
  const implPath = path.resolve(PROJECT_ROOT, implementationDir);

  if (!fs.existsSync(implPath)) {
    fs.mkdirSync(implPath, { recursive: true });

    // Create basic entry files
    const skillMdPath = path.join(implPath, 'SKILL.md');
    const readmePath = path.join(implPath, 'README.md');

    fs.writeFileSync(
      skillMdPath,
      `---\nname: ${JSON.stringify(details.agentName)}\ndescription: ${JSON.stringify(details.description)}\n---\n\n# ${details.displayName}\n\n${details.description}\n`,
      'utf-8'
    );

    fs.writeFileSync(
      readmePath,
      `# ${details.displayName} Implementation\n\nImplementation details coming soon.\n`,
      'utf-8'
    );

    return true;
  }

  return false;
}

/**
 * Process batch file for bulk generation
 */
async function processBatchFile(batchFilePath) {
  if (!fs.existsSync(batchFilePath)) {
    console.error(`❌ Batch file not found: ${batchFilePath}`);
    process.exit(1);
  }

  const batchContent = fs.readFileSync(batchFilePath, 'utf-8');
  let agents;

  try {
    agents = JSON.parse(batchContent);
  } catch (error) {
    console.error(`❌ Invalid JSON in batch file: ${error.message}`);
    process.exit(1);
  }

  if (!Array.isArray(agents)) {
    console.error('❌ Batch file must contain an array of agent specifications');
    process.exit(1);
  }

  console.log(`\n📋 Processing ${agents.length} agents from batch file...\n`);

  let successful = 0;
  let failed = 0;

  for (const agent of agents) {
    try {
      if (!agent || typeof agent !== 'object') {
        console.error('❌ Invalid batch entry: must be an object');
        failed++;
        continue;
      }

      if (typeof agent.name !== 'string' || !agent.name.trim()) {
        console.error('❌ Invalid batch entry: name must be a non-empty string');
        failed++;
        continue;
      }

      const agentName = agent.name.toLowerCase().replace(/\s+/g, '-');
      const nameValidation = validateAgentName(agentName);
      if (!nameValidation.valid) {
        console.error(`❌ ${agent.name}: ${nameValidation.error}`);
        failed++;
        continue;
      }

      const description = String(agent.description || '').trim();
      if (!description) {
        console.error(`❌ ${agent.name}: description is required`);
        failed++;
        continue;
      }

      const category = String(agent.category || 'automation').trim();
      const categoryValidation = validateCategory(category);
      if (!categoryValidation.valid) {
        console.error(`❌ ${agent.name}: ${categoryValidation.error}`);
        failed++;
        continue;
      }

      const status = String(agent.status || 'draft').trim();
      if (!VALID_STATUSES.includes(status)) {
        console.error(`❌ ${agent.name}: invalid status "${status}"`);
        failed++;
        continue;
      }

      const version = String(agent.version || DEFAULT_VERSION).trim();
      const versionValidation = validateVersion(version);
      if (!versionValidation.valid) {
        console.error(`❌ ${agent.name}: ${versionValidation.error}`);
        failed++;
        continue;
      }

      const author = String(agent.author || 'LightSpeed Team').trim();
      const purpose = String(agent.purpose || description).trim();
      const displayName = String(agent.title || '').trim() || String(agent.name).trim();
      const toolsValidation = validateTools(agent.tools);
      if (!toolsValidation.valid) {
        console.error(`❌ ${agent.name}: ${toolsValidation.error}`);
        failed++;
        continue;
      }

      if (agent.profileOnly !== undefined && typeof agent.profileOnly !== 'boolean') {
        console.error(`❌ ${agent.name}: profileOnly must be a boolean`);
        failed++;
        continue;
      }

      let implementationDir;
      try {
        if (agent.profileOnly && agent.implementation !== undefined) {
          throw new Error('profileOnly cannot be combined with implementation');
        }
        implementationDir = agent.profileOnly
          ? null
          : resolveImplementationDirectory(agentName, agent.implementation);
      } catch (error) {
        console.error(`❌ ${agent.name}: ${error.message}`);
        failed++;
        continue;
      }

      const details = {
        agentName,
        displayName,
        description,
        category,
        status,
        version,
        author,
        purpose,
        tools: toolsValidation.tools,
        implementationDir,
        createdDate: getCurrentDate(),
        lastUpdated: getCurrentDate(),
      };

      const content = generateSpecContent(details);
      writeSpecFile(details, content);
      createImplementationDirectory(details);

      console.log(`✅ Created: ${details.agentName}`);
      successful++;
    } catch (error) {
      console.error(`❌ Error processing agent: ${error.message}`);
      failed++;
    }
  }

  console.log(`\n📊 Results: ${successful} successful, ${failed} failed\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

/**
 * Main entry point
 */
async function main() {
  const options = parseArgs();

  if (options.help) {
    printHelp();
    process.exit(0);
  }

  if (options.batchFile && options.profileOnly) {
    console.error(
      '❌ --batch cannot be combined with --profile-only; set profileOnly in each batch entry instead.'
    );
    process.exit(1);
  }

  if (options.batchFile) {
    await processBatchFile(options.batchFile);
    return;
  }

  // Interactive mode
  const details = await gatherAgentDetails(options.category, options.profileOnly);

  if (!details) {
    console.error('\n❌ Specification generation cancelled');
    process.exit(1);
  }

  console.log('\n📝 Generating specification...\n');

  const content = generateSpecContent(details);
  const specPath = writeSpecFile(details, content);

  console.log(`✅ Spec file created: ${specPath}`);

  // Create the optional implementation directory
  if (details.implementationDir) {
    const dirCreated = createImplementationDirectory(details);
    if (dirCreated) {
      console.log(`✅ Implementation directory created: ${details.implementationDir}`);
    }
  }

  console.log('\n✨ Agent specification generated successfully!\n');
  console.log('📋 Next steps:');
  console.log(`   1. Review the generated spec at: ${specPath}`);
  if (details.implementationDir) {
    console.log(`   2. Add implementation files to: ${details.implementationDir}`);
  } else {
    console.log(`   2. Add agents/${details.agentName}/ later only if implementation is needed`);
  }
  console.log('   3. Run validation: npm run validate:agents');
  console.log('   4. Commit and push to your branch\n');
}

// Run main
main().catch((error) => {
  console.error('❌ Error:', error.message);
  process.exit(1);
});
