import type { EditorState } from '@codemirror/state';
import type { DataFile } from './dataset';
import { openWorkspace, type ParseError, type Workspace } from './parse';

/** Data-panel state that survives switching to the Layout tab and back. One per loaded version. */
export interface Session {
  /** Texts as loaded; "Reset" returns to these. */
  original: Record<DataFile, string>;
  ws: Workspace;
  states: Map<DataFile, EditorState>;
  active: DataFile;
  error: ParseError | null;
}

export function newSession(texts: Record<DataFile, string>): Session {
  return { original: texts, ws: openWorkspace(texts).ws, states: new Map(), active: 'header', error: null };
}
