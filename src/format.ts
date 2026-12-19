/* =============================================================================
   SIZES AND TIMESTAMPS, AS A PERSON READS THEM
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife in RBLibrary 0.13.0 with the data screens that use
   them. Imports nothing, so anything can use it.
============================================================================= */

/** A file's size: `512 B`, `3.4 KB`, `1.25 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** A whole folder's size: `0 B`, `1.50 KB`, `847.25 GB`. Scales the whole way
 *  up, two decimal places at every step, so a column of these lines up. */
export function formatDataSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit++;
  }
  return `${size.toFixed(2)} ${units[unit]}`;
}

/** A name in the house format (`YYYY-MM-DD_HH-MM-SS`, local time), such as a
 *  snapshot folder, as a readable date and time. Anything else comes back
 *  unchanged. Read as LOCAL, because that's the clock that wrote it. */
export function formatFileTimestamp(name: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/.exec(name);
  if (!m) return name;
  const when = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(when.getTime()) ? name : when.toLocaleString();
}
