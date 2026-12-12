/** Trigger a browser download for a Blob. No server involved. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** File-safe name: letters, digits, spaces and . _ - only. */
export function safeName(s: string, fallback = 'Financial Model'): string {
  const t = s.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return t || fallback;
}
