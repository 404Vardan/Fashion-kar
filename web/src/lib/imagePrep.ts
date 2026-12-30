/**
 * Get a photo ready to upload: check it is an image we accept and shrink big phone photos, so
 * uploads are fast and never hit the storage limits (10 MB, JPG/PNG/WebP).
 */
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
export const MAX_FILES_PER_UPLOAD = 10;
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
const MAX_SIDE = 2048;
const KEEP_AS_IS_BYTES = 3 * 1024 * 1024;

export class UploadRejected extends Error {}

/** File-input accept list: HEIC is listed so iPhones offer their photos as they are. */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif";

function isHeic(file: File): boolean {
  const type = file.type.toLowerCase();
  return type === "image/heic" || type === "image/heif" || /\.(heic|heif)$/i.test(file.name);
}

const jpegName = (name: string) => name.replace(/\.[^.]+$/, "") + ".jpg";

/**
 * iPhone photos are HEIC. Safari can decode them itself; elsewhere a converter is loaded only
 * when one is needed, so it never weighs on normal page loads.
 */
async function heicToJpeg(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")?.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.92));
    if (blob) return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    // this browser can't decode HEIC natively; fall through to the converter
  }
  try {
    const { default: heic2any } = await import("heic2any");
    const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
    const blob = Array.isArray(out) ? out[0] : out;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    throw new UploadRejected(
      `"${file.name}" couldn't be converted. On iPhone, set Camera › Formats to Most Compatible, or share it as JPG.`
    );
  }
}

export async function prepareUpload(file: File): Promise<File> {
  const type = file.type.toLowerCase();
  if (isHeic(file)) {
    if (file.size > MAX_INPUT_BYTES) {
      throw new UploadRejected(`"${file.name}" is over 30 MB. Please choose a smaller photo.`);
    }
    file = await heicToJpeg(file);
  } else if (!ACCEPTED.includes(type)) {
    throw new UploadRejected(`"${file.name}" isn't a JPG, PNG, WebP or HEIC image.`);
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new UploadRejected(`"${file.name}" is over 30 MB. Please choose a smaller photo.`);
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UploadRejected(`"${file.name}" couldn't be opened. It may be damaged.`);
  }
  const { width, height } = bitmap;
  if (Math.max(width, height) <= MAX_SIDE && file.size <= KEEP_AS_IS_BYTES) {
    bitmap.close();
    return file;
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) return file;
  return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
}

export async function prepareUploads(files: File[]): Promise<File[]> {
  if (files.length > MAX_FILES_PER_UPLOAD) {
    throw new UploadRejected(`Add up to ${MAX_FILES_PER_UPLOAD} photos at a time.`);
  }
  return Promise.all(files.map(prepareUpload));
}
