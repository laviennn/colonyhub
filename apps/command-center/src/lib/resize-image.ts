const MAX_SIDE = 2000;
const JPEG_QUALITY = 0.85;

export class UnreadableImageError extends Error {}

export function fitWithin(width: number, height: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function jpegName(name: string): string {
  return `${name.replace(/\.[^.]*$/, '')}.jpg`;
}

/**
 * Browser only. Draws the image again as a JPEG of at most 2,000 px. Small images are redrawn as well,
 * because that is what removes the location and other data a phone stores inside a photo.
 */
export async function resizeImage(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new UnreadableImageError();
    });
    const canvas = document.createElement('canvas');
    Object.assign(canvas, fitWithin(image.naturalWidth, image.naturalHeight, MAX_SIDE));
    const context = canvas.getContext('2d');
    if (!context) throw new UnreadableImageError();
    // JPEG has no transparency; without this it would turn black.
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new UnreadableImageError();
    return new File([blob], jpegName(file.name), { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
