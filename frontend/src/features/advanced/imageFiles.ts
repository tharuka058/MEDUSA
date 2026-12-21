import { validateBytes } from "../vault/files";

export async function validatedPicture(blob: Blob) {
  if (!blob.size || blob.size > 5 * 1024 * 1024) throw new Error("Choose a PNG or JPEG of 5 MiB or smaller.");
  const bytes = await blob.arrayBuffer();
  const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const mime = prefix[0] === 137 && prefix[1] === 80 ? "image/png" :
    prefix[0] === 255 && prefix[1] === 216 ? "image/jpeg" : null;
  if (!mime) throw new Error("Choose a PNG or JPEG.");
  validateBytes(bytes, mime);
  return new Blob([bytes], { type: mime });
}
async function differenceHash(blob: Blob) {
  const image = await createImageBitmap(blob);
  try {
    if (image.width * image.height > 12_000_000) throw new Error("Choose an image of 12 megapixels or less.");
    const canvas = document.createElement("canvas");
    canvas.width = 9; canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image comparison is unavailable in this browser.");
    context.drawImage(image, 0, 0, 9, 8);
    const data = context.getImageData(0, 0, 9, 8).data;
    const luminance = (index: number) => data[index] * 299 + data[index + 1] * 587 + data[index + 2] * 114;
    const bits = Array.from({ length: 64 }, (_, bit) => {
      const index = (Math.floor(bit / 8) * 9 + bit % 8) * 4;
      return luminance(index) > luminance(index + 4);
    });
    return { bits, width: image.width, height: image.height };
  } finally { image.close(); }
}

export async function similarPictures(first: File, second: File) {
  const [a, b] = await Promise.all([validatedPicture(first), validatedPicture(second)]);
  const [left, right] = await Promise.all([differenceHash(a), differenceHash(b)]);
  const [aDigest, bDigest] = await Promise.all([a.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256", bytes)),
    b.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256", bytes))]);
  const referenceDigest = new Uint8Array(bDigest);
  if (new Uint8Array(aDigest).every((byte, index) => byte === referenceDigest[index])) return true;
  const informative = (bits: boolean[]) => bits.filter(Boolean).length > 5 && bits.filter((bit) => !bit).length > 5;
  return informative(left.bits) && informative(right.bits) &&
    Math.abs(left.width / left.height - right.width / right.height) < .15 &&
    left.bits.filter((bit, index) => bit !== right.bits[index]).length <= 4;
}
