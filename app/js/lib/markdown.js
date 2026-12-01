/* ═══════════════════════════════════════════════════════════════════
   NICE — Markdown
   Turns a model's reply into HTML for the NICE chat, Code, Space and
   the crew cards. Runs on raw text: fenced code is held aside, the
   rest is escaped before any markup is added, and links are http and
   https only. Styles: the .monitor-* Markdown block in app.css.
═══════════════════════════════════════════════════════════════════ */
const Markdown = (() => {
  function render(text) {
    // Extract fenced code blocks BEFORE escaping (preserve raw content)
    const codeBlocks = [];
    let s = text.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(
        '<pre class="monitor-code-block"' + (lang ? ' data-lang="' + Utils.escAttr(lang) + '"' : '') + '>' +
        '<code>' + Utils.esc(code.replace(/\n$/, '')) + '</code></pre>'
      );
      return '\x00CODE' + idx + '\x00';
    });

    // Escape remaining text
    s = Utils.esc(s);

    // Inline code: `text`
    s = s.replace(/`([^`]+?)`/g, '<code class="monitor-inline-code">$1</code>');
    // Bold: **text** or __text__
    s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__(.+?)__/g, '<strong>$1</strong>');
    // Italic: *text* or _text_ (but not inside words)
    s = s.replace(/(?<!\w)\*([^*]+?)\*(?!\w)/g, '<em>$1</em>');
    // Markdown links [text](https://…): http and https only. Held aside as
    // tokens so the bare-URL pass below doesn't link the address again.
    const mdLinks = [];
    s = s.replace(/\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)<]+)\)/g, (m, label, url) => {
      mdLinks.push(`<a href="${url.replace(/"/g, '&quot;').replace(/'/g, '&#39;')}" target="_blank" rel="noopener noreferrer" class="monitor-link">${label}</a>`);
      return '\x00LINK' + (mdLinks.length - 1) + '\x00';
    });
    // URLs → clickable links (after escaping so &amp; etc. are already in place)
    // s is already HTML-escaped here, but esc() doesn't touch quotes, so a
    // model-emitted URL with a " would break out of href and inject a handler.
    // Escape quotes for the attribute; the link text keeps the already-escaped url.
    s = s.replace(/(?<![="'])(https?:\/\/[^\s<)]+)/g, (m, url) =>
      `<a href="${url.replace(/"/g, '&quot;').replace(/'/g, '&#39;')}" target="_blank" rel="noopener noreferrer" class="monitor-link">${url}</a>`);
    s = s.replace(/\x00LINK(\d+)\x00/g, (m, i) => mdLinks[+i] || '');
    // Headers: ### text, ## text, # text
    s = s.replace(/^###\s+(.+)$/gm, '<h4 class="monitor-h">$1</h4>');
    s = s.replace(/^##\s+(.+)$/gm, '<h3 class="monitor-h">$1</h3>');
    s = s.replace(/^#\s+(.+)$/gm, '<h3 class="monitor-h">$1</h3>');
    // Numbered lists: 1. text, 2. text, etc.
    s = s.replace(/^\d+\.\s+(.+)$/gm, '<li class="monitor-ol-item">$1</li>');
    // The newlines between items go, or the <br> pass below puts a blank
    // line between every item (and one under the list).
    s = s.replace(/(<li class="monitor-ol-item">.*<\/li>\n?)+/g, (m) => '<ol>' + m.replace(/\n/g, '') + '</ol>');
    // Bullet lists: lines starting with - or •
    s = s.replace(/^[\-•]\s+(.+)$/gm, '<li>$1</li>');
    s = s.replace(/(<li>(?:(?!class=).)*<\/li>\n?)+/g, (m) => '<ul>' + m.replace(/\n/g, '') + '</ul>');
    s = s.replace(/(<\/(?:ul|ol)>)\n(?!\n)/g, '$1');
    // Paragraphs: double newlines
    s = s.replace(/\n{2,}/g, '</p><p>');
    // Single newlines → <br>
    s = s.replace(/\n/g, '<br>');
    // Wrap in paragraph
    s = '<p>' + s + '</p>';
    // Clean empty paragraphs
    s = s.replace(/<p>\s*<\/p>/g, '');
    // Restore code blocks
    codeBlocks.forEach((block, i) => {
      s = s.replace('\x00CODE' + i + '\x00', block);
    });
    return s;
  }

  return { render };
})();
