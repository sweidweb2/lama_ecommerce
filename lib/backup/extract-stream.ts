import type {
  ExtractCompleteEvent,
  ExtractProgressEvent,
} from "@/lib/validators/backup/extract";

/**
 * Reads the backup extract NDJSON stream and assembles the file.
 *
 * No DOM or React dependencies, so the same code runs in the extract Web
 * Worker (the normal path, keeping parsing and file assembly off the main
 * thread) and on the page as a fallback where workers are unavailable.
 */

export interface ExtractStreamHandlers {
  onProgress: (event: ExtractProgressEvent) => void;
}

export interface ExtractedFile {
  blob: Blob;
  filename: string;
  mimeType: string;
}

/** Thrown for an `error` event sent by the server mid-stream. */
export class ExtractServerError extends Error {
  readonly fromServer = true;
}

/** Fetches the extract endpoint and returns the finished file. */
export async function fetchExtractFile(
  url: string,
  handlers: ExtractStreamHandlers,
): Promise<ExtractedFile> {
  const response = await fetch(url, { credentials: "same-origin" });

  if (!response.ok) {
    let message = "Failed to extract database";
    try {
      const error = (await response.json()) as { error?: string };
      message = error.error || message;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error("No response stream from extract API");
  }

  return readExtractStream(response.body, handlers);
}

/** Parses NDJSON events from the stream; resolves on the `complete` event. */
export async function readExtractStream(
  body: ReadableStream<Uint8Array>,
  handlers: ExtractStreamHandlers,
): Promise<ExtractedFile> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parts: string[] = [];
  let complete: ExtractCompleteEvent | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const event = JSON.parse(trimmed) as
      | ExtractProgressEvent
      | ExtractCompleteEvent
      | { type: "chunk"; data: string }
      | { type: "error"; error: string };

    switch (event.type) {
      case "chunk":
        parts.push(event.data);
        return;
      case "progress":
        handlers.onProgress(event);
        return;
      case "error":
        throw new ExtractServerError(event.error);
      case "complete":
        complete = event;
        return;
    }
  };

  while (!complete) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer) handleLine(buffer);
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    // Scan for newlines from where the last full line ended (no re-split of
    // the whole buffer on every read).
    let newline = buffer.indexOf("\n");
    let start = 0;
    while (newline !== -1) {
      handleLine(buffer.slice(start, newline));
      if (complete) break;
      start = newline + 1;
      newline = buffer.indexOf("\n", start);
    }
    buffer = buffer.slice(start);
  }

  if (!complete) {
    throw new Error("Extract finished without a downloadable file");
  }

  const { filename, mimeType, content } = complete as ExtractCompleteEvent;
  await reader.cancel().catch(() => {});
  return {
    blob: new Blob(content !== undefined ? [content] : parts, { type: mimeType }),
    filename,
    mimeType,
  };
}
