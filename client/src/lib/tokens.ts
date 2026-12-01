/** Rough token estimate used across the UI (≈ 4 characters per token).
    The server log uses the exact tokenizer; the UI badge stays an estimate. */
export function estimateTokens(text: string | null | undefined): number {
  return Math.ceil((text ?? "").length / 4);
}
