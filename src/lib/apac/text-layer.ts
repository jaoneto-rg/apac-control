export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

interface TextWord {
  text: string;
  confidence: number;
  bbox: { x0: number; x1: number; y0: number; y1: number };
}

interface TextLine { words: TextWord[]; }

export interface PdfTextLayout {
  text: string;
  blocks: Array<{ paragraphs: Array<{ lines: TextLine[] }> }>;
}

/** Builds line and word coordinates from PDF.js text items without rasterizing the page. */
export function buildPdfTextLayout(items: readonly unknown[], pageWidth: number, pageHeight: number, scale = 1): PdfTextLayout {
  const lines: Array<{ baseline: number; words: TextWord[]; text: string }> = [];
  for (const source of items) {
    if (!source || typeof source !== 'object') continue;
    const item = source as PdfTextItemLike;
    const value = item.str?.replace(/\s+/g, ' ').trim();
    const transform = item.transform;
    if (!value || !transform || transform.length < 6) continue;

    const baseline = pageHeight - transform[5] * scale;
    const fontHeight = Math.max((item.height ?? Math.abs(transform[3])) * scale, 1);
    let line = lines.find((candidate) => Math.abs(candidate.baseline - baseline) <= Math.max(fontHeight * 0.55, 2));
    if (!line) {
      line = { baseline, words: [], text: '' };
      lines.push(line);
    }
    line.baseline = (line.baseline + baseline) / 2;
    const x = transform[4] * scale;
    const fullWidth = Math.max((item.width ?? value.length * fontHeight * 0.5) * scale, value.length);
    const tokens = value.split(' ');
    const totalChars = tokens.reduce((sum, token) => sum + token.length, 0);
    let cursor = x;
    for (const token of tokens) {
      const tokenWidth = fullWidth * token.length / Math.max(totalChars, 1);
      line.words.push({
        text: token,
        confidence: 100,
        bbox: { x0: cursor, x1: Math.min(pageWidth, cursor + tokenWidth), y0: baseline - fontHeight, y1: baseline },
      });
      cursor += tokenWidth + fullWidth * Math.max(0, tokens.length - 1) / Math.max(totalChars, 1);
    }
  }

  lines.sort((left, right) => left.baseline - right.baseline);
  for (const line of lines) {
    line.words.sort((left, right) => left.bbox.x0 - right.bbox.x0);
    line.text = line.words.map((word) => word.text).join(' ');
  }
  return {
    text: lines.map((line) => line.text).join('\n'),
    blocks: [{ paragraphs: [{ lines: lines.map(({ words }) => ({ words })) }] }],
  };
}
