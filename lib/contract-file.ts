export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// Shown by the tool next to its file input: format, size and the fallback.
export const ACCEPTED_FILE_FORMATS = "PDF, DOCX, TXT or MD";
export const MAX_FILE_SIZE_MB = Math.round(MAX_FILE_BYTES / (1024 * 1024));

function readerUnavailable(format: "PDF" | "DOCX"): never {
  throw new Error(`The ${format} reader couldn’t load. Your file is still selected. Once you’re back online, click Review contract again.`);
}

async function readPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist").catch(() => readerUnavailable("PDF"));
  const data = new Uint8Array(await file.arrayBuffer());

  // Own a fresh port per attempt: PDF.js's automatic fallback can cache a failed import.
  let port: Worker;
  try {
    port = new Worker("/pdfjs/pdf.worker.min.mjs", { type: "module" });
  } catch {
    return readerUnavailable("PDF");
  }

  let fail!: () => void;
  const failure = new Promise<never>((_, reject) => {
    fail = () => reject(new Error("Worker unavailable"));
  }).catch(() => readerUnavailable("PDF"));
  const timeout = setTimeout(fail, 15000);
  const started = () => clearTimeout(timeout);
  port.addEventListener("message", started, { once: true });
  port.addEventListener("error", fail);
  port.addEventListener("messageerror", fail);

  let worker: InstanceType<typeof pdfjs.PDFWorker> | undefined;
  let loadingTask: ReturnType<typeof pdfjs.getDocument> | undefined;
  try {
    worker = pdfjs.PDFWorker.create({ port });
    loadingTask = pdfjs.getDocument({
      worker,
      data,
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    const document = await Promise.race([loadingTask.promise, failure]);
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await Promise.race([document.getPage(pageNumber), failure]);
      const content = await Promise.race([page.getTextContent(), failure]);
      const pageText = content.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim();
      if (pageText) pages.push(pageText);
    }
    if (!pages.length) throw new Error("Scanned PDF not supported. Paste readable text or use a text-based PDF.");
    return pages.join("\n\n");
  } finally {
    // destroy() waits for setup, which a failed worker can never acknowledge.
    if (loadingTask) await Promise.race([loadingTask.destroy(), failure]).catch(() => {});
    clearTimeout(timeout);
    port.removeEventListener("message", started);
    port.removeEventListener("error", fail);
    port.removeEventListener("messageerror", fail);
    worker?.destroy();
    port.terminate();
  }
}

export async function extractContractFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is over 20 MB. Choose a smaller file or paste the text.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "txt" || extension === "md") return file.text();
  if (extension === "docx") {
    const mammoth = (await import("mammoth/mammoth.browser").catch(() => readerUnavailable("DOCX"))) as unknown as {
      extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
    };
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (extension === "pdf") return readPdf(file);
  throw new Error("Choose a PDF, DOCX, TXT or MD file. A scanned PDF needs its text pasted instead.");
}
