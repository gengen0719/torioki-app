import { errors } from './reservation-api';

export const eventImageTypes = 'image/jpeg,image/png,image/webp';
const maxDimension = 1200;
const maxBytes = 2 * 1024 * 1024;

export async function resizeEventImage(file: File) {
  if (!file.size || !eventImageTypes.split(',').includes(file.type)) throw new Error(errors.INVALID_IMAGE);

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error();
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let contentType = 'image/webp';
    let previewUrl = canvas.toDataURL(contentType, 0.82);
    if (!previewUrl.startsWith('data:image/webp;base64,')) {
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      contentType = 'image/jpeg';
      previewUrl = canvas.toDataURL(contentType, 0.82);
    }
    const header = 'data:' + contentType + ';base64,';
    const data = previewUrl.slice(header.length);
    const size = data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
    if (!previewUrl.startsWith(header) || !data || size > maxBytes) throw new Error();
    return { contentType, data, previewUrl };
  } catch {
    throw new Error(errors.INVALID_IMAGE);
  } finally {
    URL.revokeObjectURL(url);
  }
}
