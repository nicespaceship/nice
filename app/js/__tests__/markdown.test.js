/**
 * Markdown.render: the reply renderer the NICE chat, Code, Space and the crew
 * cards share. setup.js loads it as a global.
 */
import { describe, it, expect } from 'vitest';

describe('Markdown.render lists', () => {
  it('puts no line breaks between list items or under the list', () => {
    const html = Markdown.render('Ideas:\n\n- Morning ritual\n- Neighborhood\n\n1. One\n2. Two\n\nWant more?');
    expect(html).toContain('<ul><li>Morning ritual</li><li>Neighborhood</li></ul>');
    expect(html).toContain('<ol><li class="monitor-ol-item">One</li><li class="monitor-ol-item">Two</li></ol>');
    expect(html).not.toMatch(/<\/(ul|ol)><br>/);
    expect(html).toContain('Want more?');
  });

  it('keeps line breaks in ordinary text', () => {
    expect(Markdown.render('Line one\nLine two')).toBe('<p>Line one<br>Line two</p>');
  });
});

describe('Markdown.render links', () => {
  it('links [text](https://…) once, and leaves other schemes as text', () => {
    const html = Markdown.render('See [Node <b>releases</b>](https://nodejs.org/en/a?x=1&y="2") and [bad](javascript:alert(1)).');
    const box = document.createElement('div');
    box.innerHTML = html;
    const links = [...box.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://nodejs.org/en/a?x=1&y="2"');
    expect(links[0].textContent).toBe('Node <b>releases</b>');
    expect(box.querySelector('b')).toBeNull();
    expect(box.textContent).toContain('[bad](javascript:alert(1))');
  });
});
