export const TAU = Math.PI * 2;

/** Diameter of the disc, as a fraction of the square canvas. */
export const DISC_FILL = 0.94;

/** Everything that changes how the disc looks. */
export type DiscLook = {
  /** null means no background, so the frame keeps its transparency. */
  background: string | null;
  /** 1 = the image just covers the disc, up to 3 = zoomed in. */
  zoom: number;
  /** Pan, as a fraction of the canvas size. */
  offsetX: number;
  offsetY: number;
  hole: boolean;
  /** Hole radius as a fraction of the disc radius. */
  holeSize: number;
  ring: boolean;
};

/** Shape of an exported frame. Vertical is 9:16 for Reels and TikTok. */
export type ExportFormat = 'square' | 'vertical';

/** Look plus the export settings. */
export type DiscSpec = DiscLook & {
  rpm: number;
  size: number;
  /** Export only. The preview always draws a square. */
  format?: ExportFormat;
};

/**
 * Pixel size of an exported frame. Vertical keeps the chosen width and adds
 * height to reach 9:16. The height is rounded to an even number, so video
 * encoders accept it.
 */
export function frameSize(
  size: number,
  format: ExportFormat = 'square',
): { width: number; height: number } {
  if (format === 'square') return { width: size, height: size };
  const height = Math.round((size * 16) / 9 / 2) * 2;
  return { width: size, height };
}

/** Seconds for one full rotation. */
export function rotationSeconds(rpm: number): number {
  return 60 / rpm;
}

/** Frame rate of the MP4 export. */
export const MP4_FPS = 30;

/** Frames in one rotation, rounded to a whole frame. */
export function rotationFrames(rpm: number): number {
  return Math.max(2, Math.round(rotationSeconds(rpm) * MP4_FPS));
}

/** Frames in an audio clip of a chosen length in seconds. */
export function clipFramesForSeconds(seconds: number): number {
  return Math.max(2, Math.round(seconds * MP4_FPS));
}

/** Angle in radians after a number of seconds at a speed. */
export function angleAt(seconds: number, rpm: number): number {
  return TAU * (rpm / 60) * seconds;
}

/**
 * Draw one frame. The preview and both exporters call this, so the exported
 * file always matches what the user sees.
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  spec: DiscSpec,
  image: HTMLImageElement,
  angle: number,
): void {
  const { size } = spec;
  const { width: frameWidth, height: frameHeight } = frameSize(
    size,
    spec.format,
  );
  // The disc sits in the middle of the frame, also in a vertical frame.
  const centerX = frameWidth / 2;
  const centerY = frameHeight / 2;
  const radius = (size * DISC_FILL) / 2;

  ctx.save();
  if (spec.background === null) {
    ctx.clearRect(0, 0, frameWidth, frameHeight);
  } else {
    ctx.fillStyle = spec.background;
    ctx.fillRect(0, 0, frameWidth, frameHeight);
  }

  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, TAU);
  ctx.clip();

  ctx.save();
  ctx.translate(
    centerX + spec.offsetX * size,
    centerY + spec.offsetY * size,
  );
  ctx.rotate(angle);

  // A full cover of the disc, so rotation never shows an empty corner.
  const cover = (radius * 2) / Math.min(image.width, image.height);
  const scale = cover * spec.zoom;
  const width = image.width * scale;
  const height = image.height * scale;
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
  ctx.restore();

  // With no background, the disc gets no outline either: it just floats.
  if (spec.ring && spec.background !== null) {
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius - 1, 0, TAU);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.stroke();
  }

  if (spec.hole) {
    const holeRadius = radius * spec.holeSize;
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, holeRadius, 0, TAU);
    if (spec.background === null) {
      // Cut the hole out of the pixels, so it stays transparent in a GIF.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill();
    } else {
      // The hole takes the color of the chosen background.
      ctx.fillStyle = spec.background;
      ctx.fill();
    }
    ctx.restore();

    // The outline option also outlines the center hole.
    if (spec.ring && spec.background !== null) {
      const lineWidth = Math.max(1, size * 0.004);
      ctx.beginPath();
      ctx.arc(centerX, centerY, holeRadius + lineWidth / 2, 0, TAU);
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.stroke();
    }
  }

  ctx.restore();
}

/** Hand control back to the browser so the page does not freeze. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Export time as _ddmmyyyy_hhmm, in local time. */
export function exportStamp(date = new Date()): string {
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  return `${day}${month}${date.getFullYear()}_${hour}${minute}`;
}

export function fileBaseName(
  rpm: number,
  size: number,
  background: string | null,
  format: ExportFormat = 'square',
): string {
  const speed = `${Math.round(rpm * 100) / 100}rmp`.replace('rmp', 'rpm');
  const shape = format === 'vertical' ? '-vertical' : '';
  const name = `FreeVinylSpinner-${speed.replace('.', '-')}-${size}px${shape}`;
  const base = background === null ? `${name}-transparent` : name;
  return `${base}_${exportStamp()}`;
}
