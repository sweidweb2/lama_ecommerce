/** Split a string into consecutive slices of at most `size` characters. */
export function* chunkString(text: string, size: number): Generator<string> {
  if (size <= 0) throw new Error("chunk size must be positive");
  for (let i = 0; i < text.length; i += size) {
    yield text.slice(i, i + size);
  }
}
