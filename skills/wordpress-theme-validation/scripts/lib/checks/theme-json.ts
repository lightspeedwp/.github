/**
 * theme.json checks: schema validity, duplicate slugs, declared templates and parts.
 */
import Ajv from 'ajv';
import { lineOfPath } from '../text';
import type { Finding, JsonFile, Theme } from '../types';
import { BaseCheck } from './base-check';

type JsonObject = Record<string, unknown>;

/** Supplies a JSON schema for a theme.json `$schema` URL, or undefined when none is available. */
export interface SchemaSource {
  load(url: string): JsonObject | undefined;
  /** True when the schema is an explicit override, which needs no 7.1 adaptation. */
  isOverride?(url: string): boolean;
}

/** Ajv messages that only restate an error already reported in a oneOf/anyOf branch. */
const BRANCH_NOISE = /must match (exactly one schema in oneOf|a schema in anyOf|"then" schema)/;

/** Responsive style states WordPress 7.1 accepts on elements but its schema omits. */
const ELEMENT_STATES = new Set(['@mobile', '@tablet', '@desktop']);

/**
 * The document to validate: for the 7.1 schema, a copy without the element breakpoints
 * WordPress supports (the upstream schema is kept verbatim). Unknown states stay, so
 * they are still rejected.
 */
function schemaInput(document: JsonObject, url: string): JsonObject {
  if (!url.includes('/wp/7.1/')) {
    return document;
  }
  const elements = (document.styles as JsonObject | undefined)?.elements;
  if (!elements || typeof elements !== 'object' || Array.isArray(elements)) {
    return document;
  }
  const copy = JSON.parse(JSON.stringify(document)) as JsonObject;
  const copied = (copy.styles as JsonObject).elements as JsonObject;
  for (const element of Object.values(copied)) {
    if (element && typeof element === 'object' && !Array.isArray(element)) {
      for (const state of Object.keys(element)) {
        if (ELEMENT_STATES.has(state)) {
          delete (element as JsonObject)[state];
        }
      }
    }
  }
  return copy;
}

export class ThemeJsonSchemaCheck extends BaseCheck {
  readonly id = 'theme-json/schema';
  readonly severity = 'error' as const;
  readonly description =
    'theme.json and every styles/ partial parse and validate against their $schema.';

  private readonly validators = new Map<
    string,
    ((data: unknown) => boolean) & { errors?: unknown }
  >();

  constructor(private readonly schemas: SchemaSource) {
    super();
  }

  run(theme: Theme): Finding[] {
    const findings: Finding[] = [];
    if (!theme.themeJson) {
      findings.push(
        this.finding(
          'theme.json',
          'theme.json is missing.',
          'Add a theme.json: block themes take their settings and styles from it.'
        )
      );
    }
    // Partials are still validated, so both problems can be fixed in one pass.
    const files: JsonFile[] = [...(theme.themeJson ? [theme.themeJson] : []), ...theme.partials];
    return [...findings, ...files.flatMap((file) => this.validate(file))];
  }

  private validate(file: JsonFile): Finding[] {
    if (file.json === undefined) {
      return [
        this.finding(file.path, `Not valid JSON: ${file.parseError}`, 'Fix the JSON syntax.'),
      ];
    }
    if (file.json === null || typeof file.json !== 'object' || Array.isArray(file.json)) {
      return [
        this.finding(
          file.path,
          'The root is not a JSON object.',
          'Use a top-level object: { "version": 3, "settings": …, "styles": … }.'
        ),
      ];
    }
    const url = (file.json as JsonObject).$schema;
    if (typeof url !== 'string') {
      return [
        this.finding(
          file.path,
          'No $schema.',
          'Add "$schema": "https://schemas.wp.org/wp/<version>/theme.json" for the WordPress floor.'
        ),
      ];
    }
    const validate = this.validator(url);
    if (!validate) {
      return [
        {
          ...this.finding(
            file.path,
            `No bundled schema for ${url}, so the file was not validated.`,
            'Pass --schema <file> with a pinned copy, or bundle the version in scripts/schemas/.'
          ),
          severity: 'warning',
        },
      ];
    }
    // The breakpoint adaptation is only for the bundled 7.1 schema; an explicit
    // override must see the document exactly as written.
    const adapt = !this.schemas.isOverride?.(url);
    const input = adapt ? schemaInput(file.json as JsonObject, url) : (file.json as JsonObject);
    const findings: Finding[] = [];
    if (!validate(input)) {
      const errors = (validate.errors ?? []) as { instancePath: string; message?: string }[];
      const relevant = errors.filter((e) => !BRANCH_NOISE.test(e.message ?? ''));
      // Never report a failed validation as an empty finding list.
      for (const e of relevant.length ? relevant : errors) {
        const path = e.instancePath
          .split('/')
          .filter(Boolean)
          // JSON Pointer escapes: ~1 is "/", ~0 is "~".
          .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
        findings.push(
          this.finding(
            file.path,
            `${e.instancePath || '(root)'} ${e.message}`,
            'Match the theme.json schema for this WordPress version.',
            {
              line: lineOfPath(file.text, path),
              path: path.join('.') || undefined,
            }
          )
        );
      }
    }
    findings.push(
      ...(adapt ? this.breakpointFindings(file, file.json as JsonObject, input, url, validate) : [])
    );
    return findings;
  }

  /** A pseudo-selector the 7.1 schema accepts, used to check breakpoint contents. */
  private static readonly STATE_PROXY = [
    ':hover',
    ':focus',
    ':focus-visible',
    ':active',
    ':any-link',
    ':link',
    ':visited',
  ];

  /**
   * Validate supported element breakpoints by checking each value as the element's
   * own style object. Reports with the real (@mobile…) path.
   */
  private breakpointFindings(
    file: JsonFile,
    document: JsonObject,
    filtered: JsonObject,
    url: string,
    validate: ((data: unknown) => boolean) & { errors?: unknown }
  ): Finding[] {
    if (!url.includes('/wp/7.1/')) {
      return [];
    }
    const elements = (document.styles as JsonObject | undefined)?.elements;
    if (!elements || typeof elements !== 'object' || Array.isArray(elements)) {
      return [];
    }
    const out: Finding[] = [];
    const pointer = (segment: string): string => segment.replace(/~/g, '~0').replace(/\//g, '~1');
    for (const [elementName, element] of Object.entries(elements as JsonObject)) {
      if (!element || typeof element !== 'object' || Array.isArray(element)) {
        continue;
      }
      for (const state of Object.keys(element)) {
        if (!ELEMENT_STATES.has(state)) {
          continue;
        }
        const copy = JSON.parse(JSON.stringify(filtered)) as JsonObject;
        // Validate the breakpoint's contents against the element's own style rules,
        // without needing the element to support any pseudo-selector.
        ((copy.styles as JsonObject).elements as JsonObject)[elementName] = (element as JsonObject)[
          state
        ];
        if (validate(copy)) {
          continue;
        }
        const base = `/styles/elements/${pointer(elementName)}`;
        const errors = (validate.errors ?? []) as { instancePath: string; message?: string }[];
        const relevant = errors.filter((e) => !BRANCH_NOISE.test(e.message ?? ''));
        for (const e of relevant.length ? relevant : errors) {
          if (e.instancePath !== base && !e.instancePath.startsWith(`${base}/`)) {
            continue;
          }
          const real = `${base}/${pointer(state)}${e.instancePath.slice(base.length)}`;
          const path = real
            .split('/')
            .filter(Boolean)
            .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
          out.push(
            this.finding(
              file.path,
              `${real} ${e.message}`,
              'Match the theme.json schema for this WordPress version.',
              { line: lineOfPath(file.text, path), path: path.join('.') || undefined }
            )
          );
        }
      }
    }
    return out;
  }

  private validator(
    url: string
  ): (((data: unknown) => boolean) & { errors?: unknown }) | undefined {
    if (!this.validators.has(url)) {
      const schema = this.schemas.load(url);
      if (!schema) {
        return undefined;
      }
      const copy = { ...schema };
      delete copy.$schema;
      this.validators.set(
        url,
        new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(copy)
      );
    }
    return this.validators.get(url);
  }
}

/** Preset lists whose slugs must be unique. */
const PRESET_LISTS: [string, string][] = [
  ['color', 'palette'],
  ['color', 'gradients'],
  ['color', 'duotone'],
  ['typography', 'fontSizes'],
  ['typography', 'fontFamilies'],
  ['spacing', 'spacingSizes'],
  ['shadow', 'presets'],
  ['border', 'radiusSizes'],
];

export class DuplicateSlugCheck extends BaseCheck {
  readonly id = 'theme-json/duplicate-slug';
  readonly severity = 'error' as const;
  readonly description = 'No preset slug is defined twice in the same list.';

  run(theme: Theme): Finding[] {
    return [theme.themeJson, ...theme.partials].flatMap((file) => {
      const settings = ((file?.json as JsonObject | undefined)?.settings ?? {}) as JsonObject;
      return PRESET_LISTS.flatMap(([group, key]) => {
        const list = ((settings[group] ?? {}) as JsonObject)[key];
        if (!Array.isArray(list)) {
          return [];
        }
        const seen = new Set<string>();
        const out: Finding[] = [];
        for (const entry of list) {
          const slug = (entry as JsonObject | null)?.slug;
          if (typeof slug !== 'string') {
            continue;
          }
          if (seen.has(slug)) {
            out.push(
              this.finding(
                file!.path,
                `settings.${group}.${key} defines "${slug}" more than once.`,
                'Remove or rename the duplicate; the later entry silently wins.',
                {
                  path: `settings.${group}.${key}`,
                  line: lineOfPath(file!.text, ['settings', group, key]),
                }
              )
            );
          }
          seen.add(slug);
        }
        return out;
      });
    });
  }
}

export class DeclaredFilesCheck extends BaseCheck {
  readonly id = 'theme-json/declared-files';
  readonly severity = 'error' as const;
  readonly description =
    'Every customTemplates and templateParts entry in theme.json has its file.';

  run(theme: Theme): Finding[] {
    const json = (theme.themeJson?.json ?? {}) as JsonObject;
    const has = (folder: string, name: string): boolean =>
      [...theme.templates, ...theme.parts].some((f) => f.path === `${folder}/${name}.html`);
    const out: Finding[] = [];
    for (const [key, folder] of [
      ['customTemplates', 'templates'],
      ['templateParts', 'parts'],
    ] as const) {
      const list = json[key];
      for (const entry of Array.isArray(list) ? list : []) {
        const name = (entry as JsonObject | null)?.name;
        if (typeof name === 'string' && !has(folder, name)) {
          out.push(
            this.finding(
              'theme.json',
              `${key} declares "${name}" but ${folder}/${name}.html does not exist.`,
              `Add ${folder}/${name}.html or remove the entry.`,
              {
                path: key,
                line: lineOfPath(theme.themeJson!.text, [key]),
              }
            )
          );
        }
      }
    }
    return out;
  }
}

export class UndeclaredPartCheck extends BaseCheck {
  readonly id = 'theme-json/undeclared-part';
  readonly severity = 'warning' as const;
  readonly description =
    'Every parts/ file is declared in theme.json templateParts, so it has a title and area.';

  run(theme: Theme): Finding[] {
    const list = ((theme.themeJson?.json ?? {}) as JsonObject).templateParts;
    const declared = new Set(
      (Array.isArray(list) ? list : []).map((e) => (e as JsonObject | null)?.name)
    );
    return theme.parts
      .filter((part) => !declared.has(part.path.replace(/^parts\/|\.html$/g, '')))
      .map((part) =>
        this.finding(
          part.path,
          'This part is not declared in theme.json templateParts.',
          'Add { "name", "title", "area" } to templateParts so the Site Editor labels and places it.'
        )
      );
  }
}
