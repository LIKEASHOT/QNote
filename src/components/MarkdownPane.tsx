import { useEffect, useRef, useState } from 'react';
import type { MarkdownDocument } from '../types';

export function MarkdownPane({ doc, active }: { doc: MarkdownDocument; active: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const page = frame.current?.contentDocument;
    const root = page?.querySelector('main');
    if (!loaded || !page || !root) return;
    const article = page.createElement('article');
    let canceled = false;
    const initial = !root.firstElementChild;
    if (initial) root.append(article);
    const render = async () => {
      const { display } = await import('../reader');
      await display(article, doc);
      if (initial || canceled) return;
      await Promise.all(Array.from(article.querySelectorAll<HTMLImageElement>('img[data-local-image]'), image =>
        image.decode().catch(() => undefined)));
      if (canceled) return;
      const viewport = page.defaultView;
      if (!viewport) return;
      const offset = viewport.scrollY;
      const headings = Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'));
      const anchor = headings.reverse().find(h => h.offsetHeight && h.getBoundingClientRect().top <= 0);
      const anchorTop = anchor?.getBoundingClientRect().top ?? 0;
      root.replaceChildren(article);
      const updated = anchor && page.getElementById(anchor.id);
      viewport.scrollTo(0, updated ? viewport.scrollY + updated.getBoundingClientRect().top - anchorTop : offset);
    };
    void render().catch(() => {
      if (initial && !canceled) article.textContent = '无法读取这份 Markdown 文件。';
    });
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && ['w', 't', 'f', 'k'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        window.dispatchEvent(new KeyboardEvent('keydown', event));
      }
    };
    page.addEventListener('keydown', onKey);
    return () => {
      canceled = true;
      page.removeEventListener('keydown', onKey);
    };
  }, [loaded, doc]);
  return <iframe ref={frame} src="./reader.html" title={doc.title}
    className={active ? 'w-full h-full border-0 bg-white' : 'hidden'}
    sandbox="allow-same-origin allow-popups" onLoad={() => setLoaded(true)} />;
}
