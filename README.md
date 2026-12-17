# FreeVinylSpinner

Turn a disc image into a spinning vinyl record and export a seamless loop or visualizer for your track. Your image, your settings, your music. No watermark, and nothing leaves your browser.

Live app: https://firamadmusic.github.io/freevinylspinner/

## What it does

- **Image:** drop a JPG, PNG or WebP (up to 20 MB), or choose one with the button. The app crops it to a circle. Drag the preview to move the image, scroll to zoom.
- **Visual tab:**
  - Canvas size: 480, 720 or 1080 px.
  - Background: None, Black, White, Cream, Navy or a custom color.
  - Zoom: 1× to 3×.
  - Outline: thin line around the disc and the center hole. Off when the background is None.
  - Center hole and hole size: 2 % to 20 % of the disc radius.
  - Speed: 10, 33⅓, 45 or 78 rpm presets, or a slider from 10 to 100 rpm.
- **Audio tab (optional):** add a local MP3, WAV, M4A, OGG or FLAC (up to 50 MB). Pick a part on the waveform with the start and end lines, or type Start, End and Duration. Set Volume, Fade in and Fade out. Play the preview to hear the loop.
- **Export:** choose Square or Vertical (9:16) format, then download:
  - **MP4:** H.264 video at 30 fps with optional AAC audio. Falls back to a real-time recorder that writes WebM when the browser cannot encode MP4.
  - **GIF:** silent, one full rotation, about 15 fps, infinite loop.
  - **PNG:** one still frame of the disc at rest, always square.
- **Preview buttons:** Replace picks a new image. Reset puts the visual options back to their defaults. Speed, audio and export settings do not change.
- **File names:** `FreeVinylSpinner-<rpm>rpm-<size>px[-vertical][-transparent]_ddmmyyyy_hhmm.<ext>`.

## Privacy

The image and audio stay on your device. The browser reads the files locally and draws to a canvas. The app sends no uploads and makes no request to other domains. There is no account, no backend and no analytics.

## Limits

- Works in current Chrome, Edge and Safari 16.4+. Firefox can export GIF. MP4 export may use the real-time fallback.
- GIF export is disabled while audio is loaded, because GIF has no sound.
- Without audio, the clip is one full rotation. With audio, the Duration in the Audio tab sets the MP4 length.
- With background None, a GIF keeps the area clear, a PNG keeps alpha, and an MP4 gets black because video has no alpha.

## Tech

- Vite, React and TypeScript. Static build with `base: './'`.
- Drawing uses one canvas function for the preview and the export.
- `mp4-muxer` for MP4, `gifenc` for GIF, WebCodecs for encoding, Web Audio API for the preview.
- Fonts Inter, TNR Bitmap and Material Symbols Outlined are self-hosted.
- GitHub Actions publishes `dist` to GitHub Pages on each push to `main`.

## Development

```sh
npm install
npm run dev      # local dev server
npm run build    # typecheck and build to dist/
npm run preview  # serve the built dist/
```

## Files

- `src/App.tsx`: state and UI.
- `src/components/DiscCanvas.tsx`: live preview.
- `src/components/AudioWaveform.tsx`: waveform chooser and time fields.
- `src/lib/render.ts`: drawing, frame size, clip timing and file names.
- `src/lib/exportMp4.ts`, `src/lib/exportGif.ts`, `src/lib/exportPng.ts`: exporters.
- `src/lib/audio.ts`: audio decode and clip segment.
- `.github/workflows/deploy.yml`: build and deploy to GitHub Pages.
