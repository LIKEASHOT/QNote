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
    root.replaceChildren(article);
    void import('../reader').then(({ display }) => display(article, doc)).catch(() => {
      article.textContent = '无法读取这份 Markdown 文件。';
    });
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && ['w', 't', 'f', 'k'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        window.dispatchEvent(new KeyboardEvent('keydown', event));
      }
    };
    page.addEventListener('keydown', onKey);
    return () => page.removeEventListener('keydown', onKey);
  }, [loaded, doc.id, doc.source]);
  return <iframe ref={frame} src="./reader.html" title={doc.title}
    className={active ? 'w-full h-full border-0 bg-white' : 'hidden'}
    sandbox="allow-same-origin allow-popups" onLoad={() => setLoaded(true)} />;
}
