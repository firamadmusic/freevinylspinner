import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  MP4_FPS as FPS,
  TAU,
  clipFramesForSeconds,
  drawFrame,
  fileBaseName,
  frameSize,
  nextTask,
  rotationFrames,
  rotationSeconds,
  type DiscSpec,
} from './render';
import { buildSegment, type AudioClip } from './audio';
import type { ExportResult, Progress } from './exportGif';

const CODECS = ['avc1.420033', 'avc1.640033', 'avc1.42001f'];
const AAC_CODEC = 'mp4a.40.2';
const AAC_BITRATE = 256_000;
const AUDIO_CHUNK = 1024;
const BLACK = '#000000';

export function hasWebCodecs(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
  );
}

export function mp4FrameCount(rpm: number): number {
  return rotationFrames(rpm);
}

async function pickCodec(
  width: number,
  height: number,
): Promise<{ codec: string; bitrate: number } | null> {
  const bitrate = Math.round(width * height * 4);
  for (const codec of CODECS) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: FPS,
      });
      if (support.supported) return { codec, bitrate };
    } catch {
      // Try the next codec string.
    }
  }
  return null;
}

async function pickAudioConfig(
  sampleRate: number,
  numberOfChannels: number,
): Promise<AudioEncoderConfig | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  const config: AudioEncoderConfig = {
    codec: AAC_CODEC,
    sampleRate,
    numberOfChannels,
    bitrate: AAC_BITRATE,
  };
  try {
    const support = await AudioEncoder.isConfigSupported(config);
    return support.supported ? config : null;
  } catch {
    return null;
  }
}

async function encodeAudio(
  muxer: Muxer<ArrayBufferTarget>,
  segment: AudioBuffer,
  config: AudioEncoderConfig,
): Promise<void> {
  const state: { error: Error | null } = { error: null };
  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (error) => {
      state.error = error;
    },
  });
  encoder.configure(config);

  const { sampleRate, numberOfChannels, length } = segment;
  const channels = Array.from({ length: numberOfChannels }, (_, index) =>
    segment.getChannelData(index),
  );

  try {
    for (let offset = 0; offset < length; offset += AUDIO_CHUNK) {
      if (state.error) throw state.error;
      const frames = Math.min(AUDIO_CHUNK, length - offset);
      // Planar layout: all samples of channel 0, then channel 1, and so on.
      const data = new Float32Array(frames * numberOfChannels);
      for (let channel = 0; channel < numberOfChannels; channel += 1) {
        data.set(
          channels[channel].subarray(offset, offset + frames),
          channel * frames,
        );
      }
      const chunk = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data,
      });
      encoder.encode(chunk);
      chunk.close();
      while (encoder.encodeQueueSize > 32) await nextTask();
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  if (state.error) throw state.error;
}

/** Video has no alpha channel here, so a missing background becomes black. */
function videoSpec(spec: DiscSpec): DiscSpec {
  return spec.background === null ? { ...spec, background: BLACK } : spec;
}

export async function exportMp4(
  spec: DiscSpec,
  image: HTMLImageElement,
  onProgress: Progress,
  audio?: AudioClip,
): Promise<ExportResult> {
  const flat = videoSpec(spec);
  const transparentNote =
    spec.background === null
      ? ' MP4 has no transparency, so the background is black.'
      : '';

  if (!hasWebCodecs()) return exportRecording(flat, image, onProgress, audio);

  const { size } = flat;
  const { width, height } = frameSize(size, flat.format);
  const target = new ArrayBufferTarget();
  const picked = await pickCodec(width, height);
  if (!picked) return exportRecording(flat, image, onProgress, audio);

  const total = audio
    ? clipFramesForSeconds(audio.length)
    : mp4FrameCount(flat.rpm);
  const frameDuration = 1_000_000 / FPS;

  // Build the audio part now, so a browser without AAC can fall back early.
  const segment = audio
    ? buildSegment(audio.buffer, audio.start, total / FPS, audio)
    : null;
  const audioConfig = segment
    ? await pickAudioConfig(segment.sampleRate, segment.numberOfChannels)
    : null;
  if (audio && !audioConfig) {
    return exportRecording(flat, image, onProgress, audio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: FPS },
    audio:
      segment && audioConfig
        ? {
            codec: 'aac',
            numberOfChannels: segment.numberOfChannels,
            sampleRate: segment.sampleRate,
          }
        : undefined,
    fastStart: 'in-memory',
  });

  if (segment && audioConfig) {
    await encodeAudio(muxer, segment, audioConfig);
  }

  const state: { error: Error | null } = { error: null };
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      state.error = error;
    },
  });

  encoder.configure({
    codec: picked.codec,
    width,
    height,
    bitrate: picked.bitrate,
    framerate: FPS,
    latencyMode: 'quality',
  });

  try {
    for (let i = 0; i < total; i += 1) {
      if (state.error) throw state.error;
      const angle = audio
        ? TAU * (flat.rpm / 60) * (i / FPS)
        : (i / total) * TAU;
      drawFrame(ctx, flat, image, angle);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(i * frameDuration),
        duration: Math.round(frameDuration),
      });
      encoder.encode(frame, { keyFrame: i === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) await nextTask();
      onProgress((i + 1) / total);
      if (i % 5 === 0) await nextTask();
    }
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  if (state.error) throw state.error;
  muxer.finalize();

  const lengthNote = audio
    ? `${(total / FPS).toFixed(2)} s, with audio`
    : 'one full rotation';

  return {
    blob: new Blob([target.buffer], { type: 'video/mp4' }),
    filename: `${fileBaseName(flat.rpm, size, spec.background, flat.format)}.mp4`,
    note: `MP4: ${width} × ${height} px, ${total} frames at ${FPS} fps, ${lengthNote}.${transparentNote}`,
  };
}

/**
 * Real-time fallback for browsers without WebCodecs. It records the canvas,
 * so the clip length is one rotation (or the audio clip) plus the time the
 * recorder needs to flush. The audio part plays through the recorder.
 */
async function exportRecording(
  spec: DiscSpec,
  image: HTMLImageElement,
  onProgress: Progress,
  audio?: AudioClip,
): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'This browser cannot record video. Try the latest Chrome, Edge or Safari.',
    );
  }

  const mimeType = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ].find((type) => MediaRecorder.isTypeSupported(type));

  if (!mimeType) {
    throw new Error(
      'This browser cannot record video. Try the latest Chrome, Edge or Safari.',
    );
  }

  const { size } = spec;
  const { width, height } = frameSize(size, spec.format);
  const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  const duration = audio
    ? clipFramesForSeconds(audio.length) / FPS
    : rotationSeconds(spec.rpm);

  const stream = canvas.captureStream(FPS);

  let audioCtx: AudioContext | null = null;
  let source: AudioBufferSourceNode | null = null;
  if (audio) {
    const segment = buildSegment(audio.buffer, audio.start, duration, audio);
    audioCtx = new AudioContext();
    const destination = audioCtx.createMediaStreamDestination();
    source = audioCtx.createBufferSource();
    source.buffer = segment;
    source.loop = true;
    source.connect(destination);
    stream.addTrack(destination.stream.getAudioTracks()[0]);
  }

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.round(width * height * 4),
    ...(audio ? { audioBitsPerSecond: AAC_BITRATE } : {}),
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () =>
      resolve(new Blob(chunks, { type: mimeType.split(';')[0] }));
  });

  recorder.start();
  if (audioCtx && source) {
    await audioCtx.resume().catch(() => undefined);
    source.start();
  }
  const start = performance.now();

  await new Promise<void>((resolve) => {
    const tick = () => {
      const seconds = (performance.now() - start) / 1000;
      const angle = TAU * (spec.rpm / 60) * seconds;
      drawFrame(ctx, spec, image, angle);
      onProgress(Math.min(1, seconds / duration));
      if (seconds >= duration) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });

  recorder.stop();
  const blob = await stopped;
  stream.getTracks().forEach((track) => track.stop());
  if (source) source.stop();
  if (audioCtx) void audioCtx.close();

  const withAudio = audio ? ' with audio' : '';

  return {
    blob,
    filename: `${fileBaseName(spec.rpm, size, spec.background, spec.format)}.${extension}`,
    note:
      extension === 'webm'
        ? `This browser cannot write MP4, so the file is WebM${withAudio}. It plays in most players and browsers.`
        : `Recorded MP4${withAudio}: this browser has no MP4 encoder, so the file is captured in real time.`,
  };
}
