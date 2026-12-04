export const MAX_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 20_000_000;
export const MAX_IMAGE_SIDE = 8192;
export type EvidenceMime = "image/png" | "image/jpeg" | "application/pdf" | "text/plain";

const formats = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  pdf: "application/pdf",
  txt: "text/plain",
} as const;

export function validateFile(file: File): EvidenceMime {
  if (!file.size || file.size > MAX_BYTES) throw new Error("Choose a non-empty file of at most 20 MB.");
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const expected = formats[extension as keyof typeof formats];
  if (!expected || (file.type && file.type !== expected && file.type !== "application/octet-stream")) {
    throw new Error("Supported files are PNG, JPEG, PDF and UTF-8 text.");
  }
  return expected;
}

export function checkDimensions(width: number, height: number) {
  if (!width || !height || width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
    throw new Error("The image exceeds the supported dimensions.");
  }
}

export function validateBytes(bytes: ArrayBuffer, mime: EvidenceMime) {
  if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) throw new Error("Evidence must be between 1 byte and 20 MB.");
  const data = new Uint8Array(bytes);
  const view = new DataView(bytes);
  if (mime === "image/png") {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (data.length < 33 || !signature.every((byte, i) => data[i] === byte) ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) {
      throw new Error("The file does not contain a supported PNG image.");
    }
    checkDimensions(view.getUint32(16), view.getUint32(20));
  } else if (mime === "image/jpeg") {
    if (data[0] === 255 && data[1] === 216) {
      let offset = 2;
      while (offset + 4 < data.length && data[offset++] === 255) {
        while (data[offset] === 255) offset++;
        const marker = data[offset++];
        if (marker === 218 || marker === 217 || offset + 2 > data.length) break;
        const length = view.getUint16(offset);
        if (length < 2 || offset + length > data.length) break;
        if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
          checkDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
          return;
        }
        offset += length;
      }
    }
    throw new Error("The file does not contain a supported JPEG image.");
  } else if (mime === "application/pdf") {
    if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") throw new Error("The file does not contain a PDF.");
  } else {
    try {
      if (data.includes(0)) throw new Error();
      new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      throw new Error("The text file must contain UTF-8 text.");
    }
  }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
