import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { AudioWaveform } from './components/AudioWaveform';
import { DiscCanvas } from './components/DiscCanvas';
import {
  MAX_AUDIO_BYTES,
  buildSegment,
  loadAudioFile,
  type LoadedAudio,
} from './lib/audio';
import { exportGif } from './lib/exportGif';
import { exportMp4, hasWebCodecs } from './lib/exportMp4';
import { exportPng } from './lib/exportPng';
import {
  clipFramesForSeconds,
  downloadBlob,
  type DiscLook,
  type ExportFormat,
} from './lib/render';

const SPEEDS = [
  { label: '10', value: 10 },
  { label: '33⅓', value: 33.33 },
  { label: '45', value: 45 },
  { label: '78', value: 78 },
];

const SIZES = [480, 720, 1080];

const BACKGROUNDS = [
  { value: '#000000', label: 'Black' },
  { value: '#ffffff', label: 'White' },
  { value: '#efe7da', label: 'Cream' },
  { value: '#1f2a44', label: 'Navy' },
];

const DEFAULT_LOOK: DiscLook = {
  background: '#111318',
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  hole: true,
  holeSize: 0.06,
  ring: true,
};

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const DEFAULT_AUDIO_SECONDS = 7.2;
const AUDIO_EXTENSIONS = /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus|webm)$/i;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function Icon({ name }: { name: string }) {
  return (
    <span className="material-symbols-outlined" aria-hidden="true">
      {name}
    </span>
  );
}

export function App() {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [tab, setTab] = useState<'visual' | 'audio'>('visual');
  const [look, setLook] = useState<DiscLook>(DEFAULT_LOOK);
  const [rpm, setRpm] = useState(10);
  const [size, setSize] = useState(1080);
  const [format, setFormat] = useState<ExportFormat>('square');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [audio, setAudio] = useState<LoadedAudio | null>(null);
  const [audioStart, setAudioStart] = useState(0);
  const [audioLength, setAudioLength] = useState(DEFAULT_AUDIO_SECONDS);
  const [audioVolume, setAudioVolume] = useState(1);
  const [fadeIn, setFadeIn] = useState(false);
  const [fadeOut, setFadeOut] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [spinKey, setSpinKey] = useState(0);

  const fileInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const audioContext = useRef<AudioContext | null>(null);

  const loadAudio = useCallback(async (file: File) => {
    setAudioError(null);
    if (!file.type.startsWith('audio/') && !AUDIO_EXTENSIONS.test(file.name)) {
      setAudioError('That file is not audio. Use MP3, WAV, M4A, OGG or FLAC.');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setAudioError('That audio file is larger than 50 MB. Use a smaller file.');
      return;
    }
    setAudioLoading(true);
    setPlaying(false);
    try {
      const loaded = await loadAudioFile(file);
      setAudio(loaded);
      setAudioStart(0);
      setAudioLength(
        Math.max(0.1, Math.min(DEFAULT_AUDIO_SECONDS, loaded.buffer.duration)),
      );
    } catch {
      setAudioError(
        'The audio could not be read. Try another file, such as MP3 or WAV.',
      );
    } finally {
      setAudioLoading(false);
    }
  }, []);

  const togglePlay = () => {
    if (!playing) setSpinKey((current) => current + 1);
    setPlaying((current) => !current);
  };

  const removeAudio = () => {
    setPlaying(false);
    setAudio(null);
    setAudioStart(0);
    setAudioLength(DEFAULT_AUDIO_SECONDS);
    setAudioVolume(1);
    setFadeIn(false);
    setFadeOut(false);
    setAudioError(null);
  };

  // Play the chosen part of the audio while the preview spins. The same
  // segment builder feeds the export, so the preview matches the MP4.
  useEffect(() => {
    if (!playing || !audio) return;
    const ctx = audioContext.current ?? new AudioContext();
    audioContext.current = ctx;
    void ctx.resume();
    const segment = buildSegment(
      audio.buffer,
      audioStart,
      clipFramesForSeconds(audioLength) / 30,
      { volume: audioVolume, fadeIn, fadeOut },
    );
    const source = ctx.createBufferSource();
    source.buffer = segment;
    source.loop = true;
    source.connect(ctx.destination);
    source.start();
    return () => {
      try {
        source.stop();
      } catch {
        // The source already stopped.
      }
      source.disconnect();
    };
  }, [playing, audio, audioStart, audioLength, audioVolume, fadeIn, fadeOut, rpm]);

  useEffect(
    () => () => {
      void audioContext.current?.close();
    },
    [],
  );

  const loadFile = useCallback((file: File) => {
    setError(null);
    setNote(null);
    if (!file.type.startsWith('image/')) {
      setError('That file is not an image. Use JPG, PNG or WebP.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('That image is larger than 20 MB. Use a smaller file.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      setImage(img);
      setLook((current) => ({ ...current, zoom: 1, offsetX: 0, offsetY: 0 }));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('The image could not be read. Try another file.');
    };
    img.src = url;
  }, []);

  const onPan = useCallback((dx: number, dy: number) => {
    setLook((current) => ({
      ...current,
      offsetX: clamp(current.offsetX + dx, -0.3, 0.3),
      offsetY: clamp(current.offsetY + dy, -0.3, 0.3),
    }));
  }, []);

  const onZoom = useCallback((deltaY: number) => {
    setLook((current) => ({
      ...current,
      zoom: clamp(current.zoom - deltaY * 0.0015, 1, 3),
    }));
  }, []);

  const setBackground = (value: string | null) => {
    setLook((current) => ({ ...current, background: value }));
  };

  const runExport = async (kind: 'mp4' | 'gif' | 'png') => {
    if (!image || busy) return;
    setBusy(true);
    setProgress(0);
    setNote(null);
    setError(null);
    setPlaying(false);
    const spec = { ...look, rpm, size, format };
    const clip = audio
      ? {
          buffer: audio.buffer,
          start: audioStart,
          length: audioLength,
          volume: audioVolume,
          fadeIn,
          fadeOut,
        }
      : undefined;

    try {
      const result =
        kind === 'png'
          ? await exportPng(spec, image)
          : kind === 'gif'
            ? await exportGif(spec, image, setProgress)
            : await exportMp4(spec, image, setProgress, clip);
      downloadBlob(result.blob, result.filename);
      const megabytes = result.blob.size / (1024 * 1024);
      setNote(
        `${result.filename} — ${megabytes.toFixed(1)} MB. ${result.note ?? ''}`.trim(),
      );
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'The export failed. Please try again.',
      );
    } finally {
      setBusy(false);
      setProgress(0);
    }
  };

  const resetFraming = () => {
    setLook(DEFAULT_LOOK);
  };

  const clipLength = clipFramesForSeconds(audioLength) / 30;

  return (
    <div className="shell">
      <header className="page-head">
        <h1 className="title">FreeVinylSpinner</h1>
        <p className="lead">
          Turn your image into a spinning vinyl record and export a seamless
          loop or visualizer for your track. Your image, your settings, your
          music. No watermark, and nothing leaves your browser.
        </p>
      </header>

      <main className="workspace">
          <section className="preview card-raised" aria-label="Preview">
            <div className="preview__frame">
              {image ? (
                <DiscCanvas
                  image={image}
                  look={look}
                  rpm={rpm}
                  onPan={onPan}
                  onZoom={onZoom}
                  restartKey={playing ? `${spinKey}-${rpm}` : null}
                  loopSeconds={playing && audio ? clipLength : null}
                />
              ) : (
                <div
                  className={
                    dragging ? 'dropzone dropzone--active' : 'dropzone'
                  }
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    const file = event.dataTransfer.files[0];
                    if (file) loadFile(file);
                  }}
                >
                  <Icon name="upload_file" />
                  <p className="dropzone__title">Drop an image here</p>
                  <button
                    type="button"
                    className="btn btn--filled hint-host"
                    onClick={() => fileInput.current?.click()}
                  >
                    Choose image
                    <span className="hint__tip">
                      JPG, PNG or WebP, up to 20 MB.
                    </span>
                  </button>
                </div>
              )}
            </div>

            {image ? (
              <div className="preview__actions">
                <button
                  type="button"
                  className="btn btn--outlined"
                  onClick={() => fileInput.current?.click()}
                >
                  <Icon name="swap_horiz" />
                  Replace
                </button>
                <button
                  type="button"
                  className="btn btn--text"
                  onClick={resetFraming}
                >
                  <Icon name="restart_alt" />
                  Reset
                </button>
              </div>
            ) : null}
          </section>

          <div className="controls">
            <section className="card">
              <div className="tabs" role="tablist" aria-label="Visual and audio">
                <button
                  type="button"
                  role="tab"
                  id="tab-visual"
                  aria-selected={tab === 'visual'}
                  aria-controls="panel-visual"
                  className={tab === 'visual' ? 'tab tab--selected' : 'tab'}
                  onClick={() => setTab('visual')}
                >
                  Visual
                </button>
                <button
                  type="button"
                  role="tab"
                  id="tab-audio"
                  aria-selected={tab === 'audio'}
                  aria-controls="panel-audio"
                  className={tab === 'audio' ? 'tab tab--selected' : 'tab'}
                  onClick={() => setTab('audio')}
                >
                  Audio
                </button>
              </div>

              {tab === 'visual' ? (
              <div
                className="tab-panel"
                role="tabpanel"
                id="panel-visual"
                aria-labelledby="tab-visual"
              >
              <div className="field">
                <span className="label-large">Canvas size</span>
                <div
                  className="segmented"
                  role="group"
                  aria-label="Canvas size"
                >
                  {SIZES.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={size === option}
                      className={
                        size === option
                          ? 'segmented__item segmented__item--selected'
                          : 'segmented__item'
                      }
                      onClick={() => setSize(option)}
                    >
                      {option}px
                    </button>
                  ))}
                </div>
              </div>

              <div className="field field--stack">
                <span className="label-large hint-title" tabIndex={0}>
                  Background
                  <span className="hint__tip">
                    None draws no background and no outline. The file keeps
                    that area clear. An MP4 file cannot hold transparency, so
                    it gets black there.
                  </span>
                </span>
                <div className="chip-row" role="group" aria-label="Background">
                  <button
                    type="button"
                    title="None"
                    aria-label="None"
                    aria-pressed={look.background === null}
                    className={
                      look.background === null
                        ? 'swatch swatch--selected'
                        : 'swatch'
                    }
                    onClick={() => setBackground(null)}
                  >
                    <Icon name="block" />
                  </button>

                  {BACKGROUNDS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      title={option.label}
                      aria-label={option.label}
                      aria-pressed={look.background === option.value}
                      className={
                        look.background === option.value
                          ? 'swatch swatch--selected'
                          : 'swatch'
                      }
                      style={{ background: option.value }}
                      onClick={() => setBackground(option.value)}
                    />
                  ))}

                  <label className="swatch swatch--custom" title="Custom color">
                    <input
                      type="color"
                      value={look.background ?? '#111318'}
                      aria-label="Custom background color"
                      onChange={(event) =>
                        setBackground(event.target.value)
                      }
                    />
                    <Icon name="palette" />
                  </label>
                </div>
              </div>

              <label className="slider">
                <span className="slider__head">
                  <span className="label-large hint-title" tabIndex={0}>
                    Zoom
                    <span className="hint__tip">
                      Drag the preview to move the image, scroll to zoom.
                    </span>
                  </span>
                  <span className="value">{look.zoom.toFixed(2)}×</span>
                </span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.01}
                  value={look.zoom}
                  style={
                    {
                      '--progress': `${(((look.zoom - 1) / 2) * 100).toFixed(1)}%`,
                    } as CSSProperties
                  }
                  onChange={(event) =>
                    setLook((current) => ({
                      ...current,
                      zoom: Number(event.target.value),
                    }))
                  }
                />
              </label>

              <label className="switch-row">
                <span className="label-large hint-title" tabIndex={0}>
                  Outline
                  <span className="hint__tip">
                    The outline does not apply when the background is None.
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={look.ring && look.background !== null}
                  disabled={look.background === null}
                  onChange={(event) =>
                    setLook((current) => ({
                      ...current,
                      ring: event.target.checked,
                    }))
                  }
                />
              </label>

              <label className="switch-row">
                <span className="label-large">Center hole</span>
                <input
                  type="checkbox"
                  className="switch"
                  checked={look.hole}
                  onChange={(event) =>
                    setLook((current) => ({
                      ...current,
                      hole: event.target.checked,
                    }))
                  }
                />
              </label>

              {look.hole ? (
                <label className="slider">
                  <span className="slider__head">
                    <span className="label-large">Hole size</span>
                    <span className="value">
                      {(look.holeSize * 100).toFixed(0)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0.02}
                    max={0.2}
                    step={0.005}
                    value={look.holeSize}
                    style={
                      {
                        '--progress': `${(((look.holeSize - 0.02) / 0.18) * 100).toFixed(1)}%`,
                      } as CSSProperties
                    }
                    onChange={(event) =>
                      setLook((current) => ({
                        ...current,
                        holeSize: Number(event.target.value),
                      }))
                    }
                  />
                </label>
              ) : null}

              <div className="field field--stack">
                <div className="speed-row">
                  <div className="speed-row__label">
                    <span className="label-large">Speed</span>
                    <span className="value">{rpm.toFixed(2)} rpm</span>
                  </div>

                  <div
                    className="segmented"
                    role="group"
                    aria-label="Speed preset"
                  >
                    {SPEEDS.map((speed) => {
                      const selected = Math.abs(speed.value - rpm) < 0.01;
                      return (
                        <button
                          key={speed.label}
                          type="button"
                          aria-pressed={selected}
                          className={
                            selected
                              ? 'segmented__item segmented__item--selected'
                              : 'segmented__item'
                          }
                          onClick={() => setRpm(speed.value)}
                        >
                          <span className="num">{speed.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <input
                  className="slider"
                  type="range"
                  min={10}
                  max={100}
                  step={0.5}
                  value={rpm}
                  aria-label="Rotation speed in rpm"
                  style={
                    {
                      '--progress': `${(((rpm - 10) / 90) * 100).toFixed(1)}%`,
                    } as CSSProperties
                  }
                  onChange={(event) => setRpm(Number(event.target.value))}
                />
              </div>
              </div>
              ) : (
              <div
                className="tab-panel"
                role="tabpanel"
                id="panel-audio"
                aria-labelledby="tab-audio"
              >
                {audio ? (
                  <span className="support ellipsis" title={audio.name}>
                    {audio.name}
                  </span>
                ) : null}

                <div className="row">
                <button
                  type="button"
                  className="btn btn--outlined hint-host"
                  disabled={audioLoading || busy}
                  onClick={() => audioInput.current?.click()}
                >
                  <Icon name="audio_file" />
                  {audio ? 'Replace audio' : 'Choose audio'}
                  <span className="hint__tip">
                    Add an optional audio file. Nothing is uploaded. Audio is
                    AAC at 256 kbps when your browser can encode it; the
                    fallback recorder may use Opus or another bitrate. The
                    clip cannot pass the end of the audio.
                  </span>
                </button>
                {audio ? (
                  <>
                    <button
                      type="button"
                      className="btn btn--tonal"
                      disabled={audioLoading || busy}
                      onClick={togglePlay}
                    >
                      <Icon name={playing ? 'stop' : 'play_arrow'} />
                      {playing ? 'Stop preview' : 'Play preview'}
                    </button>
                    <button
                      type="button"
                      className="btn btn--text"
                      disabled={busy}
                      onClick={removeAudio}
                    >
                      <Icon name="delete" />
                      Remove
                    </button>
                  </>
                ) : null}
              </div>

              {audioLoading ? (
                <p className="support">Reading the audio file…</p>
              ) : null}

              {audioError ? (
                <p className="callout callout--error">
                  <Icon name="error" />
                  {audioError}
                </p>
              ) : null}

              {audio ? (
                <>
                  <AudioWaveform
                    audio={audio}
                    start={audioStart}
                    length={audioLength}
                    disabled={busy}
                    playing={playing}
                    onChange={(start, length) => {
                      setPlaying(false);
                      setAudioStart(start);
                      setAudioLength(length);
                    }}
                  />

                  <label className="slider">
                    <span className="slider__head">
                      <span className="label-large">Volume</span>
                      <span className="value">
                        {Math.round(audioVolume * 100)}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(audioVolume * 100)}
                      disabled={busy}
                      aria-label="Audio volume"
                      style={
                        {
                          '--progress': `${Math.round(audioVolume * 100)}%`,
                        } as CSSProperties
                      }
                      onChange={(event) => {
                        setPlaying(false);
                        setAudioVolume(Number(event.target.value) / 100);
                      }}
                    />
                  </label>

                  <div className="switch-row">
                    <span className="label-large">Fade in</span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={fadeIn}
                      disabled={busy}
                      aria-label="Fade in"
                      onChange={(event) => {
                        setPlaying(false);
                        setFadeIn(event.target.checked);
                      }}
                    />
                  </div>

                  <div className="switch-row">
                    <span className="label-large">Fade out</span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={fadeOut}
                      disabled={busy}
                      aria-label="Fade out"
                      onChange={(event) => {
                        setPlaying(false);
                        setFadeOut(event.target.checked);
                      }}
                    />
                  </div>
                </>
              ) : null}
              </div>
              )}
            </section>

            <section className="card">
              <div className="card__head">
                <h2 className="card__title">Export</h2>
                <span className="value">
                  {hasWebCodecs() ? 'MP4 (H.264)' : 'WebM (recorded)'}
                </span>
              </div>

              <div className="field">
                <span className="label-large hint-title" tabIndex={0}>
                  Format
                  <span className="hint__tip">
                    Square exports a square video. Vertical exports a 9:16
                    video: the disc stays centered, and the background fills
                    the space above and below. The preview stays square.
                  </span>
                </span>
                <div
                  className="segmented"
                  role="group"
                  aria-label="Export format"
                >
                  {(
                    [
                      { value: 'square', label: 'Square' },
                      { value: 'vertical', label: 'Vertical' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={format === option.value}
                      className={
                        format === option.value
                          ? 'segmented__item segmented__item--selected'
                          : 'segmented__item'
                      }
                      onClick={() => setFormat(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="row">
                <button
                  type="button"
                  className="btn btn--filled btn--grow"
                  disabled={!image || busy}
                  onClick={() => runExport('mp4')}
                >
                  <Icon name="movie" />
                  Download MP4
                </button>
                <span
                  className="btn-wrap btn--grow"
                  title={audio ? 'Remove audio to download GIF' : undefined}
                >
                  <button
                    type="button"
                    className="btn btn--tonal"
                    disabled={!image || busy || Boolean(audio)}
                    onClick={() => runExport('gif')}
                  >
                    <Icon name="gif_box" />
                    Download GIF
                  </button>
                </span>
                <button
                  type="button"
                  className="btn btn--outlined btn--grow"
                  disabled={!image || busy}
                  onClick={() => runExport('png')}
                >
                  <Icon name="photo" />
                  Download PNG
                </button>
              </div>

              {busy ? (
                <div
                  className="progress"
                  role="progressbar"
                  aria-valuenow={Math.round(progress * 100)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="progress__bar"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </div>
              ) : null}

              <div aria-live="polite">
                {busy ? (
                  <p className="support">{Math.round(progress * 100)}%</p>
                ) : null}
                {note ? (
                  <p className="callout callout--success">
                    <Icon name="check_circle" />
                    {note}
                  </p>
                ) : null}
                {error ? (
                  <p className="callout callout--error">
                    <Icon name="error" />
                    {error}
                  </p>
                ) : null}
              </div>
            </section>
          </div>
      </main>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) loadFile(file);
          event.target.value = '';
        }}
      />

      <input
        ref={audioInput}
        type="file"
        accept="audio/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadAudio(file);
          event.target.value = '';
        }}
      />
    </div>
  );
}
