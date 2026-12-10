export function toTitleCase(value: string): string {
  return value.trim().toLowerCase().replace(
    /(\p{L})[\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu,
    (word, first: string) => first.toUpperCase() + word.slice(first.length)
  );
}

export function toSentenceCase(value: string): string {
  const lower = value.trim().toLocaleLowerCase();
  return lower.replace(/(^|[.!?]\s+)(\p{L})/gu, (_match, prefix: string, letter: string) =>
    `${prefix}${letter.toLocaleUpperCase()}`
  );
}
