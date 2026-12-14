export type Cell = string | number | null;

export interface RawGrid {
  source: string; // file name
  kind: 'sheet' | 'csv' | 'pdf' | 'docx' | 'text' | 'json';
  label: string; // sheet name, "page 2", "table 1"
  rows: Cell[][];
  hiddenRows?: number;
  errorCells?: number;
  texts?: string[]; // free text lines outside tables (Word, PDF)
}

export type Level = 'error' | 'warn' | 'info';
export interface Warning { level: Level; msg: string }

