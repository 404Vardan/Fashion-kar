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

export async function prepareUpload(file: File): Promise<File> {
  const type = file.type.toLowerCase();
  if (type === "image/heic" || type === "image/heif" || /\.(heic|heif)$/i.test(file.name)) {
    throw new UploadRejected(
      `"${file.name}" is a HEIC photo. On iPhone, set Camera › Formats to Most Compatible, or share it as JPG.`
    );
  }
  if (!ACCEPTED.includes(type)) {
    throw new UploadRejected(`"${file.name}" isn't a JPG, PNG or WebP image.`);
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
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
}

export async function prepareUploads(files: File[]): Promise<File[]> {
  if (files.length > MAX_FILES_PER_UPLOAD) {
    throw new UploadRejected(`Add up to ${MAX_FILES_PER_UPLOAD} photos at a time.`);
  }
  return Promise.all(files.map(prepareUpload));
}
