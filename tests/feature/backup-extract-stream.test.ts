import { describe, expect, it, vi } from "vitest";
import {
  ExtractServerError,
  readExtractStream,
} from "@/lib/backup/extract-stream";

/** Stream that delivers the given text in arbitrary byte slices. */
function streamOf(pieces: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
}

const line = (event: unknown) => `${JSON.stringify(event)}\n`;

describe("backup extract stream parser", () => {
  it("joins chunks split across reads and reports progress", async () => {
    const text =
      line({ type: "progress", step: "connect", status: "active", message: "Connecting" }) +
      line({ type: "chunk", data: "INSERT 1;\n" }) +
      line({ type: "chunk", data: "INSERT 2;\n" }) +
      line({ type: "complete", filename: "backup.sql", mimeType: "application/sql" });
    // Split at awkward places, including inside JSON and multi-byte-safe ASCII.
    const pieces = [text.slice(0, 7), text.slice(7, 60), text.slice(60, 61), text.slice(61)];
    const onProgress = vi.fn();

    const file = await readExtractStream(streamOf(pieces), { onProgress });

    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({ step: "connect", status: "active" }),
    );
    expect(file.filename).toBe("backup.sql");
    expect(file.blob.type).toBe("application/sql");
    await expect(file.blob.text()).resolves.toBe("INSERT 1;\nINSERT 2;\n");
  });

  it("uses inline content from older servers", async () => {
    const file = await readExtractStream(
      streamOf([line({ type: "complete", filename: "b.json", mimeType: "application/json", content: "{}" })]),
      { onProgress: vi.fn() },
    );
    await expect(file.blob.text()).resolves.toBe("{}");
  });

  it("raises server error events as ExtractServerError", async () => {
    await expect(
      readExtractStream(streamOf([line({ type: "error", error: "Table locked" })]), {
        onProgress: vi.fn(),
      }),
    ).rejects.toBeInstanceOf(ExtractServerError);
  });

  it("fails when the stream ends without a complete event", async () => {
    await expect(
      readExtractStream(streamOf([line({ type: "chunk", data: "x" })]), { onProgress: vi.fn() }),
    ).rejects.toThrow("Extract finished without a downloadable file");
  });
});
