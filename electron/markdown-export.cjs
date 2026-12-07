const fs = require('node:fs/promises');
const path = require('node:path');

const imageExtensions = new Map([
  ['image/apng', 'apng'],
  ['image/avif', 'avif'],
  ['image/bmp', 'bmp'],
  ['image/gif', 'gif'],
  ['image/heic', 'heic'],
  ['image/heif', 'heif'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/svg+xml', 'svg'],
  ['image/tiff', 'tiff'],
  ['image/vnd.microsoft.icon', 'ico'],
  ['image/webp', 'webp'],
  ['image/x-icon', 'ico'],
]);

const maxRemoteImageBytes = 20 * 1024 * 1024;

async function readImage(source) {
  const embedded = /^data:image\//i.test(source);
  const remote = /^https?:\/\//i.test(source);
  if (!embedded && !remote) return null;

  try {
    const response = await fetch(source, {
      credentials: 'omit',
      signal: remote ? AbortSignal.timeout(8000) : undefined,
    });
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    const extension = imageExtensions.get(mime);
    if (!response.ok || !extension || !response.body) {
      await response.body?.cancel();
      return null;
    }

    if (embedded) {
      const bytes = Buffer.from(await response.arrayBuffer());
      return bytes.length > 0 ? { extension, bytes } : null;
    }

    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > maxRemoteImageBytes) return null;
      chunks.push(chunk);
    }
    return length > 0 ? { extension, bytes: Buffer.concat(chunks, length) } : null;
  } catch {
    return null;
  }
}

async function createAssetDirectory(filePath) {
  const { dir, name } = path.parse(filePath);
  const stem = Buffer.byteLength(name) > 200 ? Array.from(name).slice(0, 50).join('') : name;
  for (let number = 1; ; number++) {
    const basename = number === 1 ? `${stem}.assets` : `${stem}.assets-${number}`;
    const directory = path.join(dir, basename);
    try {
      await fs.mkdir(directory);
      return directory;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function writeMarkdownExport(filePath, content, images) {
  const temporaryDirectory = await fs.mkdtemp(path.join(path.dirname(filePath), '.qnote-markdown-'));
  let assetDirectory;
  let committed = false;
  try {
    const imagePaths = new Map();
    const replacements = new Map();
    let nextImageNumber = 1;
    let skippedImages = 0;

    for (const { token, source, alt, fallback } of images) {
      if (!imagePaths.has(source)) {
        const image = await readImage(source);
        let relativePath = null;
        if (image) {
          assetDirectory ??= await createAssetDirectory(filePath);
          const filename = `image-${nextImageNumber++}.${image.extension}`;
          await fs.writeFile(path.join(assetDirectory, filename), image.bytes, { flag: 'wx' });
          const folder = encodeURIComponent(path.basename(assetDirectory)).replace(/\(/g, '%28').replace(/\)/g, '%29');
          relativePath = `${folder}/${filename}`;
        }
        imagePaths.set(source, relativePath);
      }

      const relativePath = imagePaths.get(source);
      if (relativePath) {
        const escapedAlt = alt.replace(/[\\[\]|]/g, '\\$&');
        replacements.set(token, `![${escapedAlt}](${relativePath})`);
      } else {
        skippedImages++;
        replacements.set(token, fallback.replace(/\|/g, '\\|'));
      }
    }

    const markdown = content.replace(/@@QN_IMAGE_[\da-f-]{36}@@/g, (token) => replacements.get(token) ?? token);
    const temporaryFile = path.join(temporaryDirectory, 'export.md');
    await fs.writeFile(temporaryFile, markdown, 'utf8');
    await fs.rename(temporaryFile, filePath);
    committed = true;
    return { skippedImages };
  } finally {
    const directories = [temporaryDirectory];
    if (!committed && assetDirectory) directories.push(assetDirectory);
    await Promise.allSettled(directories.map((directory) => fs.rm(directory, { recursive: true, force: true })));
  }
}

module.exports = { writeMarkdownExport };
