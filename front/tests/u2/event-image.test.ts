import { afterEach, describe, expect, it, vi } from 'vitest';
import { resizeEventImage } from '../../src/event-image';
import { errors } from '../../src/reservation-api';

function setup(width: number, height: number) {
  const decode = vi.fn().mockResolvedValue(undefined);
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const toDataURL = vi.fn().mockReturnValue('data:image/webp;base64,UklGRg==');
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage, fillRect }), toDataURL };
  const createElement = vi.fn().mockReturnValue(canvas);
  const createObjectURL = vi.fn().mockReturnValue('blob:original');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('Image', class {
    naturalWidth = width;
    naturalHeight = height;
    decode = decode;
  });
  vi.stubGlobal('document', { createElement });
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  return { canvas, createElement, createObjectURL, decode, drawImage, fillRect, revokeObjectURL, toDataURL };
}

const file = new File(['image'], 'flyer.png', { type: 'image/png' });
afterEach(() => vi.unstubAllGlobals());

describe('resizing a performance image', () => {
  it.each([[2400, 1600, 1200, 800], [1600, 2400, 800, 1200], [300, 400, 300, 400]])(
    'fits a %d × %d image to %d × %d without upscaling', async (width, height, expectedWidth, expectedHeight) => {
      const { canvas, drawImage, revokeObjectURL, toDataURL } = setup(width, height);
      await expect(resizeEventImage(file)).resolves.toEqual({
        contentType: 'image/webp', data: 'UklGRg==', previewUrl: 'data:image/webp;base64,UklGRg==',
      });
      expect(canvas).toMatchObject({ width: expectedWidth, height: expectedHeight });
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, expectedWidth, expectedHeight);
      expect(toDataURL).toHaveBeenCalledWith('image/webp', 0.82);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:original');
    },
  );

  it('uses JPEG with a white background when WebP encoding is unavailable', async () => {
    const { fillRect, toDataURL } = setup(300, 400);
    toDataURL.mockReturnValueOnce('data:image/png;base64,AAAA').mockReturnValueOnce('data:image/jpeg;base64,/9j/');
    await expect(resizeEventImage(file)).resolves.toEqual({
      contentType: 'image/jpeg', data: '/9j/', previewUrl: 'data:image/jpeg;base64,/9j/',
    });
    expect(fillRect).toHaveBeenCalledWith(0, 0, 300, 400);
    expect(toDataURL).toHaveBeenLastCalledWith('image/jpeg', 0.82);
  });

  it('rejects empty files and unsupported types without trying to decode them', async () => {
    const { createObjectURL } = setup(300, 400);
    await expect(resizeEventImage(new File([], 'empty.png', { type: 'image/png' }))).rejects.toThrow(errors.INVALID_IMAGE);
    await expect(resizeEventImage(new File(['image'], 'flyer.svg', { type: 'image/svg+xml' }))).rejects.toThrow(errors.INVALID_IMAGE);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('reports corrupt images and releases the temporary URL', async () => {
    const { createElement, decode, revokeObjectURL } = setup(300, 400);
    decode.mockRejectedValueOnce(new Error('Corrupt file'));
    await expect(resizeEventImage(file)).rejects.toThrow(errors.INVALID_IMAGE);
    expect(createElement).not.toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:original');
  });

  it('rejects encodings over the API size limit', async () => {
    const { toDataURL } = setup(1200, 1200);
    toDataURL.mockReturnValue('data:image/webp;base64,' + 'A'.repeat(4 * (Math.ceil(2 * 1024 * 1024 / 3) + 1)));
    await expect(resizeEventImage(file)).rejects.toThrow(errors.INVALID_IMAGE);
  });
});
