import { createHash } from 'node:crypto';
import { runSteps, type Steps } from '../steps';
import { isLocDefinition, stripLocations } from './locations';
import type { TextRange } from './textRange';

/** How much text is hashed in one step: lines with locations take the longest. */
const STEP_BYTES = 256 * 1024;
const NEWLINE = 0x0a;
const LOC = Buffer.from('loc(');
const decoder = new TextDecoder('utf-8');

/**
 * Hash of a dump's text with trailing whitespace and locations normalised
 * away. Works on byte ranges so a 200 MB file is hashed without
 * decoding most of it: only lines that mention `loc(` or start with `#loc`
 * are turned into strings.
 */
export function* fingerprintRanges(input: Uint8Array, ranges: readonly TextRange[]): Steps<string> {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const hash = createHash('sha1');
  // Blank lines are held back so trailing ones (separators before the next header) don't count.
  let pendingBlank = 0;
  let stepBytes = 0;
  for (const range of ranges) {
    // Clean lines are hashed in contiguous runs; only special lines break a run.
    let runStart = range.start;
    let pos = range.start;
    // Bounded to the range: an unbounded search would scan to a far-off match once per dump.
    let nextLoc = indexWithin(bytes, LOC, pos, range.end);
    while (pos < range.end) {
      if (stepBytes >= STEP_BYTES) {
        yield;
        stepBytes = 0;
      }
      const nl = bytes.indexOf(NEWLINE, pos);
      const lineEnd = nl < 0 || nl >= range.end ? range.end : nl;
      stepBytes += lineEnd - pos;
      if (nextLoc >= 0 && nextLoc < pos) nextLoc = indexWithin(bytes, LOC, pos, range.end);
      const hasLoc = nextLoc >= 0 && nextLoc < lineEnd;
      const trailing = lineEnd > pos && isTrailingSpace(bytes[lineEnd - 1]!);
      const noNewline = lineEnd === range.end;
      if (isBlank(bytes, pos, lineEnd)) {
        hash.update(bytes.subarray(runStart, pos));
        pendingBlank++;
        runStart = lineEnd + 1;
        pos = lineEnd + 1;
        continue;
      }
      if (pendingBlank > 0) {
        hash.update('\n'.repeat(pendingBlank));
        pendingBlank = 0;
      }
      if (hasLoc || trailing || noNewline || startsWithLocDef(bytes, pos, lineEnd)) {
        hash.update(bytes.subarray(runStart, pos));
        const line = decoder.decode(bytes.subarray(pos, lineEnd));
        if (!isLocDefinition(line)) hash.update(stripLocations(line).trimEnd() + '\n');
        runStart = lineEnd + 1;
      }
      pos = lineEnd + 1;
    }
    hash.update(bytes.subarray(runStart, Math.min(pos, range.end)));
  }
  return hash.digest('base64');
}

export function fingerprintText(text: string): string {
  const bytes = Buffer.from(text, 'utf8');
  return runSteps(fingerprintRanges(bytes, [{ start: 0, end: bytes.length, firstLine: 0 }]));
}

function indexWithin(bytes: Buffer, needle: Buffer, from: number, to: number): number {
  const at = bytes.subarray(from, to).indexOf(needle);
  return at < 0 ? -1 : from + at;
}

function isBlank(bytes: Buffer, start: number, end: number): boolean {
  for (let i = start; i < end; i++) if (!isTrailingSpace(bytes[i]!)) return false;
  return true;
}

function isTrailingSpace(b: number): boolean {
  return b === 0x20 || b === 0x09 || b === 0x0d;
}

function startsWithLocDef(bytes: Buffer, start: number, end: number): boolean {
  let i = start;
  while (i < end && (bytes[i] === 0x20 || bytes[i] === 0x09)) i++;
  return (
    bytes[i] === 0x23 && bytes[i + 1] === 0x6c && bytes[i + 2] === 0x6f && bytes[i + 3] === 0x63
  );
}
