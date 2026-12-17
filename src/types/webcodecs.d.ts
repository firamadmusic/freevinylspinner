// Minimal WebCodecs declarations. TypeScript's DOM library does not ship them
// yet, so the app declares the small surface it uses.

interface VideoEncoderConfig {
  codec: string;
  width: number;
  height: number;
  bitrate?: number;
  framerate?: number;
  latencyMode?: 'quality' | 'realtime';
  hardwareAcceleration?: 'no-preference' | 'prefer-hardware' | 'prefer-software';
}

interface EncodedVideoChunkMetadata {
  decoderConfig?: {
    codec: string;
    description?: ArrayBufferView;
    codedWidth?: number;
    codedHeight?: number;
  };
}

declare class EncodedVideoChunk {
  readonly type: 'key' | 'delta';
  readonly timestamp: number;
  readonly duration: number | null;
  readonly byteLength: number;
  copyTo(destination: ArrayBufferView): void;
}

interface VideoEncoderSupport {
  supported?: boolean;
  config?: VideoEncoderConfig;
}

interface VideoEncoderInit {
  output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
  error: (error: Error) => void;
}

declare class VideoEncoder {
  constructor(init: VideoEncoderInit);
  static isConfigSupported(config: VideoEncoderConfig): Promise<VideoEncoderSupport>;
  readonly state: 'unconfigured' | 'configured' | 'closed';
  readonly encodeQueueSize: number;
  configure(config: VideoEncoderConfig): void;
  encode(frame: VideoFrame, options?: { keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
}

declare class VideoFrame {
  constructor(
    source: CanvasImageSource,
    init?: { timestamp?: number; duration?: number },
  );
  readonly timestamp: number;
  close(): void;
}

interface AudioEncoderConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate?: number;
}

interface EncodedAudioChunkMetadata {
  decoderConfig?: {
    codec: string;
    description?: ArrayBufferView;
    sampleRate?: number;
    numberOfChannels?: number;
  };
}

declare class EncodedAudioChunk {
  readonly type: 'key' | 'delta';
  readonly timestamp: number;
  readonly duration: number | null;
  readonly byteLength: number;
  copyTo(destination: ArrayBufferView): void;
}

interface AudioEncoderSupport {
  supported?: boolean;
  config?: AudioEncoderConfig;
}

interface AudioEncoderInit {
  output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
  error: (error: Error) => void;
}

declare class AudioEncoder {
  constructor(init: AudioEncoderInit);
  static isConfigSupported(config: AudioEncoderConfig): Promise<AudioEncoderSupport>;
  readonly state: 'unconfigured' | 'configured' | 'closed';
  readonly encodeQueueSize: number;
  configure(config: AudioEncoderConfig): void;
  encode(data: AudioData): void;
  flush(): Promise<void>;
  close(): void;
}

interface AudioDataInit {
  format: 'f32-planar' | 'f32' | 's16' | 's16-planar' | 's32' | 's32-planar' | 'u8' | 'u8-planar';
  sampleRate: number;
  numberOfFrames: number;
  numberOfChannels: number;
  timestamp: number;
  data: BufferSource;
}

declare class AudioData {
  constructor(init: AudioDataInit);
  readonly duration: number;
  readonly format: string;
  readonly numberOfChannels: number;
  readonly numberOfFrames: number;
  readonly sampleRate: number;
  readonly timestamp: number;
  allocationSize(options: { planeIndex: number }): number;
  copyTo(destination: BufferSource, options?: { planeIndex: number }): void;
  clone(): AudioData;
  close(): void;
}
