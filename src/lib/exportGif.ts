import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import {
  TAU,
  drawFrame,
  fileBaseName,
  frameSize,
  nextTask,
  rotationSeconds,
  type DiscSpec,
} from './render';

export type Progress = (fraction: number) => void;

export type ExportResult = {
  blob: Blob;
  filename: string;
  note?: string;
};

/** GIF stores delay in hundredths of a second, so keep it a multiple of 10 ms. */
const GIF_DELAY_MS = 70;

export function gifFrameCount(rpm: number): number {
  return Math.max(2, Math.round((rotationSeconds(rpm) * 1000) / GIF_DELAY_MS));
}

export async function exportGif(
  spec: DiscSpec,
  image: HTMLImageElement,
  onProgress: Progress,
): Promise<ExportResult> {
  const size = spec.size;
  const { width, height } = frameSize(size, spec.format);
  const transparent = spec.background === null;
  const total = gifFrameCount(spec.rpm);
  const delay = Math.round((rotationSeconds(spec.rpm) * 1000) / total);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  const gif = GIFEncoder();

  for (let i = 0; i < total; i += 1) {
    drawFrame(ctx, spec, image, (i / total) * TAU);
    const { data } = ctx.getImageData(0, 0, width, height);

    const palette = transparent
      ? quantize(data, 256, {
          format: 'rgba4444',
          oneBitAlpha: true,
          clearAlpha: true,
          clearAlphaColor: 0x00,
        })
      : quantize(data, 256);
    const index = applyPalette(
      data,
      palette,
      transparent ? 'rgba4444' : 'rgb565',
    );

    const transparentIndex = transparent
      ? palette.findIndex((color) => (color[3] ?? 255) === 0)
      : -1;

    gif.writeFrame(index, width, height, {
      palette,
      delay,
      transparent: transparent && transparentIndex >= 0,
      transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
    });

    onProgress((i + 1) / total);
    await nextTask();
  }

  gif.finish();
  const bytes = gif.bytes();
  const buffer = (bytes.buffer as ArrayBuffer).slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );

  return {
    blob: new Blob([buffer], { type: 'image/gif' }),
    filename: `${fileBaseName(spec.rpm, size, spec.background, spec.format)}.gif`,
    note: `GIF: ${width} × ${height} px, ${total} frames at ${delay} ms, one full rotation${
      transparent ? ', transparent background' : ''
    }.`,
  };
}
