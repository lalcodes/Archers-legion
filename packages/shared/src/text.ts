export function toSentenceCase(value: string): string {
  const lower = value.trim().toLocaleLowerCase();
  return lower.replace(/(^|[.!?]\s+)(\p{L})/gu, (_match, prefix: string, letter: string) =>
    `${prefix}${letter.toLocaleUpperCase()}`
  );
}
