import { basename } from 'node:path';
import { distinctFolders } from '../core/dump/distinctFolders';
import type { OpenSource, Session } from './session';

/** The folders that tell a source from others with the same name; empty when none has it. */
export function sourceFolder(session: Session, open: OpenSource): string {
  const folders = distinctFolders(session.sources.map((s) => s.source.path));
  return folders[session.sources.indexOf(open)] ?? '';
}

/** A source's file or folder name, with folders above it when another open one has the same name. */
export function sourceName(session: Session, open: OpenSource): string {
  const folder = sourceFolder(session, open);
  const name = basename(open.source.path);
  return folder ? `${folder}/${name}` : name;
}
