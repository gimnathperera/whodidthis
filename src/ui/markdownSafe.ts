/**
 * Commit messages and author names are untrusted. Everything they contain is
 * escaped so Markdown, HTML, links, autolinks, images and theme icons are shown as
 * plain text.
 */
const SPECIAL = /[\\`*_{}[\]()#+\-.!|<>~:$&=^"']/g;

export function escapeMarkdown(text: string): string {
  return text.replace(SPECIAL, (ch) => '\\' + ch);
}

/**
 * Escapes multi-line text and keeps its line breaks. Leading indentation is
 * preserved without turning lines into code blocks.
 */
export function escapeMultiline(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
      const rest = line.slice(indent.length);
      const nbsp = indent.replace(/\t/g, '    ').replace(/ /g, '\u00a0');
      return nbsp + escapeMarkdown(rest);
    })
    .join('  \n');
}

/** Limits a body to `maxLines` non-trailing lines, adding an ellipsis line when cut. */
export function limitLines(text: string, maxLines: number): string {
  const lines = text.split(/\r?\n/);
  if (lines.length <= maxLines) return text;
  return [...lines.slice(0, maxLines), '…'].join('\n');
}

/** A `command:` link. Only commands in the hover's allow-list are executed by VS Code. */
export function commandLink(label: string, command: string, args: unknown, tooltip?: string): string {
  const query = encodeURIComponent(JSON.stringify([args]));
  const title = tooltip ? ` "${tooltip.replace(/["\\]/g, '')}"` : '';
  return `[${label}](command:${command}?${query}${title})`;
}
