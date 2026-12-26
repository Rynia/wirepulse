import { ACCENTS, THEMES } from "./themes.js";
import { truncateToWidth, wrapLabel } from "./text-metrics.js";
import type { AccentColor } from "./types.js";
import { validateSvg } from "./validator.js";

export interface ProfileConfig {
  name: string;
  headline?: string;
  bio?: string;
  stats?: Array<{ label: string; value: string | number }>;
  stack?: string[];
  projects?: Array<{ name: string; description: string }>;
}

export type ProfileTheme = "light" | "dark";

export interface ProfileCard {
  id: string;
  alt: string;
  width: number;
  height: number;
  light: string;
  dark: string;
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function checkedText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || Array.from(value).length > max) {
    throw new Error(`${field} must be a non-empty string of at most ${max} characters`);
  }
  // XML 1.0 cannot represent these control characters or unpaired surrogates.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/u.test(value)) {
    throw new Error(`${field} contains invalid XML characters`);
  }
  return value.trim().replace(/\s+/gu, " ");
}

function list<T>(
  value: unknown, field: string, max: number, item: (entry: unknown, field: string) => T,
): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw new Error(`${field} must be an array of at most ${max} entries`);
  }
  return value.map((entry, index) => item(entry, `${field}[${index}]`));
}

/** Validate a local JSON snapshot before generating any files. No network calls. */
export function parseProfileConfig(value: unknown): ProfileConfig {
  const input = object(value, "Profile config");
  return {
    name: checkedText(input.name, "name", 100),
    headline: input.headline === undefined ? undefined : checkedText(input.headline, "headline", 160),
    bio: input.bio === undefined ? undefined : checkedText(input.bio, "bio", 280),
    stats: list(input.stats, "stats", 4, (entry, field) => {
      const stat = object(entry, field);
      return {
        label: checkedText(stat.label, `${field}.label`, 60),
        value: checkedText(typeof stat.value === "number" && Number.isFinite(stat.value)
          ? String(stat.value) : stat.value, `${field}.value`, 40),
      };
    }),
    stack: list(input.stack, "stack", 8, (entry, field) => checkedText(entry, field, 60)),
    projects: list(input.projects, "projects", 3, (entry, field) => {
      const project = object(entry, field);
      return {
        name: checkedText(project.name, `${field}.name`, 100),
        description: checkedText(project.description, `${field}.description`, 180),
      };
    }),
  };
}

function escapeXml(value: string): string {
  // Encode punctuation that validateSvg deliberately scans for as well as XML syntax.
  // User-supplied strings are text only, even when they describe code or markup.
  return value
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;")
    .replace(/:/g, "&#58;").replace(/=/g, "&#61;").replace(/@/g, "&#64;");
}

const WIDE = 720;
const NARROW = 350;
const MARGIN = 24;

function palette(theme: ProfileTheme) {
  return THEMES[theme === "light" ? "paper" : "midnight"].palette;
}

function accent(theme: ProfileTheme, color: AccentColor) {
  return ACCENTS[color][theme];
}

function text(value: string, x: number, y: number, size: number, fill: string, weight = 400): string {
  return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;
}

function rect(x: number, y: number, width: number, height: number, radius: number, fill: string, stroke?: string): string {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ""}/>`;
}

function label(title: string, theme: ProfileTheme): string {
  return text(title, MARGIN, 35, 16, palette(theme).textPrimary, 700);
}

interface CardRenderer {
  id: string;
  width: number;
  height: number;
  alt(config: ProfileConfig): string;
  body(config: ProfileConfig, theme: ProfileTheme): string;
}

const hero: CardRenderer = {
  id: "hero",
  width: WIDE,
  height: 212,
  alt: (config) => [config.name, config.headline, config.bio].filter(Boolean).join(" · "),
  body(config, theme) {
    const p = palette(theme);
    const a = accent(theme, "cyan");
    const lines = wrapLabel(config.bio ?? "", 505, 17, false, 2);
    return [
      rect(MARGIN, 24, 94, 24, 12, a.softBg),
      text("PROFILE", MARGIN + 13, 41, 12, a.text, 700),
      text(truncateToWidth(config.name, 500, 40, true), MARGIN, 98, 40, p.textPrimary, 700),
      ...(config.headline ? [text(truncateToWidth(config.headline, 505, 20, true), MARGIN, 129, 20, a.text, 600)] : []),
      ...(config.bio ? lines.map((line, i) => text(line, MARGIN, config.headline ? 160 + i * 24 : 132 + i * 24, 17, p.textSecondary)) : []),
      // Original geometric motif, not a fetched image or avatar.
      `<g aria-hidden="true" fill="none" stroke="${a.stroke}" stroke-width="2">
        <rect x="568" y="40" width="110" height="110" rx="24" opacity=".24"/>
        <path d="M580 122 L619 83 L660 122" opacity=".65"/>
        <circle cx="580" cy="122" r="7" fill="${p.cardBg}"/>
        <circle cx="619" cy="83" r="14" fill="${p.cardBg}"/>
        <circle cx="660" cy="122" r="7" fill="${p.cardBg}"/>
        <path d="M619 150 V174 H663" opacity=".5"/>
        <circle cx="663" cy="174" r="4" fill="${a.stroke}"/>
      </g>`,
    ].join("\n  ");
  },
};

const stats: CardRenderer = {
  id: "stats",
  width: NARROW,
  height: 244,
  alt: (config) => `Stats: ${config.stats?.map(({ label, value }) => `${label} ${value}`).join(", ") || "No stats yet"}`,
  body(config, theme) {
    const p = palette(theme);
    const a = accent(theme, "emerald");
    const cards = (config.stats ?? []).map(({ label: name, value }, i) => {
      const x = MARGIN + (i % 2) * 156;
      const y = 51 + Math.floor(i / 2) * 89;
      return [
        rect(x, y, 146, 79, 12, p.bgSecondary, p.cardBorder),
        text(truncateToWidth(name, 118, 14), x + 13, y + 23, 14, p.textSecondary),
        text(truncateToWidth(String(value), 118, 25, true), x + 13, y + 57, 25, a.text, 700),
      ].join("\n  ");
    });
    return [label("Stats", theme), ...cards, ...(!cards.length ? [text("No stats yet", MARGIN, 73, 15, p.textSecondary)] : [])].join("\n  ");
  },
};

const stack: CardRenderer = {
  id: "stack",
  width: NARROW,
  height: 244,
  alt: (config) => `Tech stack: ${config.stack?.join(", ") || "No technologies yet"}`,
  body(config, theme) {
    const p = palette(theme);
    const a = accent(theme, "violet");
    const chips = (config.stack ?? []).map((name, i) => {
      const x = MARGIN + (i % 2) * 156;
      const y = 51 + Math.floor(i / 2) * 44;
      return [
        rect(x, y, 146, 36, 10, a.softBg),
        `<circle cx="${x + 13}" cy="${y + 18}" r="3" fill="${a.stroke}"/>`,
        text(truncateToWidth(name, 112, 14, true), x + 24, y + 23, 14, a.text, 600),
      ].join("\n  ");
    });
    return [label("Tech stack", theme), ...chips, ...(!chips.length ? [text("No technologies yet", MARGIN, 73, 15, p.textSecondary)] : [])].join("\n  ");
  },
};

const projects: CardRenderer = {
  id: "projects",
  width: WIDE,
  height: 300,
  alt: (config) => `Projects: ${config.projects?.map(({ name, description }) => `${name} — ${description}`).join("; ") || "No projects yet"}`,
  body(config, theme) {
    const p = palette(theme);
    const a = accent(theme, "blue");
    const rows = (config.projects ?? []).map(({ name, description }, i) => {
      const y = 50 + i * 80;
      return [
        rect(MARGIN, y, WIDE - MARGIN * 2, 72, 10, p.bgSecondary, p.cardBorder),
        rect(MARGIN + 12, y + 12, 42, 42, 10, a.softBg),
        text(String(i + 1).padStart(2, "0"), MARGIN + 22, y + 38, 16, a.text, 700),
        text(truncateToWidth(name, 580, 17, true), MARGIN + 66, y + 25, 17, p.textPrimary, 700),
        ...wrapLabel(description, 580, 14, false, 2).map((line, j) =>
          text(line, MARGIN + 66, y + 43 + j * 17, 14, p.textSecondary)),
      ].join("\n  ");
    });
    return [label("Projects", theme), ...rows, ...(!rows.length ? [text("No projects yet", MARGIN, 73, 15, p.textSecondary)] : [])].join("\n  ");
  },
};

// Each card owns its layout and accessible description; future cards can be added here.
const RENDERERS: CardRenderer[] = [hero, stats, stack, projects];

function renderCard(renderer: CardRenderer, config: ProfileConfig, theme: ProfileTheme): string {
  const { id, width, height } = renderer;
  const p = palette(theme);
  const title = id === "hero" ? "Profile" : id === "stack" ? "Tech stack" : id[0].toUpperCase() + id.slice(1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${id}-title ${id}-desc" font-family="${escapeXml(p.fontFamily)}">
  <title id="${id}-title">${title}</title>
  <desc id="${id}-desc">${escapeXml(renderer.alt(config))}</desc>
  ${rect(0.5, 0.5, width - 1, height - 1, 18, p.cardBg, p.cardBorder)}
  ${renderer.body(config, theme)}
</svg>\n`;
  const result = validateSvg(svg);
  if (!result.githubSafe) {
    throw new Error(`Profile card ${id} (${theme}) failed SVG validation: ${result.issues.map((issue) => issue.code).join(", ")}`);
  }
  return svg;
}

/** Generate standalone, deterministic light and dark SVGs from the same snapshot. */
export function generateProfileCards(input: unknown): ProfileCard[] {
  const config = parseProfileConfig(input);
  return RENDERERS.map((renderer) => ({
    id: renderer.id,
    alt: renderer.alt(config),
    width: renderer.width,
    height: renderer.height,
    light: renderCard(renderer, config, "light"),
    dark: renderCard(renderer, config, "dark"),
  }));
}

/**
 * GitHub strips custom layout CSS in READMEs and constrains images to the
 * container width. Two inline 350px pictures wrap naturally when space is
 * tight, with a light fallback for clients without <source>.
 */
export function buildProfileReadme(cards: readonly ProfileCard[], assetDirectory = "profile"): string {
  if (/^[\\/]/.test(assetDirectory)) throw new Error("Profile asset directory must be relative to the README");
  const prefix = assetDirectory.split("/").map(encodeURIComponent).join("/").replace(/\/$/, "");
  const asset = (name: string) => prefix ? `${prefix}/${encodeURIComponent(name)}` : encodeURIComponent(name);
  const picture = (card: ProfileCard) => [
    "  <picture>",
    `    <source media="(prefers-color-scheme: dark)" srcset="${escapeXml(asset(`${card.id}-dark.svg`))}" />`,
    `    <source media="(prefers-color-scheme: light)" srcset="${escapeXml(asset(`${card.id}-light.svg`))}" />`,
    `    <img alt="${escapeXml(card.alt)}" width="${card.width}" src="${escapeXml(asset(`${card.id}-light.svg`))}" />`,
    "  </picture>",
  ].join("\n");
  const rows: string[] = [];
  let row: string[] = [];
  const flush = () => {
    if (row.length) rows.push(`<p align="center">\n${row.join("\n")}\n</p>`);
    row = [];
  };
  for (const card of cards) {
    if (card.width === WIDE) flush();
    row.push(picture(card));
    if (card.width === WIDE || row.length === 2) flush();
  }
  flush();
  return rows.join("\n\n");
}
