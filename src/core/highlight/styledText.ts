import { isRecord } from '../typeGuards';
import type { TokenStyle } from './tokenColors';

/**
 * Text cut into runs, each with a style from `styles` (an index) or plain.
 * Plain data: it is posted to the webview as is.
 */
export interface StyledText {
  lines: StyledRun[][];
  styles: TokenStyle[];
}

export interface StyledRun {
  text: string;
  style?: number;
}

export function isStyledText(value: unknown): value is StyledText {
  if (!isRecord(value) || !Array.isArray(value['styles']) || !Array.isArray(value['lines']))
    return false;
  const styles = value['styles'];
  return (
    styles.every(isStyle) &&
    value['lines'].every(
      (line: unknown) =>
        Array.isArray(line) &&
        line.every(
          (run: unknown) =>
            isRecord(run) &&
            typeof run['text'] === 'string' &&
            (run['style'] === undefined ||
              (Number.isInteger(run['style']) &&
                typeof run['style'] === 'number' &&
                run['style'] >= 0 &&
                run['style'] < styles.length)),
        ),
    )
  );
}

const FLAGS = ['bold', 'italic', 'underline', 'strikethrough'] as const;

function isStyle(value: unknown): value is TokenStyle {
  return (
    isRecord(value) &&
    (value['foreground'] === undefined ||
      (typeof value['foreground'] === 'string' &&
        /^#[0-9a-fA-F]{3,8}$/.test(value['foreground']))) &&
    FLAGS.every((flag) => value[flag] === undefined || value[flag] === true)
  );
}
