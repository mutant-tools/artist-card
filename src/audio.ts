// Music for the video: an MP3 the user loads. Decoded once for the waveform
// and the preview playback; for the export its encoded frames go into the
// MP4 as they are (no re-encoding), cut at the chosen start.
import { Input, ALL_FORMATS, BufferSource, BlobSource, AudioBufferSink, EncodedPacketSink, type EncodedPacket, type AudioCodec } from "mediabunny";

export interface AudioTrack {
  name: string;
  bytes: ArrayBuffer;
  duration: number; // s
  peakMax: number; // loudest sample, for normalising the waveform
  buffer: AudioBuffer;
}

let actx: AudioContext | null = null;
function audioContext(): AudioContext {
  if (!actx) actx = new AudioContext();
  return actx;
}

export async function loadAudioFile(file: File): Promise<AudioTrack> {
  const bytes = await file.arrayBuffer();
  const buffer = await audioContext().decodeAudioData(bytes.slice(0));
  const ch = buffer.getChannelData(0);
  let max = 0;
  for (let j = 0; j < ch.length; j += 4) {
    const v = Math.abs(ch[j]);
    if (v > max) max = v;
  }
  return { name: file.name, bytes, duration: buffer.duration, peakMax: max || 1, buffer };
}

/** Peak per bar over [start, start + length) of the track, 0..1. */
export function windowPeaks(track: AudioTrack, start: number, length: number, bars: number): Float32Array {
  const ch = track.buffer.getChannelData(0);
  const sr = track.buffer.sampleRate;
  const out = new Float32Array(bars);
  const per = (length * sr) / bars;
  const stride = Math.max(1, Math.floor(per / 64));
  for (let i = 0; i < bars; i++) {
    const a = Math.floor((start * sr) + i * per);
    const b = Math.min(ch.length, Math.floor(a + per));
    let m = 0;
    for (let j = Math.max(0, a); j < b; j += stride) {
      const v = Math.abs(ch[j]);
      if (v > m) m = v;
    }
    out[i] = m / track.peakMax;
  }
  return out;
}

// ---- preview playback ----

let source: AudioBufferSourceNode | null = null;
export function playAudio(track: AudioTrack, offset: number) {
  stopAudio();
  const ctx = audioContext();
  if (ctx.state === "suspended") void ctx.resume();
  const s = ctx.createBufferSource();
  s.buffer = track.buffer;
  s.connect(ctx.destination);
  const at = Math.max(0, Math.min(track.duration - 0.01, offset));
  s.start(0, at);
  source = s;
}
export function stopAudio() {
  if (source) {
    try {
      source.stop();
    } catch {
      /* already stopped */
    }
    source.disconnect();
    source = null;
  }
}

// ---- export: the encoded packets inside [start, start + length) ----

export interface AudioPackets {
  codec: AudioCodec;
  sampleRate: number;
  numberOfChannels: number;
  decoderConfig: AudioDecoderConfig | null;
  packets: EncodedPacket[]; // timestamps rebased so the first one starts at 0
}

export async function audioPackets(track: AudioTrack, start: number, length: number): Promise<AudioPackets | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BufferSource(track.bytes) });
  const t = await input.getPrimaryAudioTrack();
  if (!t || !t.codec) return null;
  const sink = new EncodedPacketSink(t);
  const decoderConfig = await t.getDecoderConfig();
  const packets: EncodedPacket[] = [];
  const first = await sink.getPacket(start);
  if (!first) return null;
  // start at the packet that contains `start`, so the sound is right from frame one
  const base = first.timestamp;
  for await (const pk of sink.packets(first)) {
    if (pk.timestamp - base >= length) break;
    packets.push(pk.clone({ timestamp: pk.timestamp - base }));
  }
  return { codec: t.codec, sampleRate: t.sampleRate, numberOfChannels: t.numberOfChannels, decoderConfig, packets };
}

// ---- a video's own sound ----
// Decoded once on import; the piece the export uses is laid out on the
// export's timeline (wrapping the same way the picture does), so preview
// and MP4 hear exactly what the card shows.

/** The sound of a video file, or null when it has none (or it cannot be decoded). */
export async function decodeVideoSound(file: File): Promise<AudioBuffer | null> {
  let input: Input;
  try {
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    try {
      return await audioContext().decodeAudioData(await file.arrayBuffer());
    } catch {
      /* the browser cannot read the container: decode the track with WebCodecs */
    }
    if (!(await track.canDecode())) return null;
    const parts: AudioBuffer[] = [];
    for await (const w of new AudioBufferSink(track).buffers()) parts.push(w.buffer);
    if (!parts.length) return null;
    const sr = parts[0].sampleRate;
    const ch = parts[0].numberOfChannels;
    const out = new AudioBuffer({ length: parts.reduce((a, b) => a + b.length, 0), sampleRate: sr, numberOfChannels: ch });
    let at = 0;
    for (const b of parts) {
      for (let c = 0; c < ch; c++) out.copyToChannel(b.getChannelData(Math.min(c, b.numberOfChannels - 1)), c, at);
      at += b.length;
    }
    return out;
  } catch (e) {
    console.warn("[video sound]", e);
    return null;
  }
}

/**
 * The video's sound on the export timeline: `length` seconds where second t
 * plays the video at timeAt(t) (the picture's own mapping, so a short video
 * that loops loops its sound too).
 */
export function soundOnTimeline(src: AudioBuffer, length: number, timeAt: (t: number) => number): AudioBuffer {
  const sr = src.sampleRate;
  const n = Math.max(1, Math.round(length * sr));
  const out = new AudioBuffer({ length: n, sampleRate: sr, numberOfChannels: src.numberOfChannels });
  const map = new Int32Array(n);
  for (let i = 0; i < n; i++) map[i] = Math.min(src.length - 1, Math.max(0, Math.round(timeAt(i / sr) * sr)));
  for (let c = 0; c < src.numberOfChannels; c++) {
    const from = src.getChannelData(c);
    const to = out.getChannelData(c);
    for (let i = 0; i < n; i++) to[i] = from[map[i]];
  }
  return out;
}

/** Music (from `musicStart`) and the video's sound mixed into one buffer of `length` seconds, for the MP4. */
export async function mixSound(length: number, music: AudioTrack | null, musicStart: number, videoSound: AudioBuffer | null): Promise<AudioBuffer> {
  const sr = 48000;
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.max(1, Math.round(length * sr)), sampleRate: sr });
  for (const [buf, offset] of [[music?.buffer ?? null, musicStart], [videoSound, 0]] as const) {
    if (!buf) continue;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(ctx.destination);
    s.start(0, Math.max(0, offset));
  }
  return ctx.startRendering();
}

let videoSource: AudioBufferSourceNode | null = null;
/** Preview: play the video's timeline sound from `offset` seconds. */
export function playVideoSound(buf: AudioBuffer, offset: number) {
  stopVideoSound();
  const ctx = audioContext();
  if (ctx.state === "suspended") void ctx.resume();
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(ctx.destination);
  s.start(0, Math.max(0, Math.min(buf.duration - 0.01, offset)));
  videoSource = s;
}
export function stopVideoSound() {
  if (!videoSource) return;
  try {
    videoSource.stop();
  } catch {
    /* already stopped */
  }
  videoSource.disconnect();
  videoSource = null;
}
