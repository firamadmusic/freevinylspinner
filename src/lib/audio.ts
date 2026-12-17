/** A decoded local audio file. It stays in memory only. */
export type LoadedAudio = {
  name: string;
  buffer: AudioBuffer;
};

/** The part of the audio used by a clip. */
export type AudioClip = {
  buffer: AudioBuffer;
  /** Start point in the file, in seconds. */
  start: number;
  /** Clip length in seconds. */
  length: number;
  /** Volume 0..1. */
  volume: number;
  /** Fade the start of the clip in. */
  fadeIn: boolean;
  /** Fade the end of the clip out. */
  fadeOut: boolean;
};

export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

/** All audio is decoded at this rate, so the export needs no resampling. */
const DECODE_RATE = 48000;

/** Read and decode a local audio file. The file never leaves the browser. */
export async function loadAudioFile(file: File): Promise<LoadedAudio> {
  const bytes = await file.arrayBuffer();
  const context = new OfflineAudioContext(2, 1, DECODE_RATE);
  const buffer = await context.decodeAudioData(bytes);
  return { name: file.name, buffer };
}

/**
 * Copy `duration` seconds of audio, starting at `start`, into a new buffer.
 * Volume and the fade in / fade out toggles are applied here, so the preview
 * and the export sound the same. A 10 ms fade at both ends avoids clicks.
 */
export function buildSegment(
  buffer: AudioBuffer,
  start: number,
  duration: number,
  options: { volume?: number; fadeIn?: boolean; fadeOut?: boolean } = {},
): AudioBuffer {
  const volume = Math.min(1, Math.max(0, options.volume ?? 1));
  const rate = buffer.sampleRate;
  const length = Math.max(1, Math.round(duration * rate));
  const channelCount = Math.min(2, buffer.numberOfChannels);
  const out = new AudioBuffer({
    length,
    sampleRate: rate,
    numberOfChannels: channelCount,
  });
  const sourceLength = buffer.length;
  const maxStart = Math.max(0, buffer.duration - 1 / rate);
  const startFrame = Math.floor(Math.min(Math.max(start, 0), maxStart) * rate);
  const clickFade = Math.min(Math.floor(rate * 0.01), Math.floor(length / 2));
  const longFade = Math.min(rate, Math.floor(length / 2));
  const fadeInFrames = options.fadeIn
    ? Math.max(clickFade, longFade)
    : clickFade;
  const fadeOutFrames = options.fadeOut
    ? Math.max(clickFade, longFade)
    : clickFade;

  for (let channel = 0; channel < channelCount; channel += 1) {
    const source = buffer.getChannelData(
      Math.min(channel, buffer.numberOfChannels - 1),
    );
    const target = out.getChannelData(channel);
    let position = startFrame;
    for (let i = 0; i < length; i += 1) {
      if (position >= sourceLength) position = startFrame;
      let gain = volume;
      if (fadeInFrames > 0 && i < fadeInFrames) gain *= i / fadeInFrames;
      if (fadeOutFrames > 0 && i >= length - fadeOutFrames) {
        gain *= (length - 1 - i) / fadeOutFrames;
      }
      target[i] = source[position] * gain;
      position += 1;
    }
  }

  return out;
}
