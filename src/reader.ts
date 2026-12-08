import MarkdownIt from 'markdown-it';
import math from '@vscode/markdown-it-katex';
import 'katex/dist/katex.min.css';
import './styles/reader.css';

declare global {
  interface Window {
    markdownReader: {
      document(): Promise<string>;
      image(reference: string): Promise<string | null>;
    };
  }
}

async function display(root: HTMLElement) {
  const source = await window.markdownReader.document();
  const md = new MarkdownIt().use(math, { throwOnError: false, enableFencedBlocks: true });
  const renderImage = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    const image = tokens[index];
    const src = image.attrGet('src') || '';
    if (!/^(https?:\/\/|data:image\/)/i.test(src)) {
      image.attrs = image.attrs?.filter(([name]) => name !== 'src') ?? [];
      image.attrSet('data-local-image', src);
    }
    return renderImage(tokens, index, options, env, renderer);
  };
  root.innerHTML = md.render(source);
  const ids = new Set<string>();
  root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6').forEach(heading => {
    const stem = (heading.textContent || '').toLowerCase().trim().replace(/[^\p{L}\p{N}_\s-]/gu, '').replace(/\s+/g, '-');
    let id = stem;
    for (let n = 1; ids.has(id); n++) id = stem + '-' + n;
    ids.add(id);
    heading.id = id;
  });
  root.querySelectorAll('a').forEach(link => {
    const href = link.getAttribute('href') || '';
    if (/^https?:\/\//i.test(href)) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else if (!href.startsWith('#')) {
      link.removeAttribute('href');
    }
  });
  root.querySelectorAll('table').forEach(table => {
    const wrapper = document.createElement('div');
    wrapper.className = 'table-scroll';
    table.replaceWith(wrapper);
    wrapper.append(table);
  });
  const images = new Map<string, Promise<string | null>>();
  await Promise.all(Array.from(root.querySelectorAll<HTMLImageElement>('img[data-local-image]'), async image => {
    const reference = image.dataset.localImage!;
    if (!images.has(reference)) images.set(reference, window.markdownReader.image(reference));
    const url = await images.get(reference);
    if (url) image.src = url;
    else image.replaceWith(document.createTextNode('图片无法加载：' + reference));
  }));
}

const root = document.querySelector<HTMLElement>('main')!;
display(root).catch(() => { root.textContent = '无法读取这份 Markdown 文件。'; });
