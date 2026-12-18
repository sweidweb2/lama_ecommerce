/// <reference lib="webworker" />
import {
  ExtractServerError,
  fetchExtractFile,
} from "@/lib/backup/extract-stream";
import type { ExtractProgressEvent } from "@/lib/validators/backup/extract";

/**
 * Backup extract worker: downloads the NDJSON stream, parses it and builds
 * the file Blob here, so a large export never blocks the page (progress
 * dialog animations, clicks). The page only receives progress events and
 * the finished Blob (passed by reference, not copied).
 */

export type ExtractWorkerRequest = { url: string };

export type ExtractWorkerMessage =
  | { type: "progress"; event: ExtractProgressEvent }
  | { type: "complete"; blob: Blob; filename: string }
  | { type: "error"; error: string; fromServer: boolean };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (message: MessageEvent<ExtractWorkerRequest>) => {
  const post = (data: ExtractWorkerMessage) => scope.postMessage(data);

  try {
    const file = await fetchExtractFile(message.data.url, {
      onProgress: (event) => post({ type: "progress", event }),
    });
    post({ type: "complete", blob: file.blob, filename: file.filename });
  } catch (error) {
    post({
      type: "error",
      error: error instanceof Error ? error.message : "An unexpected error occurred",
      fromServer: error instanceof ExtractServerError,
    });
  }
};
