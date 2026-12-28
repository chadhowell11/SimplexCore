// @ts-check
// A guide article: a little markdown (# title, ## heading, - bullets, 1. steps, paragraphs) to blocks the page draws as
// text, never as HTML. {{tenant}} and {{platform}} become names. Pure.
/** @param {string} source @param {Record<string, string>} names */
export function parseArticle(source, names) {
  const s = source.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!(k in names)) throw new Error(`guide: unknown name {{${k}}}`); return names[k]; });
  /** @type {{ type: 'h' | 'p' | 'ul' | 'ol', text?: string, items?: string[] }[]} */ const blocks = [];
  let title = '';
  for (const part of s.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
    const lines = part.split('\n').map((l) => l.trim());
    if (lines[0].startsWith('# ')) title = lines[0].slice(2);
    else if (lines[0].startsWith('## ')) blocks.push({ type: 'h', text: lines[0].slice(3) });
    else if (lines.every((l) => l.startsWith('- '))) blocks.push({ type: 'ul', items: lines.map((l) => l.slice(2)) });
    else if (lines.every((l) => /^\d+\. /.test(l))) blocks.push({ type: 'ol', items: lines.map((l) => l.replace(/^\d+\. /, '')) });
    else blocks.push({ type: 'p', text: lines.join(' ') });
  }
  if (!title) throw new Error('guide: an article starts with "# Title"');
  return { title, blocks };
}
