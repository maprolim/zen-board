// A small Markdown subset for the header card (headings, paragraphs, lists, bold, italic, code), as a tiny tree.
// shortcut: no tables, images, quotes or HTML; links keep their text. Upgrade if headers need more.
export type Inline = { t: "text" | "b" | "i" | "code"; s: string } | { t: "br" };
export type Block =
  | { t: "h"; n: number; s: Inline[] }
  | { t: "p"; s: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "hr" };

const INLINE = /\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|\b_(.+?)_\b|`(.+?)`|!?\[([^\]]*)\]\([^)]*\)/g;

export function inline(text: string): Inline[] {
  const out: Inline[] = [];
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    let at = 0;
    let m: RegExpExecArray | null;
    INLINE.lastIndex = 0;
    while ((m = INLINE.exec(line))) {
      if (m.index > at) out.push({ t: "text", s: line.slice(at, m.index) });
      if (m[1] != null || m[2] != null) out.push({ t: "b", s: m[1] != null ? m[1] : m[2] });
      else if (m[3] != null || m[4] != null) out.push({ t: "i", s: m[3] != null ? m[3] : m[4] });
      else if (m[5] != null) out.push({ t: "code", s: m[5] });
      else out.push({ t: "text", s: m[6] }); // link or image: its text
      at = m.index + m[0].length;
    }
    if (at < line.length) out.push({ t: "text", s: line.slice(at) });
    if (i < lines.length - 1) out.push({ t: "br" });
  });
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const blocks: Block[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length) blocks.push({ t: "p", s: inline(text.join("\n")) });
    text = [];
  };
  for (const raw of src.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    let m: RegExpMatchArray | null;
    if (!line) flush();
    else if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*$/))) (flush(), blocks.push({ t: "h", n: m[1].length, s: inline(m[2]) }));
    else if (/^([-*_])(\s*\1){2,}$/.test(line)) (flush(), blocks.push({ t: "hr" }));
    else if ((m = line.match(/^([-*+]|\d+[.)])\s+(.*)$/))) {
      flush();
      const kind = /\d/.test(m[1]) ? "ol" : "ul";
      const last = blocks[blocks.length - 1];
      if (last && last.t === kind) last.items.push(inline(m[2]));
      else blocks.push({ t: kind, items: [inline(m[2])] });
    } else text.push(line);
  }
  flush();
  return blocks;
}
