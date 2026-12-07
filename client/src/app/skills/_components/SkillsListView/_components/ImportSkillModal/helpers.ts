import { SKILL_IMPORT_MAX_BYTES } from "@devdigest/shared/contracts/skills";

/** Accepted upload extensions (input `accept`). */
export const IMPORT_ACCEPT = ".md,.zip";

export type FileProblem = "tooLarge" | null;

/** Client-side guard before uploading; the server re-checks everything. */
export function checkImportFile(file: Pick<File, "size">): FileProblem {
  return file.size > SKILL_IMPORT_MAX_BYTES ? "tooLarge" : null;
}

/** Bytes → base64 without blowing the call stack on large files. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function fileToBase64(file: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await file.arrayBuffer()));
}
