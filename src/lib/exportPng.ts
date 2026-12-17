import { drawFrame, fileBaseName, type DiscSpec } from './render';
import type { ExportResult } from './exportGif';

/** Still image of the disc at rest (angle 0), always square. */
export async function exportPng(
  spec: DiscSpec,
  image: HTMLImageElement,
): Promise<ExportResult> {
  const size = spec.size;
  const stillSpec: DiscSpec = { ...spec, format: 'square' };
  const transparent = spec.background === null;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  drawFrame(ctx, stillSpec, image, 0);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  if (!blob) throw new Error('The browser could not make the PNG file.');

  return {
    blob,
    filename: `${fileBaseName(spec.rpm, size, spec.background, 'square')}.png`,
    note: `PNG: ${size} × ${size} px, one still frame${
      transparent ? ', transparent background' : ''
    }.`,
  };
}
