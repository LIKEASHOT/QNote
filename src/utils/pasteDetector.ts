export interface CodeDetectionResult {
  isCode: boolean;
  language: string;
  confidence: number;
}

export function detectCode(text: string): CodeDetectionResult {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 15) {
    return { isCode: false, language: 'plaintext', confidence: 0 };
  }

  const lines = trimmed.split('\n');
  const lineCount = lines.length;

  // Signatures
  let javaScore = 0;
  let pythonScore = 0;
  let jsScore = 0;
  let sqlScore = 0;
  let rustScore = 0;

  // Java patterns
  if (/\b(public|private|protected)\s+(static\s+)?(class|interface|void|int|String|boolean|long)\b/.test(text)) javaScore += 4;
  if (/\b(System\.out\.println|import\s+java\.|@Override|synchronized|volatile)\b/.test(text)) javaScore += 4;
  if (/public\s+static\s+void\s+main/.test(text)) javaScore += 6;

  // Python patterns
  if (/^\s*def\s+\w+\s*\(.*?\):/m.test(text)) pythonScore += 5;
  if (/^\s*class\s+\w+(\(.*?\))?:/m.test(text)) pythonScore += 4;
  if (/^\s*(import\s+\w+|from\s+\w+\s+import)/m.test(text)) pythonScore += 4;
  if (/\bself\.\w+/.test(text)) pythonScore += 3;

  // JS / TS patterns
  if (/\b(const|let|var)\s+\w+\s*=\s*/.test(text)) jsScore += 3;
  if (/function\s+\w+\s*\(/.test(text) || /=>\s*\{/.test(text)) jsScore += 3;
  if (/\b(console\.log|export\s+default|export\s+const)\b/.test(text)) jsScore += 4;
  if (/\b(interface|type)\s+[A-Z]\w+\s*=\s*\{/.test(text)) jsScore += 4;

  // SQL patterns
  if (/\b(SELECT\s+.*?\s+FROM|INSERT\s+INTO|UPDATE\s+.*?\s+SET|CREATE\s+TABLE)\b/i.test(text)) sqlScore += 6;

  // Rust patterns
  if (/\b(fn\s+\w+|impl\s+\w+|let\s+mut\s+|match\s+\w+\s*\{)\b/.test(text)) rustScore += 5;

  // General code syntax heuristics (brackets, semicolons, indentations)
  let syntaxWeight = 0;
  if (/[{};]/.test(text)) syntaxWeight += 2;
  if (lines.some((l) => /^\s{2,8}\S/.test(l))) syntaxWeight += 2;

  const maxScore = Math.max(javaScore, pythonScore, jsScore, sqlScore, rustScore);
  const totalScore = maxScore + (lineCount > 2 ? syntaxWeight : 0);

  if (totalScore >= 4) {
    let bestLang = 'plaintext';
    if (javaScore === maxScore) bestLang = 'java';
    else if (pythonScore === maxScore) bestLang = 'python';
    else if (jsScore === maxScore) bestLang = 'typescript';
    else if (sqlScore === maxScore) bestLang = 'sql';
    else if (rustScore === maxScore) bestLang = 'rust';

    return {
      isCode: true,
      language: bestLang,
      confidence: Math.min(100, totalScore * 15),
    };
  }

  return { isCode: false, language: 'plaintext', confidence: 0 };
}

export function detectTextTable(text: string): string[][] | null {
  const lines = text.split(/\r\n?|\n/).filter((line) => line.trim() || line.includes('\t'));
  if (lines.length < 2) return null;

  const tabRows = lines.map((line) => line.split('\t'));
  const headerWidth = tabRows[0].length;
  if (headerWidth > 1 && tabRows.every((row) => Math.abs(row.length - headerWidth) <= 1)) {
    return tabRows;
  }

  const pipeRows = lines.map((line) => {
    const cells = line.trim().split(/(?<!\\)\|/);
    if (cells[0] === '') cells.shift();
    if (cells[cells.length - 1] === '') cells.pop();
    return cells.map((cell) => cell.trim().replace(/\\\|/g, '|'));
  });
  const [header, separator, ...body] = pipeRows;
  if (header.length < 2 || separator.length !== header.length ||
      !separator.every((cell) => /^:?-+:?$/.test(cell)) || body.some((row) => row.length < 2)) {
    return null;
  }

  return [header, ...body];
}
