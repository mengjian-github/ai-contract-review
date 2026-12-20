const MAX_FILE_BYTES = 20 * 1024 * 1024;

export async function extractContractFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is over 20 MB. Choose a smaller file or paste the text.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "txt" || extension === "md") return file.text();
  if (extension === "docx") {
    const mammoth = (await import("mammoth/mammoth.browser")) as unknown as {
      extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
    };
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value;
  }
  if (extension === "pdf") {
    const pdfjs = await import("pdfjs-dist").catch(() => {
      throw new Error("The PDF reader couldn’t load. Your file is still selected. Once you’re back online, click Review contract again.");
    });
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    const document = await loadingTask.promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => ("str" in item ? item.str : "")).join(" ").trim();
      if (pageText) pages.push(pageText);
    }
    await loadingTask.destroy();
    if (!pages.join("").trim()) throw new Error("Scanned PDF not supported. Paste readable text or use a text-based PDF.");
    return pages.join("\n\n");
  }
  throw new Error("Choose a PDF, DOCX, TXT or MD file. A scanned PDF needs its text pasted instead.");
}
