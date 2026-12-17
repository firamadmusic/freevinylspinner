import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { LoadedAudio } from '../lib/audio';

type Props = {
  audio: LoadedAudio;
  /** Start point in the file, in seconds. */
  start: number;
  /** Clip length in seconds. */
  length: number;
  onChange: (start: number, length: number) => void;
  disabled?: boolean;
  /** When true, the playhead moves across the chosen part. */
  playing?: boolean;
};

const BUCKETS = 220;
const VIEW_H = 100;
const BAR_W = 2;
const BAR_GAP = 1;
const VIEW_W = BUCKETS * (BAR_W + BAR_GAP) - BAR_GAP;
const MIN_LENGTH = 0.1;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function roundTime(seconds: number) {
  return Math.round(seconds * 100) / 100;
}

/** Time as m:ss.cc. */
function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

/** Time as M:SS. */
function formatMS(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** Read M:SS (or a plain number of seconds). Returns NaN when invalid. */
function parseMS(text: string): number {
  const trimmed = text.trim();
  const match = /^(\d+):(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return Number.NaN;
}

/** Peak level of each slice of the audio, scaled to 0..1. */
function usePeaks(buffer: AudioBuffer): number[] {
  return useMemo(() => {
    const buckets = new Float32Array(BUCKETS);
    const channels = Math.min(2, buffer.numberOfChannels);
    const length = buffer.length;
    const step = length / BUCKETS;
    for (let channel = 0; channel < channels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let bucket = 0; bucket < BUCKETS; bucket += 1) {
        const from = Math.floor(bucket * step);
        const to = Math.min(
          length,
          Math.max(from + 1, Math.floor((bucket + 1) * step)),
        );
        const stride = Math.max(1, Math.floor((to - from) / 64));
        let peak = 0;
        for (let i = from; i < to; i += stride) {
          const value = Math.abs(data[i]);
          if (value > peak) peak = value;
        }
        if (peak > buckets[bucket]) buckets[bucket] = peak;
      }
    }
    let max = 0;
    for (let bucket = 0; bucket < BUCKETS; bucket += 1) {
      if (buckets[bucket] > max) max = buckets[bucket];
    }
    const scale = max > 0 ? 1 / max : 0;
    return Array.from(buckets, (value) => Math.max(0.02, value * scale));
  }, [buffer]);
}

/** Waveform with a square chooser: left line is start, right line is end. */
export function AudioWaveform({
  audio,
  start,
  length,
  onChange,
  disabled = false,
  playing = false,
}: Props) {
  const duration = audio.buffer.duration;
  const peaks = usePeaks(audio.buffer);
  const wrapRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: 'start' | 'end' | 'move';
    clientX: number;
    startAt: number;
  } | null>(null);
  const [draft, setDraft] = useState<{
    field: 'start' | 'end' | 'duration';
    text: string;
  } | null>(null);

  const maxLength = Math.max(MIN_LENGTH, duration - start);
  const clip = clamp(length, MIN_LENGTH, maxLength);
  const end = start + clip;

  // Move the playhead across the chosen part while the preview plays. It
  // jumps back to the start line when it reaches the end of the audio.
  useEffect(() => {
    const playhead = playheadRef.current;
    if (!playhead) return;
    if (!playing) {
      playhead.style.opacity = '0';
      return;
    }
    const started = performance.now();
    const span = Math.max(0.001, duration - start);
    let frameId = 0;
    const tick = () => {
      const elapsed = (((performance.now() - started) / 1000) % clip) % span;
      const fraction = duration > 0 ? clamp((start + elapsed) / duration, 0, 1) : 0;
      playhead.style.left = `${(fraction * 100).toFixed(3)}%`;
      playhead.style.opacity = '1';
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [playing, start, clip, duration]);

  const startFrac = duration > 0 ? clamp(start / duration, 0, 1) : 0;
  const endFrac =
    duration > 0 ? clamp((start + clip) / duration, startFrac, 1) : 0;

  const path = useMemo(() => {
    let d = '';
    for (let bucket = 0; bucket < BUCKETS; bucket += 1) {
      const height = Math.max(2, peaks[bucket] * VIEW_H);
      const x = bucket * (BAR_W + BAR_GAP);
      const y = (VIEW_H - height) / 2;
      d += `M${x} ${y.toFixed(1)}h${BAR_W}v${height.toFixed(1)}h-${BAR_W}z`;
    }
    return d;
  }, [peaks]);

  const timeAt = (clientX: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    const fraction = clamp((clientX - rect.left) / rect.width, 0, 1);
    return fraction * duration;
  };

  const applyDrag = (clientX: number) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.mode === 'move') {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return;
      const delta = ((clientX - drag.clientX) / rect.width) * duration;
      const next = clamp(
        roundTime(drag.startAt + delta),
        0,
        Math.max(0, duration - length),
      );
      onChange(next, length);
      return;
    }
    const time = timeAt(clientX);
    if (drag.mode === 'start') {
      const nextStart = clamp(roundTime(time), 0, Math.max(0, duration - MIN_LENGTH));
      const nextLength = Math.min(length, duration - nextStart);
      onChange(nextStart, Math.max(MIN_LENGTH, roundTime(nextLength)));
    } else {
      const next = clamp(roundTime(time - start), MIN_LENGTH, maxLength);
      onChange(start, next);
    }
  };

  const beginDrag = (mode: 'start' | 'end' | 'move') => (
    event: PointerEvent<HTMLDivElement>,
  ) => {
    if (disabled) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { mode, clientX: event.clientX, startAt: start };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    applyDrag(event.clientX);
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const onStartKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = event.shiftKey ? 1 : 0.05;
    let next = start;
    if (event.key === 'ArrowLeft') next -= step;
    else if (event.key === 'ArrowRight') next += step;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = duration - length;
    else return;
    event.preventDefault();
    const nextStart = clamp(
      roundTime(next),
      0,
      Math.max(0, duration - MIN_LENGTH),
    );
    onChange(
      nextStart,
      Math.max(MIN_LENGTH, roundTime(Math.min(length, duration - nextStart))),
    );
  };

  const onEndKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = event.shiftKey ? 1 : 0.05;
    let next = clip;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= step;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += step;
    else if (event.key === 'Home') next = MIN_LENGTH;
    else if (event.key === 'End') next = maxLength;
    else return;
    event.preventDefault();
    onChange(
      start,
      clamp(roundTime(next), MIN_LENGTH, maxLength),
    );
  };

  const setStart = (value: number) => {
    if (!Number.isFinite(value)) return;
    const nextStart = clamp(
      roundTime(value),
      0,
      Math.max(0, duration - MIN_LENGTH),
    );
    onChange(
      nextStart,
      Math.max(MIN_LENGTH, roundTime(Math.min(length, duration - nextStart))),
    );
  };

  const setEnd = (value: number) => {
    if (!Number.isFinite(value)) return;
    const nextEnd = clamp(roundTime(value), start + MIN_LENGTH, duration);
    onChange(start, clamp(roundTime(nextEnd - start), MIN_LENGTH, maxLength));
  };

  const setDuration = (value: number) => {
    if (!Number.isFinite(value)) return;
    onChange(start, clamp(roundTime(value), MIN_LENGTH, maxLength));
  };

  const fields = [
    {
      key: 'start' as const,
      label: 'Start',
      value: start,
      set: setStart,
    },
    {
      key: 'end' as const,
      label: 'End',
      value: end,
      set: setEnd,
    },
    {
      key: 'duration' as const,
      label: 'Duration',
      value: clip,
      set: setDuration,
    },
  ];

  return (
    <>
      <div
        className="waveform"
        ref={wrapRef}
        aria-label="Audio waveform. Drag the start and end lines."
      >
        <svg
          className="waveform__wave"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={path} />
        </svg>
        <svg
          className="waveform__wave waveform__wave--selected"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            clipPath: `inset(0 ${((1 - endFrac) * 100).toFixed(3)}% 0 ${(startFrac * 100).toFixed(3)}%)`,
          }}
        >
          <path d={path} />
        </svg>

        <div
          className="waveform__selection"
          title="Drag to move the chosen part"
          style={{
            left: `${(startFrac * 100).toFixed(3)}%`,
            width: `${((endFrac - startFrac) * 100).toFixed(3)}%`,
          }}
          onPointerDown={beginDrag('move')}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />

        <div className="waveform__playhead" ref={playheadRef} aria-hidden="true" />

        <div
          className="waveform__handle"
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Start time"
          aria-valuemin={0}
          aria-valuemax={roundTime(duration)}
          aria-valuenow={roundTime(start)}
          aria-valuetext={formatTime(start)}
          aria-disabled={disabled}
          style={{ left: `${(startFrac * 100).toFixed(3)}%` }}
          onPointerDown={beginDrag('start')}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onStartKey}
        />

        <div
          className="waveform__handle"
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="End time"
          aria-valuemin={roundTime(start + MIN_LENGTH)}
          aria-valuemax={roundTime(duration)}
          aria-valuenow={roundTime(end)}
          aria-valuetext={`${formatTime(Math.min(duration, end))}, ${clip.toFixed(2)} seconds`}
          aria-disabled={disabled}
          style={{ left: `${(endFrac * 100).toFixed(3)}%` }}
          onPointerDown={beginDrag('end')}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onEndKey}
        />

      </div>

      <div className="waveform__fields">
        {fields.map((field) => (
          <label className="waveform__field" key={field.key}>
            <span className="support">{field.label}</span>
            <span className="waveform__input-wrap">
              <input
                type="text"
                inputMode="numeric"
                disabled={disabled}
                aria-label={`${field.label} in M:SS`}
                placeholder="0:00"
                value={
                  draft?.field === field.key
                    ? draft.text
                    : formatMS(field.value)
                }
                onFocus={(event) => {
                  setDraft({
                    field: field.key,
                    text: formatMS(field.value),
                  });
                  event.currentTarget.select();
                }}
                onChange={(event) => {
                  const text = event.target.value;
                  setDraft({ field: field.key, text });
                  field.set(parseMS(text));
                }}
                onBlur={() => setDraft(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
              <span className="waveform__stepper">
                <button
                  type="button"
                  className="waveform__step"
                  aria-label={`Increase ${field.label}`}
                  disabled={disabled}
                  tabIndex={-1}
                  onClick={() => field.set(field.value + 1)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    keyboard_arrow_up
                  </span>
                </button>
                <button
                  type="button"
                  className="waveform__step"
                  aria-label={`Decrease ${field.label}`}
                  disabled={disabled}
                  tabIndex={-1}
                  onClick={() => field.set(field.value - 1)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    keyboard_arrow_down
                  </span>
                </button>
              </span>
            </span>
          </label>
        ))}
      </div>
    </>
  );
}
