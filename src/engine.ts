// Artist Card engine: deterministic scene model + canvas renderer.
// Everything is computed from (params, time) so playback, scrubbing and
// export all share one code path.

export type Format = "4:5" | "9:16" | "1:1";
export const FORMATS: Record<Format, [number, number]> = {
  "4:5": [1080, 1350],
  "9:16": [1080, 1920],
  "1:1": [1080, 1080],
};

export type Bezier = [number, number, number, number];
export type Focus = "top" | "bottom";
export type StaggerOrder = "center" | "top" | "bottom";
/** Reveal: the open card's lockup: time / name / stage, or time / name / day. */
export type Lockup = "stage" | "day";
/** Reveal: the open card's text group snapped to the top, centre or bottom, or "" where it was dragged (labelY). */
export type LabelPos = "" | "top" | "center" | "bottom";
/** Preset 4: a title and sentence, or the artist lockup of the open card. */
export type TextMode = "title" | "artist";
/** 9:16: keep the logo and snapped text out of Instagram's story UI ("ig") or use the plain edge margin ("off"). */
export type SafeZone = "ig" | "off";
/** Reveal: the open card's text size: small or normal (as designed). */
export type TypeSize = "s" | "n";
const TYPE_SIZES: Record<TypeSize, number> = { s: 0.8, n: 1 };
/** reveal = the two-stage construction; the others are one-stage posters */
export type LayoutKind = "reveal" | "none" | "row" | "side" | "full" | "page"; // page: the closed card, rows over the whole card, never opening
export type StackAnchor = "top" | "bottom";
export type InfoSize = "s" | "m" | "l";
/** The info sizes' defaults, in px on the 540 px wide design. */
export const INFO_SIZES: Record<InfoSize, number> = { s: 12, m: 18, l: 24 };
export const INFO_SIZE_MIN = 8;
export const INFO_SIZE_MAX = 72;
/** The letter a size goes by: whichever default it is nearest to. */
export function infoSizeLabel(px: number): InfoSize {
  return px < (INFO_SIZES.s + INFO_SIZES.m) / 2 ? "s" : px < (INFO_SIZES.m + INFO_SIZES.l) / 2 ? "m" : "l";
}
export type BgColor = "" | "topA" | "topB" | "bottomA" | "bottomB" | "labelBg";
export type StackKey = "icon" | "title" | "day" | "time" | "artist" | "stage" | "info" | "info2" | "info3" | "info4";
export const STACK_KEYS: StackKey[] = ["icon", "title", "day", "time", "artist", "stage", "info", "info2", "info3", "info4"];
/** The info sentence and the extra ones added with +. */
export const INFO_KEYS = ["info", "info2", "info3", "info4"] as const;
export type InfoKey = (typeof INFO_KEYS)[number];
/**
 * The free blocks as groups, top to bottom: the ones snapped together
 * (p.groups) and every other free block on its own. `present` says which
 * blocks actually show.
 */
export function freeGroups(p: Params, present: (k: StackKey) => boolean): StackKey[][] {
  const ok = (k: string): k is StackKey => (STACK_KEYS as string[]).includes(k) && p.free[k as StackKey] !== undefined && present(k as StackKey);
  const seen = new Set<StackKey>();
  const out: StackKey[][] = [];
  for (const g of p.groups.split(";")) {
    const m = g.split("+").filter((k): k is StackKey => ok(k) && !seen.has(k as StackKey));
    for (const k of m) seen.add(k);
    if (m.length) out.push(m);
  }
  for (const k of STACK_KEYS) if (ok(k) && !seen.has(k)) out.push([k]);
  return out;
}
/** The size of one info block: the extra ones follow the first until they are given their own. */
export function infoSizeOf(p: Params, key: InfoKey): number {
  return key === "info" ? p.infoSize : p[`${key}Size`] || p.infoSize;
}
/** The widest an info block may be, as a fraction of the card's width (0 = the default margin). */
export function infoWidthOf(p: Params, key: InfoKey): number {
  return p[key === "info" ? "infoW" : (`${key}W` as "info2W")];
}
export type LogoPos = "off" | "top" | "bottom";
export type LogoColor = "black" | "white";
export type LogoStyle = "basic" | "10years" | "full" | "icon";
/** Where the TMB icon block sits: a corner of the card, or inline with the text blocks. */
export type IconPos = "lt" | "rt" | "lb" | "rb" | "inline";
const wordsOf = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
export const LOGO_STYLES: LogoStyle[] = ["basic", "10years", "full", "icon"];
export const ICON_POSITIONS: IconPos[] = ["lt", "rt", "lb", "rb", "inline"];
export type BlockColor = "" | "topA" | "topB" | "bottomA" | "bottomB";
/** The text blocks' colours: the design's yellow and black, or one of the strip colours with whichever of black / white reads better on it. */
export function labelColors(p: Params): { bg: string; text: string } {
  if (!p.blockColor) return { bg: p.colors.labelBg, text: p.colors.labelText };
  const bg = p.colors[p.blockColor];
  return { bg, text: contrastText(bg) };
}
/** Black or white, whichever has the higher WCAG contrast against the colour. */
export function contrastText(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  const onBlack = (L + 0.05) / 0.05;
  const onWhite = 1.05 / (L + 0.05);
  return onBlack >= onWhite ? "#000000" : "#FFFFFF";
}

export interface Colors {
  topA: string;
  topB: string;
  bottomA: string;
  bottomB: string;
  labelBg: string;
  labelText: string;
}

/** One block unit is the card's short side divided by this. */
export const UNITS_ACROSS = 24;
export const SIDE_UNITS_ACROSS = 45;

export interface Params {
  format: Format;
  rowsTop: number;
  rowsBottom: number;
  focus: Focus; // this half's stripes start three units wide (the other: one)
  blockWidth: number; // units, widest edge block left in an open row
  floatSeed: number; // reshuffles only the floaters (0 = as the Block seed gives them)
  blockTravel: number; // unused: rows no longer nudge sideways (kept so old links still read)
  blockSeed: number;
  moveMin: number; // s, shortest block keyframe transition
  moveMax: number; // s, longest
  floatCount: number; // floating blocks spread over the open rows (0 = none)
  floatSize: number; // units, largest floating block (smallest is half)
  floatTravel: number; // px at 1x, largest floating-block sideways step
  floatMoveMin: number; // s, floating block keyframe spacing
  floatMoveMax: number;
  imageFloatCount: number; // floating blocks inside the photo: slices of it pushed sideways (0 = none)
  imageFloatSize: number; // units, largest image floater (smallest is half)
  imageFloatTravel: number; // px at 1x, how far the slice is pushed at most
  opening: number; // 0..100, how far the rows open
  vignette: number; // 0..100, how much the hole follows the falloff circle (0 = straight opening)
  falloffX: number; // falloff circle centre, fraction of W (0.5 = centred)
  falloffY: number; // fraction of H
  falloffR: number; // falloff circle radius, fraction of the short side
  faith: number; // 0..100, 100 = the hole follows the falloff, 0 = a random width per row and side
  irregularity: number; // 0..100, extra blocks per row and side
  shapeSeed: number;
  duration: number; // s, one row's open/close transition
  stagger: number; // s between row ranks
  staggerOrder: StaggerOrder;
  lockup: Lockup; // reveal: where the stage and the day sit on the open card (the closed card keeps stage + day)
  // Easing as After Effects keyframe influence (0..100): Out = the launch
  // key's outgoing influence, In = the landing key's incoming influence.
  // Rows: the closing plays the opening in reverse. Text: in and out both
  // play the curve forward (as in the AE master). 0 / 0 is linear.
  easeRowOut: number; // the rows opening (closing = the same move reversed)
  easeRowIn: number;
  easeTextOut: number; // a label block coming in, and going (same curve, forward)
  easeTextIn: number;
  easeTextExitOut: number; // a label block going out (its own curve: a slow build, a late peak, a quick finish)
  easeTextExitIn: number;
  easeDriftOut: number; // every key of the constant motion: stripe widths, drift, edge blocks, floaters
  easeDriftIn: number;
  typePush: number; // units: how much further the slices by the artist name open as it comes in
  barScroll: number; // units: thin-bar layout only, how far a bar scrolls on in one burst (0 = off)
  breath: number; // %: how much wider the stripes breathe at their widest (100 = twice as wide; 0 = the old width steps)
  slide: number; // px/s at 1080: the constant slide under the eased pattern moves (0 = moves land dead still)
  push: number; // %, how much further than the hole edge the pattern glides as a row opens
  holdClosed: number; // s
  holdOpen: number; // s
  colors: Colors;
  day: string;
  timeStart: string;
  timeEnd: string;
  title: string; // a big title line for posters that are not about an artist (Infos Pratiques, App TMB26)
  artist2: string; // second artist (B2B); empty = none
  info: string; // the small sentence block
  info2: string; // more sentence blocks, added with +
  info3: string;
  info4: string;
  layout: LayoutKind;
  stack: StackKey[]; // one-stage layouts: the order of the block rows in the centred stack
  free: Partial<Record<StackKey, number>>; // blocks dragged out of the stack: their centre as a fraction of H (always centred in x)
  groups: string; // free blocks snapped together: "info+info3;day+time", each group top to bottom; its members share one free value (the group's centre)
  stackY: number; // one-stage layouts: the stack's edge as a fraction of H (bottom edge, or top edge with stackAnchor top)
  stackAnchor: StackAnchor;
  infoSize: number; // px on the 540 px design: 12 = S (the sentence), 18 = M, 24 = L
  info2Size: number; // the extra info blocks: their own size, 0 = the first one's
  info3Size: number;
  info4Size: number;
  infoW: number; // the widest the block may be before its text wraps, as a fraction of the card's width; 0 = the default margin
  info2W: number;
  info3W: number;
  info4W: number;
  bgColor: BgColor; // the card's colour where there is no photo: one of the stripe colours or the blocks' yellow; "" = none
  preset: number; // the example last applied (1..4); 2..4 bring their own photo
  logo: LogoPos;
  logoColor: LogoColor;
  logoStyle: LogoStyle; // which Touquet lockup; "icon" is the TMB block
  iconPos: IconPos; // where the icon block sits
  blockColor: BlockColor; // the text blocks' fill: the design's yellow or one of the four strip colours
  loops: number; // how many loops the MP4 export holds (1, 2 or 4), for longer music
  unitPx: number; // the stripe unit in px at 1080 (45 in the reveal, 24 for the side blocks)
  stripPx: number; // block row: height of one strip row in px at 1080
  labelTime: number; // seconds one label block takes to come in
  labelOutTime: number; // seconds one label block takes to go out
  loopLen: number; // one-stage posters: the loop length in seconds (the stripes' motion cycle)
  artist: string;
  stage: string;
  labelY: number; // 0..1, top of the artist label group as a fraction of H (when labelPos is "")
  typeSize: TypeSize; // reveal: the open card's text size (small 80 %, normal as designed)
  safeZone: SafeZone; // 9:16 only: Instagram story safe zone for the logo and snapped text
  textMode: TextMode; // preset 4: title and info, or the artist lockup (time, name, stage or day)
  labelPos: LabelPos; // reveal: the artist group snapped to top, centre or bottom; "" = dragged to labelY
  fontFamily: string;
  imageZoom: number; // 1..
  imageX: number; // -1..1 (set by dragging the preview)
  imageY: number; // -1..1
}

/** AE influences (out, in) as a cubic-bezier: speed 0 at both keys. */
export function influenceBezier(out: number, inn: number): Bezier {
  return [clamp01(out / 100), 0, 1 - clamp01(inn / 100), 1];
}
/** Seconds one label block takes to open or close. */
export const LABEL_DURATION = 1.7;

export const DEFAULT_PARAMS: Params = {
  format: "4:5",
  rowsTop: 4,
  rowsBottom: 4,
  focus: "bottom",
  blockWidth: 2,
  floatSeed: 0,
  blockTravel: 4,
  blockSeed: 4,
  moveMin: 1.8,
  moveMax: 3.6,
  floatCount: 5,
  floatSize: 2,
  floatTravel: 100,
  floatMoveMin: 1,
  floatMoveMax: 2.5,
  imageFloatCount: 0,
  imageFloatSize: 2,
  imageFloatTravel: 100,
  opening: 100,
  vignette: 0,
  falloffX: 0.5,
  falloffY: 0.5,
  falloffR: 0.625,
  faith: 100,
  irregularity: 30,
  shapeSeed: 1,
  duration: 1.5,
  stagger: 0.15,
  staggerOrder: "center",
  lockup: "stage",
  easeRowOut: 75,
  easeRowIn: 90,
  easeTextOut: 78,
  easeTextIn: 82,
  easeTextExitOut: 100,
  easeTextExitIn: 39,
  easeDriftOut: 75,
  easeDriftIn: 75,
  push: 50,
  slide: 45,
  breath: 100,
  barScroll: 0,
  typePush: 13,
  holdClosed: 1.5,
  holdOpen: 3,
  colors: {
    topA: "#829FFF",
    topB: "#1625F8",
    bottomA: "#00504E",
    bottomB: "#00201F",
    labelBg: "#FFEFA4",
    labelText: "#000000",
  },
  day: "Thursday 28.08",
  timeStart: "20:00",
  timeEnd: "21:00",
  title: "",
  artist2: "",
  info: "",
  info2: "",
  info3: "",
  info4: "",
  layout: "reveal",
  stack: ["icon", "title", "day", "time", "artist", "stage", "info", "info2", "info3", "info4"],
  free: {},
  groups: "",
  stackY: (1350 - 103) / 1350,
  stackAnchor: "bottom",
  infoSize: INFO_SIZES.s,
  info2Size: 0,
  info3Size: 0,
  info4Size: 0,
  infoW: 0,
  info2W: 0,
  info3W: 0,
  info4W: 0,
  bgColor: "",
  preset: 1,
  logo: "off",
  logoColor: "black",
  logoStyle: "basic",
  iconPos: "inline",
  blockColor: "",
  loops: 1,
  unitPx: 45,
  stripPx: 36,
  labelTime: 1.7,
  labelOutTime: 1.1,
  loopLen: 4,
  artist: "Chris Stussy",
  stage: "Main Stage",
  labelY: 401 / 679,
  labelPos: "",
  textMode: "title",
  safeZone: "ig",
  typeSize: "n",
  fontFamily: "Avantt",
  imageZoom: 1,
  imageX: 0,
  imageY: 0,
};

/** The Touquet colourways, locked sets of four: top A, top B, bottom A,
 *  bottom B. The first 35 are the original selection (A), the rest the
 *  tonal and bold selection (B). The label stays #FFEFA4 with black text. */
export type Colorway = [string, string, string, string];
export const COLORWAYS: Colorway[] = [
  ["#829FFF", "#1625F8", "#00504E", "#00201F"], // A01
  ["#FDAA5B", "#A04B08", "#92C2F7", "#1625F8"], // A02
  ["#70FFDF", "#00E3ED", "#8D5DF3", "#3D06B7"], // A03
  ["#70FF97", "#00FA7D", "#8D5DF3", "#0906B7"], // A04
  ["#00E3ED", "#02A9E8", "#A60821", "#400902"], // A05
  ["#8D5DF3", "#5002DC", "#C67406", "#3C4002"], // A06
  ["#FF63A0", "#ED0025", "#0906B7", "#020B40"], // A07
  ["#5D52FA", "#0727D5", "#C602DC", "#6E047C"], // A08
  ["#90FF70", "#00FA02", "#F3705D", "#A60821"], // A09
  ["#BFF381", "#4AF502", "#879A0E", "#3C4002"], // A10
  ["#E88602", "#A04B08", "#7F83F6", "#0727D5"], // A11
  ["#F9FD5B", "#B8DC02", "#879A0E", "#3C4002"], // A12
  ["#F8DA7C", "#C67406", "#F3705D", "#7C3904"], // A13
  ["#5D52FA", "#3D06B7", "#70FFDF", "#07D562"], // A14
  ["#4AF502", "#3BBA06", "#02A9E8", "#04417C"], // A15
  ["#ED4084", "#A60821", "#92C2F7", "#0796D5"], // A16
  ["#FF63A0", "#ED0025", "#EC41F6", "#8102A3"], // A17
  ["#FDAA5B", "#E88602", "#A04B08", "#402202"], // A18
  ["#FF63F4", "#ED00A5", "#8D5DF3", "#0906B7"], // A19
  ["#F53A35", "#A60821", "#F792D5", "#E90062"], // A20
  ["#FDAA5B", "#A04B08", "#F99390", "#F53A35"], // A21
  ["#FF63A0", "#E90062", "#ED4084", "#7C0423"], // A22
  ["#EC41F6", "#8102A3", "#E292F7", "#EC41F6"], // A23
  ["#ED4084", "#A6086E", "#F792D5", "#ED4084"], // A24
  ["#F792D5", "#ED4084", "#0906B7", "#020B40"], // A25
  ["#E90062", "#A6086E", "#70FFDF", "#00E3ED"], // A26
  ["#ED4084", "#A6086E", "#387CF5", "#041F7C"], // A27
  ["#ED4084", "#A60821", "#BFF381", "#8FD507"], // A28
  ["#FDAA5B", "#E88602", "#3D06B7", "#250240"], // A29
  ["#FF63A0", "#ED0025", "#70FF97", "#06B72B"], // A30
  ["#90FF70", "#00FA02", "#A6086E", "#400227"], // A31
  ["#C602DC", "#8102A3", "#F8DA7C", "#E88602"], // A32
  ["#FDAA5B", "#E88602", "#00504E", "#70FFDF"], // A33
  ["#EC41F6", "#C602DC", "#879A0E", "#3C4002"], // A34
  ["#F53A35", "#A60821", "#92C2F7", "#1649F8"], // A35
  ["#1625F8", "#00FA7D", "#FF63A0", "#E90062"], // B01
  ["#E90062", "#FF63A0", "#C602DC", "#70FFDF"], // B02
  ["#00E3ED", "#02A9E8", "#FDAA5B", "#5002DC"], // B03
  ["#FF63F4", "#ED00A5", "#FDAA5B", "#E90062"], // B04
  ["#FF63F4", "#ED00A5", "#F9FD5B", "#ED0025"], // B05
  ["#FF63A0", "#E90062", "#FF63F4", "#5002DC"], // B06
  ["#ED0025", "#70FFDF", "#00E3ED", "#02A9E8"], // B07
  ["#5002DC", "#8D5DF3", "#5002DC", "#00E3ED"], // B08
  ["#E90062", "#FF63A0", "#C602DC", "#00FA02"], // B09
  ["#5002DC", "#8D5DF3", "#1649F8", "#4AF502"], // B10
  ["#ED00A5", "#FF63F4", "#E90062", "#70FFDF"], // B11
  ["#ED00A5", "#FF63F4", "#5002DC", "#00FA02"], // B12
  ["#FF63A0", "#E90062", "#70FFDF", "#ED0025"], // B13
  ["#1625F8", "#70FFDF", "#FF63F4", "#ED00A5"], // B14
  ["#00E3ED", "#02A9E8", "#70FFDF", "#E90062"], // B15
  ["#E90062", "#00FA7D", "#00E3ED", "#02A9E8"], // B16
  ["#FF63F4", "#ED00A5", "#70FFDF", "#1625F8"], // B17
  ["#F3705D", "#F99390", "#00FA7D", "#5002DC"], // B18
  ["#ED00A5", "#FF63F4", "#E90062", "#F9FD5B"], // B19
  ["#E90062", "#70FFDF", "#F3705D", "#F99390"], // B20
  ["#FF63A0", "#E90062", "#00E3ED", "#ED0025"], // B21
  ["#E90062", "#F9FD5B", "#00FA7D", "#70FFDF"], // B22
  ["#5002DC", "#8D5DF3", "#ED00A5", "#70FFDF"], // B23
  ["#FF63F4", "#ED00A5", "#F3705D", "#5002DC"], // B24
  ["#E90062", "#FDAA5B", "#8FD507", "#BFF381"], // B25
  ["#F3705D", "#F99390", "#FF63A0", "#5002DC"], // B26
  ["#5002DC", "#8D5DF3", "#ED0025", "#70FFDF"], // B27
  ["#C602DC", "#E292F7", "#E90062", "#70FFDF"], // B28
  ["#E90062", "#8FD507", "#ED0025", "#A60821"], // B29
  ["#ED00A5", "#FF63F4", "#5002DC", "#00FA7D"], // B30
  ["#FF63A0", "#E90062", "#F9FD5B", "#E90062"], // B31
  ["#1625F8", "#70FFDF", "#5002DC", "#8D5DF3"], // B32
];

/** Number of label blocks a one-stage layout shows (stack and free blocks). */
export function stackBlockCount(p: Params): number {
  let n = 0;
  for (const key of STACK_KEYS) {
    if (key === "title") n += wordsOf(p.title);
    else if (key === "day") n += wordsOf(p.day);
    else if (key === "time") n += timeLabel(p) ? 1 : 0;
    else if (key === "artist") n += wordsOf(p.artist) + (p.artist.trim() && p.artist2.trim() ? 1 + wordsOf(p.artist2) : 0);
    else if (key === "stage") n += wordsOf(p.stage);
    else if (key === "icon") n += iconInline(p) ? 1 : 0;
    else if (isInfoKey(key)) n += p[key].trim() ? 1 : 0;
  }
  return n;
}
export function isInfoKey(key: string): key is InfoKey {
  return (INFO_KEYS as readonly string[]).includes(key);
}
/** The icon block is on (Logo not off, Lockup = Icon). */
export function iconOn(p: Params): boolean {
  return p.logo !== "off" && p.logoStyle === "icon";
}
function iconInline(p: Params): boolean {
  return iconOn(p) && p.iconPos === "inline";
}

/** 1-based index of the colourway matching the stripe colours, or 0 when custom. */
export function colorwayIndex(c: Colors): number {
  const u = (h: string) => h.toUpperCase();
  const k = [u(c.topA), u(c.topB), u(c.bottomA), u(c.bottomB)].join();
  const i = COLORWAYS.findIndex((w) => w.join() === k);
  return i + 1;
}

/** The time block: "20:00 — 21:00" (one block), or whichever end is filled in. */
export function timeLabel(p: Pick<Params, "timeStart" | "timeEnd">): string {
  return [p.timeStart, p.timeEnd].map((s) => s.trim()).filter(Boolean).join(" \u2014 ");
}

/**
 * Label timing over several lines: the words of a line come in one stagger
 * apart, and each line starts LINE_STEP staggers after the line above starts
 * (not after its last word), so stacked lines don't trail each other.
 * Returns each block's timing slot (in staggers) and the slot count.
 */
const LINE_STEP = 1;
/**
 * Boxes coming in (the artist group at the start, stage + day at the end):
 * duration as a fraction of the text time, and how much earlier than the
 * moment the boxes before them are gone they may start (s).
 */
const LABEL_IN_D = 0.8;
const LABEL_IN_LEAD = 0.35;
function lineSlots(lens: number[]): { slots: number[]; n: number } {
  const slots: number[] = [];
  let start = -LINE_STEP;
  for (const len of lens) {
    if (len <= 0) continue;
    start += LINE_STEP;
    for (let i = 0; i < len; i++) slots.push(start + i);
  }
  return { slots, n: Math.max(1, ...slots.map((x) => x + 1)) };
}
/** The open card's line above the name: the time. */
function topLine(p: Params): string[] {
  const t = timeLabel(p);
  return t ? [t] : [];
}
/** The open card's line under the name: the stage, or the day. */
function belowKey(p: Params): "stage" | "day" {
  return p.lockup === "day" ? "day" : "stage";
}
const textLines = (text: string) => text.split(/\n/).map((l) => l.trim()).filter(Boolean);
/** The artist group's lines (icon, times, name lines, B2B lines, stage) as block counts. */
function artistLines(p: Params): number[] {
  const lens: number[] = [iconInline(p) ? 1 : 0, topLine(p).length];
  const a = textLines(p.artist);
  for (const l of a) lens.push(wordsOf(l));
  const a2 = a.length ? textLines(p.artist2) : [];
  a2.forEach((l, i) => lens.push(wordsOf(l) + (i === 0 ? 1 : 0)));
  lens.push(wordsOf(p[belowKey(p)]));
  return lens;
}

// ---------- deterministic randomness ----------

function hash(...nums: number[]): number {
  let h = 2166136261 >>> 0;
  for (const n of nums) {
    const x = Math.floor(n) | 0;
    h ^= x;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995) >>> 0;
    h ^= h >>> 15;
  }
  return h >>> 0;
}

/** Uniform [0,1) from a seed and any number of integer keys. */
export function rand(seed: number, ...keys: number[]): number {
  let t = (hash(seed, ...keys) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- easing ----------

export function bezierEase(b: Bezier): (x: number) => number {
  const [x1, y1, x2, y2] = b;
  const A = (a1: number, a2: number) => 1 - 3 * a2 + 3 * a1;
  const B = (a1: number, a2: number) => 3 * a2 - 6 * a1;
  const C = (a1: number) => 3 * a1;
  const calc = (t: number, a1: number, a2: number) =>
    ((A(a1, a2) * t + B(a1, a2)) * t + C(a1)) * t;
  const slope = (t: number, a1: number, a2: number) =>
    3 * A(a1, a2) * t * t + 2 * B(a1, a2) * t + C(a1);
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    if (x1 === y1 && x2 === y2) return x;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const s = slope(t, x1, x2);
      if (Math.abs(s) < 1e-6) break;
      t -= (calc(t, x1, x2) - x) / s;
    }
    if (!(t >= 0 && t <= 1) || Math.abs(calc(t, x1, x2) - x) > 1e-4) {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i++) {
        t = (lo + hi) / 2;
        if (calc(t, x1, x2) < x) lo = t;
        else hi = t;
      }
    }
    return calc(t, y1, y2);
  };
}

// ---------- scene model ----------

/** A keyframe; consecutive keyframes are joined by the drift easing (a row closing: the row easing, reversed). */
export interface Key {
  t: number;
  v: number;
  /** the move starting at this key is a row closing: the row curve, reversed */
  close?: boolean;
  /** the move starting at this key is a row opening's push: the push glide */
  push?: boolean;
}

export interface Floater {
  x0: number; // px at 1x, relative to the seam
  phase: number; // stripe phase inside the mask
  widthKeys: Key[]; // mask width, px at 1x (0 = despawned)
  shiftKeys: Key[]; // mask position drift, px at 1x
  stripeKeys: Key[]; // stripe multiplier chain (1..3) inside the mask
  stripeShift: Key[]; // stripe drift inside the mask, px at 1x
}

export interface RowSpec {
  index: number;
  half: Focus;
  y0: number;
  y1: number;
  rank: number;
  delay: number; // opening delay (s)
  closeDelay: number; // closing delay (s), mirrored so outer rows close first
  phase: number; // 0..2 stripe widths
  m0: number; // stripe multiplier at the start of the opening
  anchor: number; // x (px at 1x) the pattern scales about; off-centre on purpose
  slideDir: number; // -1 or 1: the side the row's constant slide runs to
  breathPhase: number; // 0..1, where in the loop this row's stripes start growing (quarter steps)
  barDir: number; // -1 or 1: thin-bar scroll direction, alternating from bar to bar
  slideGate: number[] | null; // reveal: cumulative share of the constant slide over the loop (it rests while the pattern is pushed)
  vigL: number; // 0..1 hole width factor per side from the falloff and faith
  vigR: number;
  remL: number; // units, blocks left standing at the edge when fully open (static part)
  remR: number;
  edgeL: Key[]; // units, extra edge block width chain (never still)
  edgeR: Key[];
  widthKeys: Key[]; // stripe multiplier chain over [openAt, openAt + total]
  shiftKeys: Key[]; // sideways drift (px at 1x) over [0, total]
  floaters: Floater[];
  imageFloaters: Floater[]; // the same kind of block, but a slice of the photo pushed sideways (stripeShift = the push)
}

export interface Timeline {
  tOpen: number;
  tOpenEnd: number;
  tClose: number;
  tCloseEnd: number;
  total: number;
  span: number;
}

export interface LabelClock {
  openAt: number;
  openD: number;
  openStagger: number; // s between blocks on the way in
  closeAt: number;
  closeD: number;
  closeStagger: number; // s between blocks on the way out (compressed to fit)
}

export interface Scene {
  W: number;
  H: number;
  S: number; // short side
  unit: number; // px at 1x
  rows: RowSpec[];
  tl: Timeline;
  layout: LayoutKind;
  seam: LabelClock; // stage + day on the closed card (clock = time hidden)
  artist: LabelClock; // times + artist + stage on the open card (clock = time shown)
  rowEase: (x: number) => number;
  textEase: (x: number) => number;
  textExitEase: (x: number) => number;
  driftEase: (x: number) => number;
  slide: number; // px/s at 1x: the constant slide under the eased pattern moves
  breath: number; // 0..: how much wider the stripes grow at their widest (1 = twice as wide)
  barScroll: number; // px at 1x: thin bars only, how far a bar scrolls on in one burst (0 = off)
  barSlide: number; // px/s at 1x: thin bars with scroll on, the slow slide in opposite directions
  typePush: number; // px at 1x: how much further the slices by the artist name open as it comes in
  typeY: number; // px at 1x: the artist group's centre height
  nameBlocks: { first: number; count: number }; // the artist name's blocks within the artist group
  seamSlots: { slots: number[]; n: number }; // stage + day blocks' timing slots on the seam
  artistSlots: { slots: number[]; n: number }; // the artist group blocks' timing slots
  keyframes: { start: number; end: number } | null; // the resolved state: everything in, nothing leaving yet (reveal only)
}

const clampInt = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.round(v) || lo));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** One step up or down inside [lo, hi] (never two steps in one move). */
function stepWithin(cur: number, lo: number, hi: number, r: number): number {
  const options = [cur - 1, cur + 1].filter((v) => v >= lo && v <= hi);
  if (!options.length) return cur;
  return options[Math.min(options.length - 1, Math.floor(r * options.length))];
}

/** Next value one step away from `cur`, avoiding `avoid` when possible. */
function nextValue(cur: number, avoid: number, lo: number, hi: number, r: number): number {
  const options = [cur - 1, cur + 1].filter((m) => m >= lo && m <= hi);
  const preferred = options.filter((m) => m !== avoid);
  const pool = preferred.length ? preferred : options;
  if (!pool.length) return cur;
  return pool[Math.min(pool.length - 1, Math.floor(r * pool.length))];
}

/**
 * Random durations in [min, max] that fill `span` exactly (scaled to fit).
 * Returns the cumulative keyframe times after `start`, excluding the end.
 */
function fillSpan(
  start: number,
  span: number,
  min: number,
  max: number,
  r: (i: number) => number,
): number[] {
  if (span <= 0) return [];
  const durs: number[] = [];
  let acc = 0;
  let i = 0;
  while (acc < span && i < 400) {
    const d = min + r(i) * (max - min);
    durs.push(d);
    acc += d;
    i++;
  }
  const k = span / acc;
  const times: number[] = [];
  let t = start;
  for (let j = 0; j < durs.length - 1; j++) {
    t += durs[j] * k;
    times.push(t);
  }
  return times;
}

/** Seamless sideways drift chain over [0, T]: steps of travelMin..travelMax, bounded. */
function driftChain(
  T: number,
  moveMin: number,
  moveMax: number,
  travelMin: number,
  travelMax: number,
  r: (i: number) => number,
): Key[] {
  const keys: Key[] = [{ t: 0, v: 0 }];
  if (travelMax > 0) {
    const times = fillSpan(0, T, moveMin, moveMax, (i) => r(1000 + i));
    let v = 0;
    times.forEach((t, i) => {
      let delta = travelMin + r(2000 + i) * (travelMax - travelMin);
      if (r(3000 + i) < 0.5) delta = -delta;
      if (Math.abs(v + delta) > travelMax) delta = -delta;
      v += delta;
      keys.push({ t, v });
    });
  }
  keys.push({ t: T, v: 0 });
  return keys;
}

/** Seamless integer chain over [0, T] stepping +-1 inside [lo, hi], never resting. */
function intChain(
  T: number,
  lo: number,
  hi: number,
  moveMin: number,
  moveMax: number,
  r: (i: number) => number,
): Key[] {
  const start = lo + Math.floor(r(0) * (hi - lo + 1));
  const keys: Key[] = [{ t: 0, v: start }];
  if (hi > lo) {
    const times = fillSpan(0, T, moveMin, moveMax, (i) => r(1 + i));
    let v = start;
    times.forEach((t, i) => {
      v = stepWithin(v, lo, hi, r(500 + i));
      keys.push({ t, v });
    });
    // never rest on the loop value right before wrapping back to it
    if (keys.length > 1 && keys[keys.length - 1].v === start) {
      keys[keys.length - 1].v = stepWithin(start, lo, hi, r(999));
    }
  }
  keys.push({ t: T, v: start });
  return keys;
}

export function buildScene(p: Params): Scene {
  const [W, H] = FORMATS[p.format];
  const S = Math.min(W, H);
  const layout = p.layout;
  const oneStage = layout !== "reveal";
  // Side blocks use the design's 24 px unit (at 1080); the others 45 px.
  const unit = (Math.max(6, p.unitPx) / 1080) * S;
  // Block row: thin strip rows at the top and bottom edges, as many as the
  // row sliders say (none at all for "no blocks"), 36 px each at 1080,
  // alternating top colours / bottom colours from the edge inwards: the
  // design's strip is two rows, top colours over bottom colours.
  const stripH = (Math.max(6, p.stripPx) / 1080) * S;
  const strips = layout === "row";
  const nTop = layout === "none" ? 0 : strips ? clampInt(p.rowsTop, 0, 8) : clampInt(p.rowsTop, 1, 24);
  const nBot = layout === "none" ? 0 : strips ? clampInt(p.rowsBottom, 0, 8) : clampInt(p.rowsBottom, 1, 24);
  const n = nTop + nBot;
  const rows: RowSpec[] = [];
  for (let i = 0; i < n; i++) {
    let half: Focus = i < nTop ? "top" : "bottom";
    let y0: number;
    let y1: number;
    if (strips) {
      // rows alternate (top colours, then bottom colours) from each edge
      const atTop = i < nTop;
      const j = atTop ? i : i - nTop;
      half = j % 2 === 0 ? "top" : "bottom";
      y0 = atTop ? j * stripH : H - (nBot - j) * stripH;
      y1 = y0 + stripH;
    } else {
      y0 = half === "top" ? (H / 2) * (i / nTop) : H / 2 + (H / 2) * ((i - nTop) / nBot);
      y1 = half === "top" ? (H / 2) * ((i + 1) / nTop) : H / 2 + (H / 2) * ((i - nTop + 1) / nBot);
    }
    let rank: number;
    if (p.staggerOrder === "center") rank = half === "top" ? nTop - 1 - i : i - nTop;
    else if (p.staggerOrder === "top") rank = i;
    else rank = n - 1 - i;
    rows.push({
      index: i,
      half,
      y0,
      y1,
      rank,
      delay: 0,
      closeDelay: 0,
      phase: 0,
      m0: 1,
      anchor: 0,
      slideDir: 1,
      breathPhase: 0,
      barDir: 1,
      slideGate: null,
      vigL: 1,
      vigR: 1,
      remL: 0,
      remR: 0,
      edgeL: [],
      edgeR: [],
      widthKeys: [],
      shiftKeys: [],
      floaters: [],
      imageFloaters: [],
    });
  }
  const maxRank = rows.reduce((m, r) => Math.max(m, r.rank), 0);
  const span = p.stagger * maxRank;
  const labelD = Math.max(0.1, p.labelTime); // a block coming in
  const labelOutD = Math.max(0.1, p.labelOutTime); // a block going out (quicker, as in the AE master)
  const labelStagger = p.stagger;
  const groupSpan = (blocks: number, d = labelD) => (Math.max(1, blocks) - 1) * labelStagger + d;
  if (oneStage) {
    // One stage: the stripes move for the whole loop (rows held closed for
    // the block row, open for the side blocks).
    // The label blocks are simply there, static, for the whole loop; the
    // loop is the stripes' motion cycle, Loop length long.
    const total = Math.max(0.5, p.loopLen);
    const tl: Timeline = { tOpen: 0, tOpenEnd: 0, tClose: total, tCloseEnd: total, total, span: 0 };
    const clock: LabelClock = { openAt: -1e9, openD: labelD, openStagger: 0, closeAt: Infinity, closeD: labelD, closeStagger: 0 };
    for (const r of rows) {
      r.delay = 0;
      r.closeDelay = -Math.min(p.duration, total / 2); // the stripe chain's return move lands exactly on the loop point
      r.m0 = 1;
    }
    return finishScene(p, W, H, S, unit, rows, nTop, tl, clock, clock, layout);
  }
  const tOpen = p.holdClosed;
  const tOpenEnd = tOpen + p.duration + span;
  const tClose = tOpenEnd + p.holdOpen;
  const tCloseEnd = tClose + p.duration + span;
  // Label clocks, all on the soft label easing with one block length and
  // one block stagger (the artist group's opening is the model for every
  // label move). Seam blocks (stage + day) fold out one after another as
  // the rows start opening and fold back in, in reverse order, once the
  // rows are closed and the artist group is gone; the loop ends when the
  // last seam block has landed. The artist group starts a beat after the
  // bottom row and closes with it.
  const bottomRow = rows[n - 1];
  const bottomDelay = p.stagger * bottomRow.rank;
  const bottomCloseDelay = span - bottomDelay;
  // in slots: blocks on one line a stagger apart, lines a stagger apart
  const seamBlocks = lineSlots([wordsOf(p.stage), wordsOf(p.day)]).n;
  const artistBlocks = lineSlots(artistLines(p)).n;
  const seamDelay = Math.min(p.stagger * rows[nTop - 1].rank, p.stagger * (rows[nTop]?.rank ?? Infinity));
  const seamOpenAt = tOpen + seamDelay;
  // One pace for every label move: 1 s per block and one row stagger
  // between blocks. Nothing speeds up to avoid overlap:
  // the artist group waits until the seam blocks are gone, and the seam
  // blocks come back once the artist group is gone.
  // the seam clock runs the other way round: its "open" is the blocks
  // going out, its "close" them coming back in
  // the boxes coming in play a little quicker (LABEL_IN_D of the text time)
  // and start LABEL_IN_LEAD early, while the boxes before them are landing
  const labelInD = labelD * LABEL_IN_D;
  const artistOpenAt = Math.max(tOpen + bottomDelay + 1.5 * p.stagger, seamOpenAt + groupSpan(seamBlocks, labelOutD) + 0.05 - LABEL_IN_LEAD);
  const artist: LabelClock = {
    openAt: artistOpenAt,
    openD: labelInD,
    openStagger: labelStagger,
    closeAt: tClose + bottomCloseDelay,
    closeD: labelOutD,
    closeStagger: labelStagger,
  };
  const artistGone = artist.closeAt + groupSpan(artistBlocks, labelOutD);
  // the stage and day come back in the same way, starting as the rows are
  // still landing (LABEL_IN_LEAD before the last row is closed)
  const seamInD = labelInD;
  const seam: LabelClock = {
    openAt: seamOpenAt,
    openD: labelOutD,
    openStagger: labelStagger,
    closeAt: Math.max(tCloseEnd - LABEL_IN_LEAD, artistGone + 0.05),
    closeD: seamInD,
    closeStagger: labelStagger,
  };
  // the loop is rounded up to whole 6 s scaling cycles (a stripe move every
  // 3 s) with a short rest at the end, closed with the seam blocks in, when
  // that rest stays under 2 s
  const raw = seam.closeAt + groupSpan(seamBlocks, seamInD);
  const whole = Math.ceil(raw / 6 - 1e-9) * 6;
  const total = whole - raw <= 2.5 ? whole : raw;
  const tl: Timeline = { tOpen, tOpenEnd, tClose, tCloseEnd, total, span };
  return finishScene(p, W, H, S, unit, rows, nTop, tl, seam, artist, layout);
}

/** The part of the scene build shared by every layout: row shapes, chains and floaters. */
function finishScene(
  p: Params,
  W: number,
  H: number,
  S: number,
  unit: number,
  rows: RowSpec[],
  nTop: number,
  tl: Timeline,
  seam: LabelClock,
  artist: LabelClock,
  layout: LayoutKind,
): Scene {
  const n = rows.length;
  const T = tl.total;
  const tOpen = tl.tOpen;
  const tClose = tl.tClose;

  const moveMin = Math.max(0.2, Math.min(p.moveMin, p.moveMax));
  const moveMax = Math.max(moveMin, p.moveMax);
  const edgeHi = clampInt(p.blockWidth, 0, 12);
  const edgeLo = Math.max(0, edgeHi - 2);

  const open = clamp01(p.opening / 100);
  const irr = clamp01(p.irregularity / 100);
  const vig = clamp01(p.vignette / 100);
  // Opening shape: every row opens to the same width (minus the edge
  // blocks), the irregularity adds whole blocks, more towards the outer
  // rows (a hill peaking at the seam) and seeded per row and side.
  const baseUnits = Math.round(((1 - open) * (W / 2)) / unit);
  for (const r of rows) {
    const k = r.index;
    if (layout === "reveal") {
      r.delay = p.stagger * r.rank;
      r.closeDelay = tl.span - r.delay;
      r.m0 = r.half === p.focus ? 3 : 1;
    }
    // Stripe phase: stratified so neighbouring rows don't form a staircase.
    r.phase = ((((k * 0.618) % 1) + rand(p.blockSeed, k, 1) * 0.6) % 1) * 2;
    const yc = (r.y0 + r.y1) / 2;
    const hill = Math.abs(yc - H / 2) / (H / 2);
    const sides: ("remL" | "remR")[] = ["remL", "remR"];
    sides.forEach((side, si) => {
      const noise = rand(p.shapeSeed, k, 10 + si);
      r[side] = baseUnits + Math.round(irr * 4 * (0.5 * hill + 0.5 * noise));
    });
  }
  // The hole never widens again as it moves away from the seam.
  for (let i = nTop - 2; i >= 0; i--) {
    rows[i].remL = Math.max(rows[i].remL, rows[i + 1].remL);
    rows[i].remR = Math.max(rows[i].remR, rows[i + 1].remR);
  }
  for (let i = nTop + 1; i < n; i++) {
    rows[i].remL = Math.max(rows[i].remL, rows[i - 1].remL);
    rows[i].remR = Math.max(rows[i].remR, rows[i - 1].remR);
  }
  // Falloff: a circle (centre, radius) the hole follows at Vignette 100,
  // each row's width scaled down to the circle's chord at that row. Faith
  // mixes that with a random width per row and side (0 = complete chaos).
  const fcx = p.falloffX * W;
  const fcy = p.falloffY * H;
  const fR = Math.max(1, p.falloffR * S);
  const faith = clamp01(p.faith / 100);
  for (const r of rows) {
    const yc = (r.y0 + r.y1) / 2;
    const hw = Math.sqrt(Math.max(0, fR * fR - (yc - fcy) * (yc - fcy)));
    const caps = { L: Math.max(0, hw - (fcx - W / 2)), R: Math.max(0, hw + (fcx - W / 2)) };
    (["L", "R"] as const).forEach((side, si) => {
      const holeStatic = Math.max(1, W / 2 - (side === "L" ? r.remL : r.remR) * unit);
      const follow = 1 - vig * (1 - Math.min(1, caps[side] / holeStatic));
      const chaos = 0.1 + 0.9 * rand(p.shapeSeed, r.index, 20 + si);
      r[side === "L" ? "vigL" : "vigR"] = faith * follow + (1 - faith) * chaos;
    });
  }

  // Block motion. In the one-stage layouts every block edge is a continuous
  // curve: the pattern drifts sideways while its stripe width changes,
  // scaling about a point that is not the seam, and no edge ever sits still.
  // In the reveal the pattern rests while the card is open (see below). The edge blocks left
  // standing in an open row grow and shrink on their own chain too.
  const bars = layout === "row" && p.barScroll > 0;
  for (const r of rows) {
    const k = r.index;
    const rr = (key: number) => rand(p.blockSeed, k, key);
    const openAt = tOpen + r.delay;
    const closeAt = tClose + r.closeDelay;
    r.anchor = W * (0.3 + 0.4 * rr(7));
    r.slideDir = rr(9) < 0.5 ? -1 : 1;
    r.barDir = (k % 2 === 0 ? 1 : -1) * (rand(p.blockSeed, 0, 9) < 0.5 ? -1 : 1);
    // stripe breathing: quarter-loop offsets, never the same as the row above
    let q = Math.floor(rr(11) * 4) % 4;
    const prev = k > 0 ? rows[k - 1].breathPhase * 4 : -1;
    if (q === prev) q = (q + 1 + Math.floor(rr(12) * 3)) % 4;
    r.breathPhase = q / 4;
    if (bars) {
      // the thin bars: scaling about the middle (no sideways sweep against
      // the slide), and each bar 0.4 loop after the one before: always one
      // zoomed in while the other is zoomed out (as in the AE bars), landing
      // a beat apart rather than at the same moment
      r.anchor = W / 2;
      r.breathPhase = (Math.floor(rand(p.blockSeed, 0, 11) * 4) / 4 + 0.4 * k) % 1;
    }

    if (layout === "reveal") {
      // As in the AE master the pattern rests while the card is open: the
      // stripes widen once on the opening push and hold, narrow again on
      // the closing push, and only drift sideways while the card is closed.
      const d = pushSpan(p.duration, openAt, closeAt, T);
      const wide = nextValue(r.m0, r.m0, 1, 3, rr(3));
      const settled = closeAt + d;
      r.widthKeys = [
        { t: openAt, v: r.m0, push: true },
        { t: openAt + d, v: wide },
        { t: closeAt, v: wide, push: true },
        { t: settled, v: r.m0 },
        { t: openAt + T, v: r.m0 },
      ];
      // no sideways nudges: the stripe scaling carries the motion
      r.shiftKeys = [{ t: 0, v: 0 }, { t: T, v: 0 }];
      r.slideGate = slideGate(T, openAt, closeAt, d, closeSpan(p.duration, d));
      r.edgeL = intChain(T, edgeLo, edgeHi, moveMin, moveMax, (i) => rr(7000 + i));
      r.edgeR = intChain(T, edgeLo, edgeHi, moveMin, moveMax, (i) => rr(8000 + i));
      continue;
    }
    const keys: Key[] = [{ t: openAt, v: r.m0 }];
    let v = r.m0;
    const openSpan = closeAt - openAt;
    let t = openAt + Math.min(moveMin + rr(100) * (moveMax - moveMin), openSpan * 0.6);
    v = stepWithin(v, 1, 3, rr(3));
    keys.push({ t, v });
    const times = fillSpan(t, closeAt - t, moveMin, moveMax, (i) => rr(110 + i));
    times.forEach((tk, i) => {
      v = stepWithin(v, 1, 3, rr(130 + i));
      keys.push({ t: tk, v });
    });
    // the value reached when the closing starts is never the loop value,
    // so the closing transition is a real move
    v = nextValue(v, r.m0, 1, 3, rr(150));
    keys.push({ t: closeAt, v });
    // back to the closed width with the closing, then hold it (the drift
    // keeps the closed card moving) until the next opening
    keys.push({ t: Math.min(closeAt + p.duration, openAt + T), v: r.m0 });
    keys.push({ t: openAt + T, v: r.m0 });
    r.widthKeys = keys;
    // no sideways nudges: the stripe scaling carries the motion
    r.shiftKeys = [{ t: 0, v: 0 }, { t: T, v: 0 }];
    r.edgeL = intChain(T, edgeLo, edgeHi, moveMin, moveMax, (i) => rr(7000 + i));
    r.edgeR = intChain(T, edgeLo, edgeHi, moveMin, moveMax, (i) => rr(8000 + i));
  }

  // Floating blocks: masks inside the hole showing their own stripe
  // pattern (changing colour like the rows), growing, shrinking to nothing
  // and back (spawn / despawn), and drifting on their own ranges. The count
  // is spread over the rows, innermost first. Image floaters are built the
  // same way (own count, size and travel, own seeds) and show a slice of the
  // photo pushed sideways instead of stripes.
  const makeFloaters = (count: number, sizeUnits: number, travel: number, seedBase: number, into: (r: RowSpec) => Floater[]) => {
    if (count <= 0) return;
    const fmax = Math.max(0.2, sizeUnits) * unit;
    const fmin = fmax / 2;
    const fMoveMin = Math.max(0.2, Math.min(p.floatMoveMin, p.floatMoveMax));
    const fMoveMax = Math.max(fMoveMin, p.floatMoveMax);
    const fTravelMax = Math.max(0, travel);
    const fTravelMin = fTravelMax / 2;
    const order = [...rows].sort((a, b) => {
      const da = Math.abs((a.y0 + a.y1) / 2 - H / 2);
      const db = Math.abs((b.y0 + b.y1) / 2 - H / 2);
      return da - db || a.index - b.index;
    });
    const hosts = order.filter((r) => Math.min(W / 2 - r.remL * unit, W / 2 - r.remR * unit) > unit);
    for (let j = 0; j < count && hosts.length; j++) {
      const r = hosts[j % hosts.length];
      const k = r.index;
      const reach = Math.min(W / 2 - r.remL * unit, W / 2 - r.remR * unit);
      // Floaters seed 0 = the floaters the Block seed gives; any other value reshuffles only the floaters
      const fr = (key: number) => rand(p.blockSeed + Math.round(p.floatSeed || 0) * 7919, k, seedBase + j * 100 + key);
      const x0 = -reach * 0.8 + reach * 1.6 * fr(1);
      const size = (i: number) => (fr(40 + i) < 0.35 ? 0 : fmin + fr(41 + i * 7) * (fmax - fmin));
      const wk: Key[] = [{ t: 0, v: size(0) }];
      const wtimes = fillSpan(0, T, fMoveMin, fMoveMax, (i) => fr(10 + i));
      wtimes.forEach((tk, i) => wk.push({ t: tk, v: size(i + 1) }));
      wk.push({ t: T, v: wk[0].v });
      const sk: Key[] = [{ t: 0, v: 1 + Math.floor(fr(3) * 3) }];
      let sv = sk[0].v;
      const stimes = fillSpan(0, T, fMoveMin, fMoveMax, (i) => fr(80 + i));
      stimes.forEach((tk, i) => {
        sv = stepWithin(sv, 1, 3, fr(90 + i));
        sk.push({ t: tk, v: sv });
      });
      sk.push({ t: T, v: sk[0].v });
      into(r).push({
        x0,
        phase: fr(4) * 2,
        widthKeys: wk,
        shiftKeys: driftChain(T, fMoveMin, fMoveMax, fTravelMin, fTravelMax, (i) => fr(60 + i)),
        stripeKeys: sk,
        stripeShift: driftChain(T, fMoveMin, fMoveMax, fTravelMin * 0.5, fTravelMax * 0.5, (i) => fr(70 + i)),
      });
    }
  };
  makeFloaters(clampInt(p.floatCount, 0, 60), p.floatSize, p.floatTravel, 5000, (r) => r.floaters);
  makeFloaters(clampInt(p.imageFloatCount, 0, 60), p.imageFloatSize, p.imageFloatTravel, 6000, (r) => r.imageFloaters);

  let keyframes: Scene["keyframes"] = null;
  if (layout === "reveal") {
    // the artist group is fully in once its last block has slid in; the
    // state holds until the first row or label starts leaving
    const artistBlocks = lineSlots(artistLines(p)).n;
    const start = Math.max(tl.tOpenEnd, artist.openAt + (Math.max(1, artistBlocks) - 1) * artist.openStagger + artist.openD);
    const end = Math.min(tl.tClose, artist.closeAt);
    if (end > start) keyframes = { start, end };
  }
  return {
    W, H, S, unit, rows, tl, layout, seam, artist,
    rowEase: influenceEase(p.easeRowOut, p.easeRowIn),
    textEase: influenceEase(p.easeTextOut, p.easeTextIn),
    textExitEase: influenceEase(p.easeTextExitOut, p.easeTextExitIn),
    driftEase: influenceEase(p.easeDriftOut, p.easeDriftIn),
    slide: (Math.max(0, p.slide) / 1080) * S,
    breath: Math.max(0, p.breath) / 100,
    barScroll: layout === "row" ? Math.max(0, p.barScroll) * unit : 0,
    barSlide: (30 / 1080) * S,
    typePush: Math.max(0, p.typePush) * unit,
    typeY: clamp01(p.labelY) * H + 0.1 * S,
    seamSlots: lineSlots([wordsOf(p.stage), wordsOf(p.day)]),
    artistSlots: lineSlots(artistLines(p)),
    nameBlocks: {
      first: (iconInline(p) ? 1 : 0) + topLine(p).length,
      count: wordsOf(p.artist),
    },
    keyframes,
  };
}

/**
 * Eased 0..1 for a time fraction. Long-tailed curves spend their last frames
 * on sub-pixel motion, so an end that lands at speed 0 snaps; an end with
 * influence 0 keeps its speed and never snaps (0 / 0 is truly linear).
 */
export function influenceEase(out: number, inn: number): (x: number) => number {
  const curve = bezierEase(influenceBezier(out, inn));
  const snapStart = out > 0 ? 0.004 : 0;
  const snapEnd = inn > 0 ? 0.996 : 1;
  return (u: number) => {
    if (u <= snapStart) return 0;
    if (u >= snapEnd) return 1;
    return clamp01(curve(u));
  };
}

/**
 * A move in, a hold, a move back out. `mirror`: the way out is the way in
 * played in reverse (the rows); otherwise the way out plays the same curve
 * forward (the label blocks, as in the AE master). `entranceFirst` false: the
 * first move is the exit (the seam blocks, visible while the progress is 0).
 */
function segmentProgress(
  t: number,
  openAt: number,
  openD: number,
  closeAt: number,
  closeD: number,
  curve: (x: number) => number,
  entranceFirst = true,
  mirror = true,
  exitCurve: (x: number) => number = curve, // the way out's own curve (unmirrored moves only)
): number {
  const ease = (u: number, entrance: boolean) => (entrance ? curve(u) : mirror ? 1 - curve(1 - u) : exitCurve(u));
  if (t < openAt) return 0;
  if (t < openAt + openD) return ease((t - openAt) / openD, entranceFirst);
  if (t < closeAt) return 1;
  if (t < closeAt + closeD) return 1 - ease((t - closeAt) / closeD, !entranceFirst);
  return 0;
}

/** 0..1 for block g of a label group of n blocks: in one after another, out in reverse. */
function blockProgress(scene: Scene, c: LabelClock, g: number, n: number, t: number, entranceFirst = true): number {
  return segmentProgress(
    t,
    c.openAt + g * c.openStagger,
    c.openD,
    c.closeAt + (n - 1 - g) * c.closeStagger,
    c.closeD,
    scene.textEase,
    entranceFirst,
    false,
    scene.textExitEase,
  );
}

/** Row opening progress 0..1 at time t (seconds into the loop). */
export function rowProgress(scene: Scene, p: Params, r: RowSpec, t: number): number {
  if (scene.layout === "side" || scene.layout === "full") return 1;
  if (scene.layout !== "reveal") return 0;
  return segmentProgress(
    t,
    scene.tl.tOpen + r.delay,
    p.duration,
    scene.tl.tClose + r.closeDelay,
    p.duration,
    scene.rowEase,
  );
}

/**
 * The pattern's push: as a row opens, each half of the pattern rides its
 * hole edge outward on its own longer, softer glide (twice the opening, long
 * tail), carrying `push` % further than the edge before it settles. The
 * closing pushes it back the same way: it starts with the bars and keeps
 * easing in after they land (the glide played forward, not reversed).
 * Returns the factor on the hole width.
 */
const PUSH_EASE = influenceEase(45, 95);
const PUSH_CLOSE_EASE = influenceEase(45, 80);
/** How far ahead of the name boxes (s) the pattern reacts to them. */
const TYPE_PUSH_LEAD = 0.2;
/** The pattern reactions play their boxes' motion this many times slower (where there is room). */
const REACT_STRETCH = 1;
/** The pattern reactions follow their boxes smoothed over this window (s): a little more time, a gentler peak. */
const TYPE_PUSH_SMOOTH = 0.7;
/** A box progress averaged around t (triangular weights), so the reaction takes a little longer and moves more smoothly. */
function smoothed(fn: (t: number) => number, t: number): number {
  const N = 8;
  let sum = 0;
  let wsum = 0;
  for (let i = -N; i <= N; i++) {
    const w = N + 1 - Math.abs(i);
    sum += w * fn(t + (i / N) * (TYPE_PUSH_SMOOTH / 2));
    wsum += w;
  }
  return sum / wsum;
}
const BREATH_EASE = influenceEase(85, 85);
const BAR_EASE = influenceEase(75, 75);
/** Where a thin bar's burst is centred, as a loop fraction after its scaling move's end (negative: during its landing). */
const BURST_AFTER = -0.03;

/**
 * The closing glide: shorter than the opening one and with a less drawn-out
 * landing, so the pattern settles with the rows, before the stage and day
 * boxes come back in.
 */
function closeSpan(duration: number, d: number): number {
  return Math.min(d, 1.25 * duration);
}

/** The push glide's length: twice the opening, never longer than the open or the closed time. */
function pushSpan(duration: number, openAt: number, closeAt: number, T: number): number {
  const room = Math.min(closeAt - openAt, T - (closeAt - openAt)) - 0.02;
  return Math.max(0.05, Math.min(2 * duration, room));
}
export function rowPush(scene: Scene, p: Params, r: RowSpec, t: number): number {
  if (scene.layout === "side" || scene.layout === "full") return 1;
  if (scene.layout !== "reveal") return 0;
  const T = scene.tl.total;
  const openAt = scene.tl.tOpen + r.delay;
  const closeAt = scene.tl.tClose + r.closeDelay;
  const d = pushSpan(p.duration, openAt, closeAt, T);
  const gain = 1 + Math.max(0, p.push) / 100;
  // the closing glide may run on past the loop point: it continues at the start
  const tt = t < openAt ? t + T : t;
  return gain * segmentProgress(tt, openAt, d, closeAt, closeSpan(p.duration, d), PUSH_EASE, true, false, PUSH_CLOSE_EASE);
}

/** Evaluate a keyframe chain that covers one loop starting at keys[0].t. */
export function evalChain(scene: Scene, keys: Key[], t: number): number {
  if (keys.length < 2) return keys[0]?.v ?? 0;
  const t0 = keys[0].t;
  const period = keys[keys.length - 1].t - t0;
  const tt = period > 0 ? t0 + ((((t - t0) % period) + period) % period) : t0;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (tt >= a.t && tt < b.t) {
      if (b.v === a.v) return a.v;
      const u = (tt - a.t) / (b.t - a.t);
      // a row's closing width change rides the hole: the row curve reversed
      const k = a.close ? 1 - scene.rowEase(1 - u) : a.push ? PUSH_EASE(u) : scene.driftEase(u);
      return a.v + (b.v - a.v) * k;
    }
  }
  return keys[keys.length - 1].v;
}

/** Stripe width multiplier (1..3, fractional while moving) at time t. */
/** One scaling move as a fraction of the loop. */
function breathSpan(scene: Scene): number {
  return breathCycles(scene) > 1 ? 0.5 : 0.4;
}
/** Grow-and-shrink cycles per loop: about one every 6 s (a move every ~3 s), or one per loop when FAST_SCALING is off for the layout. */
const FAST_SCALING = { reveal: true, side: true, full: true, row: true, page: true, none: false } as Record<LayoutKind, boolean>;
function breathCycles(scene: Scene): number {
  const T = scene.tl.total;
  if (!FAST_SCALING[scene.layout]) return 1;
  // a scaling move about every 3 s (a grow-and-shrink cycle every ~6 s)
  return Math.max(1, Math.round(T / 6));
}

export function rowMultiplier(scene: Scene, r: RowSpec, t: number): number {
  if (scene.breath <= 0) return evalChain(scene, r.widthKeys, t);
  // Stripe breathing, as in the pattern masters: every row's stripes grow to
  // (1 + breath) times their width and back once per loop on long soft
  // S-curves (influence 85 / 85, 40 % of the loop each, 30 % for the thin
  // bars, holds between),
  // the rows a quarter or half loop apart, so the slices scale out of step.
  const T = scene.tl.total;
  const lo = r.m0 >= 3 ? 1.5 : 1;
  if (T <= 0) return lo;
  // the stripes scale every 2 s, as in the AE masters (back-to-back moves,
  // a whole number of cycles per loop)
  const cycles = breathCycles(scene);
  const u = ((((t / T) * cycles + r.breathPhase) % 1) + 1) % 1;
  const a = breathSpan(scene);
  let k: number;
  if (u < a) k = BREATH_EASE(u / a);
  else if (u < 0.5) k = 1;
  else if (u < 0.5 + a) k = 1 - BREATH_EASE((u - 0.5) / a);
  else k = 0;
  return lo * (1 + scene.breath * k);
}

/** Sideways drift of the row's pattern (px at 1x) at time t. */
export function rowShift(scene: Scene, r: RowSpec, t: number): number {
  return evalChain(scene, r.shiftKeys, t) + rowSlide(scene, r, t) + rowSeamKick(scene, r, t);
}

/**
 * The rows react to the stage and day boxes on the seam too, a bit less than
 * to the name (SEAM_KICK of the type push, the same timing): as those boxes come in at the end
 * of the loop the rows by the seam kick sideways, neighbours in opposite
 * directions, a beat ahead of the boxes like the name reaction, and they
 * slide back as the boxes fold out at the start. The boxes are in at the loop
 * point, so the loop stays seamless.
 */
const SEAM_KICK = 0.7;
export function rowSeamKick(scene: Scene, r: RowSpec, t: number): number {
  if (scene.layout !== "reveal" || scene.typePush <= 0 || scene.seamSlots.slots.length <= 0) return 0;
  const yc = (r.y0 + r.y1) / 2;
  const weight = Math.exp(-(((yc - scene.H / 2) / (0.14 * scene.H)) ** 2));
  if (weight < 0.02) return 0;
  const m = scene.seam;
  const { slots, n: N } = scene.seamSlots;
  const T = scene.tl.total;
  const V = (x: number) => {
    // before its first fold-out and after its last landing the seam is shown
    let sum = 0;
    for (const g of slots) sum += 1 - blockProgress(scene, m, g, N, x, false);
    return sum / slots.length;
  };
  // the folding out (start) and coming back in (end), each played slower
  // around its middle, as far as the time between them leaves room; the
  // coming in runs on across the loop point
  const spanOut = (N - 1) * m.openStagger + m.openD;
  const spanIn = (N - 1) * m.closeStagger + m.closeD;
  const cOut = m.openAt + spanOut / 2;
  const cIn = m.closeAt + spanIn / 2;
  const half = (spanOut + spanIn) / 2;
  const f = Math.max(1, Math.min(REACT_STRETCH, (cIn - cOut - 0.1) / half, (cOut + T - cIn - 0.1) / half));
  const wrap = (d: number) => ((((d + T / 2) % T) + T) % T) - T / 2; // signed distance within one loop
  const slow = (x: number) => {
    const dIn = wrap(x - cIn);
    const dOut = wrap(x - cOut);
    return Math.abs(dIn) < Math.abs(dOut) ? V(cIn + dIn / f) : V(cOut + dOut / f);
  };
  const shown = smoothed(slow, t + TYPE_PUSH_LEAD);
  const dir = r.index % 2 === 0 ? 1 : -1;
  return dir * SEAM_KICK * scene.typePush * weight * shown;
}

/**
 * The constant slide under the eased moves: as in the AE master the pattern
 * never comes to a dead stop. It covers a whole number of stripe pairs per
 * loop (at the stripe width on the loop point), so the loop stays seamless.
 */
/**
 * The constant slide rests while a row's pattern is pushed: it eases out just
 * before a push starts and back in once the glide has landed, so a half
 * pushed against the slide never stops and turns around. Returned as the
 * slide's cumulative running time (as a loop share) at N + 1 even steps.
 */
function slideGate(T: number, openAt: number, closeAt: number, d: number, dClose = d): number[] {
  const N = 256;
  const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const lead = 0.4; // the slide eases out this long before a push starts
  const trail = 1.0; // and eases back in over this long once the glide has landed
  // held spans: each push glide; joined when the gap between them is short
  let spans: [number, number][] = [
    [openAt - lead, openAt + d],
    [closeAt - lead, closeAt + dClose],
  ];
  if (spans[1][0] - (spans[0][1] + trail) < 1.5) spans = [[spans[0][0], spans[1][1]]];
  const held = (t: number, [a, b]: [number, number]) => Math.min(smooth((t - a) / lead), 1 - smooth((t - b) / trail));
  const gate = (t: number) => {
    let k = 0;
    for (const sp of spans) for (const o of [-T, 0, T]) k = Math.max(k, held(t + o, sp));
    return 1 - k;
  };
  const cum = [0];
  for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + gate(((i - 0.5) / N) * T) / N);
  // last entry: the share of the loop the slide actually runs
  return cum;
}

export function rowSlide(scene: Scene, r: RowSpec, t: number): number {
  const T = scene.tl.total;
  // the bars scroll inside the pattern (in stripes, not screen px), so the
  // scaling stays centred on the screen instead of sweeping the bar sideways
  if (scene.barScroll > 0) return barScroll(scene, r, t) * 2 * scene.unit * rowMultiplier(scene, r, t);
  if (scene.slide <= 0 || T <= 0) return 0;
  const pair = 2 * scene.unit * rowMultiplier(scene, r, 0);
  let u = ((t % T) + T) % T / T;
  let active = 1;
  if (r.slideGate) {
    // the slide only runs while the pattern isn't pushed: its distance comes
    // from that running time, so its speed stays the same
    const g = r.slideGate, x = u * (g.length - 1), i = Math.min(g.length - 2, Math.floor(x));
    active = g[g.length - 1];
    u = active > 0 ? (g[i] + (g[i + 1] - g[i]) * (x - i)) / active : 0;
  }
  const n = Math.round((scene.slide * T * active) / pair);
  if (n <= 0) return 0;
  return r.slideDir * n * pair * u;
}

/**
 * The thin bars (as in the AE bar posters): neighbouring bars slide slowly
 * in opposite directions, and twice a loop each one speeds up for about a
 * second, scrolls on a stretch the same way and slows down again (75 / 75),
 * in the pause between its two scaling moves. Slide and bursts add up to a
 * whole number of stripe pairs per loop, so the loop stays seamless.
 */
function barScroll(scene: Scene, r: RowSpec, t: number): number {
  // in stripe pairs of the pattern (rowSlide turns it into px at the
  // current width): a whole number of pairs per loop keeps it seamless
  const T = scene.tl.total;
  if (T <= 0) return 0;
  const pairAt = (tt: number) => 2 * scene.unit * rowMultiplier(scene, r, tt);
  const lt = ((t % T) + T) % T;
  const w = 0.18; // a burst takes this share of the loop (about 2 s in an 11 s loop), its ends overlapping the scaling's
  // bursts centred in the bar's two pauses between its scaling moves, each
  // covering about the same distance on screen whatever the stripe width
  // (in half pairs; the slide rounds the loop up to whole pairs)
  const a = breathSpan(scene);
  // alternate bars burst a little early or late in their pauses, so the two
  // bars' bursts don't come together
  const lean = (r.index % 2 ? 1 : -1) * 0.04;
  // each burst starts while the scaling move before it is still landing, so
  // the scroll takes over as the zoom settles (the two motions overlap)
  const bursts = [a + BURST_AFTER, a + 0.5 + BURST_AFTER].map((c) => {
    const start = (((c + lean - w / 2 - r.breathPhase) % 1) + 1) % 1; // burst start in loop time
    const m = Math.max(0.5, Math.round((2 * scene.barScroll) / pairAt((start + w / 2) * T)) / 2);
    return { start, m };
  });
  const frac = (bursts[0].m + bursts[1].m) % 1;
  const n = Math.max(1, Math.round((scene.barSlide * T) / pairAt(0) + frac)) - frac;
  let pairs = n * (lt / T);
  for (const { start, m } of bursts) {
    const into = lt / T - start;
    if (into >= w) pairs += m;
    else if (into >= 0) pairs += m * BAR_EASE(into / w);
    else if (into + 1 < w) pairs += m * (BAR_EASE((into + 1) / w) - 1); // a burst running over the loop point
  }
  return r.barDir * pairs;
}

/**
 * The slices by the artist name open a little further while it comes in, as
 * if the boxes push them, and settle back as it goes: on the text curve over
 * the group's opening, strongest at the name's height. px at 1x, per side.
 */
export function rowTypeOpen(scene: Scene, r: RowSpec, t: number): number {
  if (scene.layout !== "reveal" || scene.typePush <= 0) return 0;
  const yc = (r.y0 + r.y1) / 2;
  const weight = Math.exp(-(((yc - scene.typeY) / (0.14 * scene.H)) ** 2));
  if (weight < 0.02) return 0;
  // locked to the name: the slices move as the name's boxes open and close
  // (their average progress), a beat ahead (TYPE_PUSH_LEAD) so they read as
  // pushed by the boxes rather than trailing them
  const nb = scene.nameBlocks;
  const { slots: all, n } = scene.artistSlots;
  const named = nb.count > 0 ? all.slice(nb.first, nb.first + nb.count) : all;
  const slots = named.length ? named : [0];
  const c = scene.artist;
  const P = (x: number) => {
    let sum = 0;
    for (const g of slots) sum += blockProgress(scene, c, g, n, x);
    return sum / slots.length;
  };
  // the name's opening and closing, each played REACT_STRETCH times slower
  // around its middle (so it starts earlier, ends later and still peaks with
  // the boxes), as far as the hold in between leaves room
  const s0 = Math.min(...slots);
  const s1 = Math.max(...slots);
  const sOpen = c.openAt + s0 * c.openStagger;
  const spanOpen = (s1 - s0) * c.openStagger + c.openD;
  const sClose = c.closeAt + (n - 1 - s1) * c.closeStagger;
  const spanClose = (s1 - s0) * c.closeStagger + c.closeD;
  const cOpen = sOpen + spanOpen / 2;
  const cClose = sClose + spanClose / 2;
  const f = Math.max(1, Math.min(REACT_STRETCH, (cClose - cOpen - 0.1) / ((spanOpen + spanClose) / 2)));
  const slow = (x: number) => (x < (cOpen + cClose) / 2 ? P(cOpen + (x - cOpen) / f) : P(cClose + (x - cClose) / f));
  return scene.typePush * weight * smoothed(slow, t + TYPE_PUSH_LEAD);
}

/** Half-hole extent (px at 1x) without the edge blocks' steps: what pushes the pattern. */
export function rowHoleBase(scene: Scene, r: RowSpec, side: "L" | "R"): number {
  const rem = side === "L" ? r.remL : r.remR;
  return Math.max(0, scene.W / 2 - rem * scene.unit) * (side === "L" ? r.vigL : r.vigR);
}

/** Half-hole extent (px at 1x) of one side when the row is fully open, at time t. */
export function rowHole(scene: Scene, r: RowSpec, side: "L" | "R", t: number): number {
  const rem = (side === "L" ? r.remL : r.remR) + evalChain(scene, side === "L" ? r.edgeL : r.edgeR, t);
  return Math.max(0, scene.W / 2 - rem * scene.unit) * (side === "L" ? r.vigL : r.vigR);
}

// ---------- rendering ----------

export interface ImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the renderer laid out, for on-canvas interaction (at the render scale). */
export interface Layout {
  artistRect: Rect | null; // reveal: the artist label group while it is visible
  stackRect: Rect | null; // one-stage: the centred stack
  blocks: Partial<Record<StackKey, Rect>>; // one-stage: every block row (full size, for dragging)
}

// ---------- static description of the labels (for the Figma plugin) ----------
export interface SpecBlock {
  text: string;
  w: number;
  h: number;
  fs: number;
  padX: number;
  padTop: number;
  padBottom: number;
  capH: number;
  tracking: number; // em
  icon?: { svg: string; w: number; h: number }; // the TMB icon instead of text: the artwork and its ink size
  lines?: string[]; // a wrapped paragraph: its lines (centred, "" = an empty line); `text` is them joined by line breaks
  lineH?: number; // baseline to baseline
}
export interface SpecRow {
  key: string; // stack key, or "seam" / "artist" in the reveal
  stacked: boolean; // part of the centred stack (one-stage layouts)
  cx: number; // row centre before the shift
  top: number;
  w: number;
  h: number;
  shift: number; // px added to the centre (B2B row)
  blocks: SpecBlock[];
}
export interface SpecShape {
  row: number; // strip row index
  floater: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}
export interface RenderOptions {
  background?: string; // fill behind everything (exports to formats without alpha); none: transparent where no photo is
  labels?: boolean; // false: everything but the text blocks
  strips?: boolean; // false: no stripe rows or floaters (the photo alone)
  logo?: boolean; // false: no logo
  spec?: SpecRow[]; // collects every row drawn
  shapes?: SpecShape[]; // collects every stripe rectangle drawn
}
let labelsOn = true;
let backgroundFill: string | null = null;
let stripsOn = true;
let logoOn = true;
let specSink: SpecRow[] | null = null;
let shapeSink: SpecShape[] | null = null;
let specKey = "";
let specStacked = false;
let shapeRow = 0;
let shapeFloater = false;

/** Cover-fit placement of the background image (shared with drag-to-pan). */
export function coverRect(
  img: { width: number; height: number },
  W: number,
  H: number,
  zoom: number,
  ox: number,
  oy: number,
): { x: number; y: number; dw: number; dh: number } {
  const s = Math.max(W / img.width, H / img.height) * Math.max(0.1, zoom);
  const dw = img.width * s;
  const dh = img.height * s;
  const x = (W - dw) / 2 - ox * ((dw - W) / 2);
  const y = (H - dh) / 2 - oy * ((dh - H) / 2);
  return { x, y, dw, dh };
}

function drawStripes(
  ctx: CanvasRenderingContext2D,
  edge: number, // content origin (x where s = 0)
  from: number, // region start x
  to: number, // region end x
  y0: number,
  h: number,
  w: number,
  phase: number,
  colorA: string,
  colorB: string,
) {
  if (to <= from) return;
  const rect = (x: number, wd: number, fill: string) => {
    if (shapeSink) shapeSink.push({ row: shapeRow, floater: shapeFloater, x, y: y0, w: wd, h, fill });
    if (!stripsOn) return;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y0, wd, h);
  };
  rect(from, to - from, colorA);
  const kmin = Math.floor((from - edge) / w + phase) - 1;
  const kmax = Math.floor((to - edge) / w + phase) + 1;
  for (let k = kmin; k <= kmax; k++) {
    if ((k & 1) === 0) continue;
    const x0 = edge + (k - phase) * w;
    // whole pixels: no anti-aliased hairlines between the two colours
    const a = Math.round(Math.max(from, x0));
    const b = Math.round(Math.min(to, x0 + w));
    if (b > a) rect(a, b - a, colorB);
  }
}

// ---------- labels ----------
// Every word is its own block. Metrics are the Figma design's, expressed as
// fractions of the card's short side (the design is 540 wide): the text box
// is trimmed cap height to baseline, like Figma's vertical trim, and the
// padding sits around that.

export const LABEL_WEIGHT = 700;
export const LABEL_TRACKING = -0.02; // em, Figma -2%

interface LabelStyle {
  fs: number;
  padTop: number;
  padBottom: number;
  padX: number;
  upper: boolean;
  tracking: number; // em
}
const D = 540;
const STYLE_BIG: LabelStyle = { fs: 72 / D, padTop: 12 / D, padBottom: 24 / D, padX: 3 / D, upper: false, tracking: LABEL_TRACKING };
const STYLE_SMALL: LabelStyle = { fs: 36 / D, padTop: 18 / D, padBottom: 18 / D, padX: 3 / D, upper: true, tracking: LABEL_TRACKING };
const STYLE_TINY: LabelStyle = { fs: 18 / D, padTop: 18 / D, padBottom: 18 / D, padX: 3 / D, upper: false, tracking: LABEL_TRACKING };
// the small sentence (24 px at 1080, no tracking, one block)
const STYLE_SENTENCE: LabelStyle = { fs: 12 / D, padTop: 12 / D, padBottom: 12 / D, padX: 3 / D, upper: false, tracking: 0 };
// the info sentence in its bigger size (18 px, no capitals)
const STYLE_SMALL_PLAIN: LabelStyle = { fs: 18 / D, padTop: 18 / D, padBottom: 18 / D, padX: 3 / D, upper: false, tracking: LABEL_TRACKING };
export const LABEL_GAP = 4.5 / D;

interface Block {
  text: string;
  w: number;
  h: number;
  fs: number;
  padX: number;
  padTop: number;
  capH: number;
  tracking: number;
  icon?: { w: number; h: number }; // the TMB icon instead of text: its ink size
  lines?: { text: string; w: number }[]; // a wrapped paragraph, every line centred
  lineH?: number;
}
interface LabelRow {
  blocks: Block[];
  w: number;
  h: number;
  shift: number; // px added to the row centre (the B2B row is centred as if the badge had a twin on the right)
}

function labelFont(fs: number, family: string) {
  return `${LABEL_WEIGHT} ${fs}px "${family}", system-ui, sans-serif`;
}

/** Apply the label tracking where the canvas supports it (Chrome, Safari 17.4+). */
function setTracking(ctx: CanvasRenderingContext2D, fs: number, tracking: number) {
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${tracking * fs}px`;
  }
}

function words(text: string, upper: boolean): string[] {
  const t = upper ? text.toUpperCase() : text;
  return t.trim().split(/\s+/).filter(Boolean);
}

function measureBlocks(ctx: CanvasRenderingContext2D, texts: string[], style: LabelStyle, S: number, family: string, fs: number): Block[] {
  const padX = style.padX * S;
  const padTop = style.padTop * S;
  const padBottom = style.padBottom * S;
  ctx.font = labelFont(fs, family);
  // Measure without letter-spacing and add the tracking by hand: browsers
  // disagree on how measureText counts letter-spacing (Safari and Chrome
  // differ for some strings), while they draw it the same way. Figma puts
  // the tracking between glyphs only, so one less than the glyph count.
  setTracking(ctx, fs, 0);
  const capH = ctx.measureText("H").actualBoundingBoxAscent || fs * 0.7;
  return texts.map((text) => ({
    text,
    w: ctx.measureText(text).width + style.tracking * fs * Math.max(0, [...text].length - 1) + 2 * padX,
    h: padTop + capH + padBottom,
    fs,
    padX,
    padTop,
    capH,
    tracking: style.tracking,
  }));
}

/**
 * The TMB icon as one block: the artwork stands where the text would, cap
 * height tall, in a block with the small blocks' padding (the Day block).
 */
function iconRow(ctx: CanvasRenderingContext2D, S: number, family: string): LabelRow | null {
  const img = logoSet.icon;
  if (!img) return null;
  const style = STYLE_TINY;
  const fs = style.fs * S;
  ctx.font = labelFont(fs, family);
  setTracking(ctx, fs, 0);
  const capH = ctx.measureText("H").actualBoundingBoxAscent || fs * 0.7;
  const padX = style.padX * S;
  const padTop = style.padTop * S;
  const padBottom = style.padBottom * S;
  const iw = (capH * img.w) / img.h;
  return rowOf([{ text: "TMB", w: iw + 2 * padX, h: padTop + capH + padBottom, fs, padX, padTop, capH, tracking: 0, icon: { w: iw, h: capH } }], 0);
}

function rowOf(blocks: Block[], gap: number, shift = 0): LabelRow {
  return {
    blocks,
    w: blocks.reduce((a, b) => a + b.w, 0) + gap * (blocks.length - 1),
    h: blocks.reduce((a, b) => Math.max(a, b.h), 0),
    shift,
  };
}

/** Figma's 130% leading for the paragraphs. */
export const PARAGRAPH_LEADING = 1.3;
/**
 * An info text as ONE block: its words wrapped to `maxW` (the block's
 * outer width), line breaks kept, lines centred, 130% leading and no
 * padding between the lines. `px` is the size on the 540 px design. The
 * block hugs its longest line; the padding is the type size, all round.
 */
function paragraphRow(ctx: CanvasRenderingContext2D, text: string, px: number, S: number, maxW: number, family: string): LabelRow | null {
  const paras = text.replace(/\s+$/, "").replace(/^\s*\n/, "").split(/\n/).map((l) => l.trim());
  if (!paras.some(Boolean)) return null;
  const fs = (px / D) * S;
  const tracking = px <= INFO_SIZES.s ? 0 : LABEL_TRACKING;
  const padX = (3 / D) * S;
  ctx.font = labelFont(fs, family);
  setTracking(ctx, fs, 0);
  const capH = ctx.measureText("H").actualBoundingBoxAscent || fs * 0.7;
  const widthOf = (t: string) => ctx.measureText(t).width + tracking * fs * Math.max(0, [...t].length - 1);
  const room = Math.max(fs, maxW - 2 * padX);
  const lines: { text: string; w: number }[] = [];
  for (const para of paras) {
    if (!para) {
      lines.push({ text: "", w: 0 });
      continue;
    }
    let cur = "";
    for (const word of para.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && widthOf(next) > room) {
        lines.push({ text: cur, w: widthOf(cur) });
        cur = word;
      } else cur = next;
    }
    lines.push({ text: cur, w: widthOf(cur) });
  }
  const lineH = PARAGRAPH_LEADING * fs;
  const many = lines.length > 1;
  // the same padding above the first line's capitals as below the last
  // baseline, one line or many (the design's 12 / 24 read as bottom-heavy)
  const padTop = (px / D) * S;
  const padBottom = (px / D) * S;
  const w = lines.reduce((a, l) => Math.max(a, l.w), 0) + 2 * padX;
  const h = padTop + capH + (lines.length - 1) * lineH + padBottom;
  return rowOf([{ text: lines.map((l) => l.text).join("\n"), w, h, fs, padX, padTop, capH, tracking, lines: many ? lines : undefined, lineH: many ? lineH : undefined }], 0);
}

/** One row of blocks, the font shrunk when the row would not fit `maxW`. */
function layoutRow(
  ctx: CanvasRenderingContext2D,
  texts: string[],
  style: LabelStyle,
  S: number,
  gap: number,
  maxW: number,
  family: string,
): LabelRow | null {
  if (!texts.length) return null;
  let blocks = measureBlocks(ctx, texts, style, S, family, style.fs * S);
  let row = rowOf(blocks, gap);
  if (row.w > maxW) {
    const padX = style.padX * S;
    const fixed = 2 * padX * texts.length + gap * (texts.length - 1);
    const text = row.w - fixed;
    if (text > 0) {
      blocks = measureBlocks(ctx, texts, style, S, family, style.fs * S * Math.max(0.2, (maxW - fixed) / text));
      row = rowOf(blocks, gap);
    }
  }
  return row;
}

/** Words wrapped into as many rows as needed to fit `maxW` (one-stage posters). */
function wrapRows(
  ctx: CanvasRenderingContext2D,
  texts: string[],
  style: LabelStyle,
  S: number,
  gap: number,
  maxW: number,
  family: string,
): LabelRow[] {
  if (!texts.length) return [];
  const blocks = measureBlocks(ctx, texts, style, S, family, style.fs * S);
  const lines: string[][] = [];
  let cur: string[] = [];
  let w = 0;
  blocks.forEach((b, i) => {
    const add = cur.length ? gap + b.w : b.w;
    if (cur.length && w + add > maxW) {
      lines.push(cur);
      cur = [];
      w = 0;
    }
    cur.push(texts[i]);
    w += cur.length === 1 ? b.w : gap + b.w;
  });
  if (cur.length) lines.push(cur);
  return lines.map((line) => layoutRow(ctx, line, style, S, gap, maxW, family)).filter((r): r is LabelRow => !!r);
}

/**
 * Draw one row of blocks; `reveal(i)` is block i's own 0..1. Every block is
 * masked on its own, growing from its own centre, and the row is laid out
 * from the blocks' current widths with the fixed gap and centred on `cx`
 * at every moment. Blocks of different heights share the row's top edge.
 */
function drawRow(
  ctx: CanvasRenderingContext2D,
  row: LabelRow | null,
  cx: number,
  top: number,
  gap: number,
  reveal: (i: number) => number,
  dir: (i: number) => number, // -1 or 1: the side each word slides in from
  slide: number, // px, how far a word travels inside its mask
  colors: Colors,
  family: string,
) {
  if (!row) return;
  const vis = row.blocks.map((b, i) => b.w * clamp01(reveal(i)));
  if (!vis.some((v) => v >= 0.5)) return;
  if (specSink)
    specSink.push({
      key: specKey,
      stacked: specStacked,
      cx,
      top,
      w: row.w,
      h: row.h,
      shift: row.shift,
      blocks: row.blocks.map((b) => ({
        text: b.text,
        w: b.w,
        h: b.h,
        fs: b.fs,
        padX: b.padX,
        padTop: b.padTop,
        padBottom: b.h - b.padTop - b.capH - (b.lines ? (b.lines.length - 1) * b.lineH! : 0),
        capH: b.capH,
        tracking: b.tracking,
        lines: b.lines?.map((l) => l.text),
        lineH: b.lineH,
        icon: b.icon && logoSet.icon ? { svg: logoSet.icon.svg, w: b.icon.w, h: b.icon.h } : undefined,
      })),
    });
  if (!labelsOn) return;
  const rowW = vis.reduce((a, v) => a + v, 0) + gap * (row.blocks.length - 1);
  const maxFs = row.blocks.reduce((a, b) => Math.max(a, b.fs), 0);
  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  let x = cx + row.shift - rowW / 2;
  row.blocks.forEach((b, i) => {
    const vw = vis[i];
    if (vw >= 0.5) {
      ctx.save();
      ctx.beginPath();
      // the mask only limits the width; overshoots and descenders hang out
      // of the block top and bottom, as in the design
      ctx.rect(x, top - maxFs, vw, row.h + 2 * maxFs);
      ctx.clip();
      // the full block slides in from its side, never leaving the mask
      // uncovered: the offset is capped at the hidden half-width
      const r = clamp01(reveal(i));
      const off = Math.min(slide * (1 - r), (b.w - vw) / 2) * (dir(i) < 0 ? -1 : 1);
      const bx = x + vw / 2 - b.w / 2 + off;
      ctx.font = labelFont(b.fs, family);
      setTracking(ctx, b.fs, b.tracking);
      ctx.fillStyle = colors.labelBg;
      ctx.fillRect(bx, top, b.w, b.h);
      ctx.fillStyle = colors.labelText;
      if (b.icon && logoSet.icon) {
        const img = /^#f{6}$/i.test(colors.labelText) ? logoSet.icon.white : logoSet.icon.black;
        ctx.drawImage(img, bx + b.padX, top + b.padTop, b.icon.w, b.icon.h);
      } else if (b.lines) {
        b.lines.forEach((l, j) => {
          if (l.text) ctx.fillText(l.text, bx + (b.w - l.w) / 2, top + b.padTop + b.capH + j * b.lineH!);
        });
      } else ctx.fillText(b.text, bx + b.padX, top + b.padTop + b.capH);
      ctx.restore();
    }
    x += vw + gap;
  });
  ctx.restore();
}

/** The "B2B <second artist>" row: a tiny badge on the left, centred as if it had a twin on the right. */
function b2bRow(ctx: CanvasRenderingContext2D, p: Params, S: number, gap: number, maxW: number, family: string): LabelRow | null {
  const names = words(p.artist2, false);
  if (!names.length) return null;
  const badge = measureBlocks(ctx, ["B2B"], STYLE_TINY, S, family, STYLE_TINY.fs * S)[0];
  const nameRow = layoutRow(ctx, names, STYLE_BIG, S, gap, maxW - 2 * (badge.w + gap), family);
  if (!nameRow) return null;
  // shifted left by half the badge: as if an invisible twin sat on the right
  return rowOf([badge, ...nameRow.blocks], gap, -(badge.w + gap) / 2);
}

/** The artist's rows: every line of the name (Enter in the field), then the second artist with the B2B badge on its first line. */
function artistRows(ctx: CanvasRenderingContext2D, p: Params, S: number, gap: number, maxW: number, family: string): LabelRow[] {
  const lines = (text: string) => text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const rows: LabelRow[] = [];
  for (const line of lines(p.artist)) rows.push(...wrapRows(ctx, words(line, false), STYLE_BIG, S, gap, maxW, family));
  if (rows.length) {
    const l2 = lines(p.artist2);
    if (l2.length) {
      const first = b2bRow(ctx, { ...p, artist2: l2[0] }, S, gap, maxW, family);
      if (first) rows.push(first);
      for (const line of l2.slice(1)) rows.push(...wrapRows(ctx, words(line, false), STYLE_BIG, S, gap, maxW, family));
    }
  }
  return rows;
}

// ---------- logo ----------

export interface LogoImages {
  svg: string; // the source, drawn black
  black: CanvasImageSource;
  white: CanvasImageSource;
  w: number; // natural size
  h: number;
  inkTop: number; // fraction of h above the first ink
  inkBottom: number; // fraction of h at the last ink
  inkLeft: number; // fraction of w before the first ink
  inkRight: number; // fraction of w at the last ink
  boneTop: number; // the wordmark (the tallest band of ink): fraction of h where it starts
  boneBottom: number; // and where it ends
}
const LOGO_INK_WIDTH = 0.905; // the wordmark's ink spans this much of the short side (the original logo.svg at full width)
const LOGO_MARGIN = 51.5 / 1080; // the ink's distance from the top or bottom edge, as a fraction of the short side (the original logo.svg)
/**
 * 9:16 stories: Instagram covers the top (profile, progress bar) and the
 * bottom (reply bar), so the logo and snapped text keep out of those bands
 * (180 px top, 340 px bottom on 1080 x 1920).
 */
const STORY_SAFE_TOP = 180 / 1920;
const STORY_SAFE_BOTTOM = 340 / 1920;
/** Distance from the top and bottom edge for the logo ink and snapped text (px at this scale). */
function edgeMargins(p: Params, W: number, H: number, S: number): { top: number; bottom: number } {
  const m = S * LOGO_MARGIN;
  if (H / W < 1.7 || p.safeZone === "off") return { top: m, bottom: m };
  return { top: Math.max(m, H * STORY_SAFE_TOP), bottom: Math.max(m, H * STORY_SAFE_BOTTOM) };
}
let logoSet: Partial<Record<LogoStyle, LogoImages>> = {};
let logoImages: LogoImages | null = null; // the style in use, set by render / logoRect
/** The logo artwork is loaded by the app (it is not part of the engine). */
export function setLogoImages(style: LogoStyle, images: LogoImages | null) {
  if (images) logoSet[style] = images;
  else delete logoSet[style];
}
/** The lockup a card uses (falls back to any loaded one). */
export function getLogoImages(p?: Params): LogoImages | null {
  const style = p?.logoStyle ?? "basic";
  return logoSet[style] ?? logoSet.basic ?? Object.values(logoSet)[0] ?? null;
}
/**
 * Where the logo sits at the render scale: the short side wide, centred, with
 * equal margins top or bottom. At the bottom every lockup keeps its own ink
 * at the margin (the Full lockup's bottom line sits there, the others' wordmark
 * does). At the top the three share the wordmark's place: the Full lockup is
 * placed at the margin and the others are put where their wordmark lands on
 * its wordmark, so switching lockups only adds or removes the parts around it.
 */
export function logoRect(p: Params, scene: Scene, scale: number): Rect | null {
  logoImages = getLogoImages(p);
  if (!logoImages || p.logo === "off" || p.logoStyle === "icon") return null;
  const W = scene.W * scale;
  const H = scene.H * scale;
  const S = scene.S * scale;
  const ref = logoSet.full ?? logoImages;
  const place = (img: LogoImages) => {
    // the ink is LOGO_INK_WIDTH of the short side wide, whatever the file's own margins
    const inkW = Math.max(0.01, img.inkRight - img.inkLeft);
    const w = (S * LOGO_INK_WIDTH) / inkW;
    const h = (w * img.h) / img.w;
    // the ink keeps the design's margin from the edge, whatever the file's own
    const edge = edgeMargins(p, W, H, S);
    const y = p.logo === "top" ? edge.top - img.inkTop * h : H - edge.bottom - img.inkBottom * h;
    return { w, h, y };
  };
  const r = place(ref);
  // 9:16 with the logo on top: the wordmark sits centred in the second stripe
  // row (clear of Instagram's story header), when the rows are full height
  const row2 = scene.rows[1];
  if (p.logo === "top" && H / W >= 1.7 && p.safeZone !== "off" && row2 && row2.y0 < scene.H / 2 && row2.y1 - row2.y0 > 0.08 * scene.H) {
    const bone = r.y + ((ref.boneTop + ref.boneBottom) / 2) * r.h;
    r.y += ((row2.y0 + row2.y1) / 2) * scale - bone;
  }
  const cur = place(logoImages);
  const x = (W - cur.w) / 2;
  const y = p.logo === "top" ? r.y + ref.boneBottom * r.h - logoImages.boneBottom * cur.h : cur.y;
  return { x, y, w: cur.w, h: cur.h };
}

/** Preset 4 shows the artist lockup instead of the title stack. */
export function artistMode(p: Params): boolean {
  return p.layout === "row" && p.textMode === "artist";
}
/** The reveal's open-card group (icon, time, name, B2B, stage or day), top to bottom. */
function artistGroupRows(ctx: CanvasRenderingContext2D, p: Params, S: number, gap: number, maxW: number, fam: string): LabelRow[] {
  const times = layoutRow(ctx, topLine(p), STYLE_TINY, S, gap, maxW, fam);
  const nameRows = artistRows(ctx, p, S, gap, maxW, fam);
  const under = layoutRow(ctx, words(p[belowKey(p)], true), STYLE_SMALL, S, gap, maxW, fam);
  const iconInl = iconInline(p) ? iconRow(ctx, S, fam) : null;
  return [iconInl, times, ...nameRows, under].filter((r): r is LabelRow => !!r);
}
/**
 * Top of the open-card group of height gh (px at this scale): snapped to the
 * top, centre or bottom (clear of the logo, with its margin), or where it was
 * dragged.
 */
function artistGroupTop(p: Params, scene: Scene, scale: number, gh: number): number {
  const H = scene.H * scale;
  const margin = scene.S * scale * LOGO_MARGIN;
  const edge = edgeMargins(p, scene.W * scale, H, scene.S * scale);
  const lr = logoRect(p, scene, scale);
  const img = logoImages;
  let lo = edge.top;
  let hi = H - edge.bottom;
  if (lr && img && p.logo === "top") lo = lr.y + img.inkBottom * lr.h + margin;
  if (lr && img && p.logo === "bottom") hi = lr.y + img.inkTop * lr.h - margin;
  // strip rows at the edges (preset 4): the text keeps the margin from them too
  let barTop = 0;
  let barBot = scene.H;
  if (scene.layout === "row") {
    for (const r of scene.rows) {
      if (r.y1 <= scene.H / 2) barTop = Math.max(barTop, r.y1);
      else barBot = Math.min(barBot, r.y0);
    }
    if (barTop > 0) lo = Math.max(lo, barTop * scale + margin);
    if (barBot < scene.H) hi = Math.min(hi, barBot * scale - margin);
  }
  let top: number;
  if (p.labelPos === "top") top = lo;
  else if (p.labelPos === "bottom") top = hi - gh;
  else if (p.labelPos === "center") top = (H - gh) / 2;
  else top = clamp01(p.labelY) * H;
  // the logo is a safe zone: wherever the text is set or dragged, it stays
  // clear of a top or bottom logo (with the margin)
  if (lr && img && p.logo === "bottom") top = Math.min(top, hi - gh);
  if (lr && img && p.logo === "top") top = Math.max(top, lo);
  if (barBot < scene.H) top = Math.min(top, hi - gh);
  if (barTop > 0) top = Math.max(top, lo);
  return Math.max(0, Math.min(H - gh, top));
}

/**
 * Render one frame. `scale` multiplies every pixel quantity so exports at 2x
 * are geometrically identical to the 1x preview. Returns the layout of the
 * interactive parts at that scale.
 */
export function render(
  ctx: CanvasRenderingContext2D,
  p: Params,
  scene: Scene,
  t: number,
  scale: number,
  image: ImageSource | null,
  opts?: RenderOptions,
): Layout {
  labelsOn = opts?.labels !== false;
  backgroundFill = opts?.background ?? null;
  stripsOn = opts?.strips !== false;
  logoOn = opts?.logo !== false;
  specSink = opts?.spec ?? null;
  shapeSink = opts?.shapes ?? null;
  try {
    return renderInner(ctx, p, scene, t, scale, image);
  } finally {
    labelsOn = true;
    backgroundFill = null;
    stripsOn = true;
    logoOn = true;
    specSink = null;
    shapeSink = null;
  }
}

function renderInner(ctx: CanvasRenderingContext2D, p: Params, scene: Scene, t: number, scale: number, image: ImageSource | null): Layout {
  const W = scene.W * scale;
  const H = scene.H * scale;
  const S = scene.S * scale;
  const unit = scene.unit * scale;
  const cx = W / 2;
  ctx.save();
  if (scene.layout === "reveal") {
    // the pattern reacts at the height the group is drawn at (snapped, or
    // kept clear of the logo)
    const fam = p.fontFamily || "Avantt";
    const tk = TYPE_SIZES[p.typeSize] ?? 1;
    const gap = LABEL_GAP * S * tk;
    const rows = artistGroupRows(ctx, p, S * tk, gap, W * 0.92, fam);
    const gh = rows.reduce((a, r) => a + r.h, 0) + gap * Math.max(0, rows.length - 1);
    scene.typeY = artistGroupTop(p, scene, scale, gh) / scale + 0.1 * scene.S;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (backgroundFill) {
    ctx.fillStyle = backgroundFill;
    ctx.fillRect(0, 0, W, H);
  }
  if (image) {
    const c = coverRect(image, W, H, p.imageZoom, p.imageX, p.imageY);
    ctx.drawImage(image.source, c.x, c.y, c.dw, c.dh);
  } else if (p.bgColor && p.colors[p.bgColor]) {
    // no photo: the card in one of its own colours
    ctx.fillStyle = p.colors[p.bgColor];
    ctx.fillRect(0, 0, W, H);
  }

  for (const r of scene.rows) {
    const pr = rowProgress(scene, p, r, t);
    const mult = rowMultiplier(scene, r, t);
    const w = Math.max(1, unit * mult);
    // the name pushes the slices beside it: the stripes inside slide out by
    // the full push, the slices themselves give way by up to half their
    // width (they stay in view, so the reaction shows)
    const typeOpen = rowTypeOpen(scene, r, t) * scale * pr;
    const typeK = scene.typePush > 0 ? rowTypeOpen(scene, r, t) / scene.typePush : 0;
    const baseL = rowHole(scene, r, "L", t) * scale * pr;
    const baseR = rowHole(scene, r, "R", t) * scale * pr;
    const holeL = baseL + 0.5 * Math.max(0, cx - baseL) * typeK * pr;
    const holeR = baseR + 0.5 * Math.max(0, W - cx - baseR) * typeK * pr;
    const origin = (r.anchor + rowShift(scene, r, t)) * scale;
    const push = rowPush(scene, p, r, t);
    // the pattern rides the hole's own edge, not the edge blocks stepping in it
    const pushL = rowHoleBase(scene, r, "L") * scale * push + typeOpen;
    const pushR = rowHoleBase(scene, r, "R") * scale * push + typeOpen;
    const y0 = Math.round(r.y0 * scale);
    const y1 = Math.round(r.y1 * scale);
    const h = y1 - y0;
    const cA = r.half === "top" ? p.colors.topA : p.colors.bottomA;
    const cB = r.half === "top" ? p.colors.topB : p.colors.bottomB;
    const left = Math.round(cx - holeL);
    const right = Math.round(cx + holeR);
    // Floaters trail the opening: they travel outward a beat behind the
    // hole edge and shrink away as the row reaches fully open (back again
    // the same way when it closes).
    // in the held-open layouts (side, full) they simply live in the open rows
    const held = scene.layout === "side" || scene.layout === "full";
    const trail = held ? 1 : Math.sqrt(Math.max(0, 1 - pr));
    const lag = held || trail <= 0.02 ? 1 : rowProgress(scene, p, r, t - 0.15);
    // Image floaters: slices of the photo inside the hole, pushed sideways;
    // they sit under the stripes and the block floaters
    if (image && r.imageFloaters.length && right - left > 1 && trail > 0.02) {
      const c = coverRect(image, W, H, p.imageZoom, p.imageX, p.imageY);
      for (const f of r.imageFloaters) {
        const fw = evalChain(scene, f.widthKeys, t) * scale * trail;
        if (fw < 4) continue;
        const fx = cx + (f.x0 * lag + evalChain(scene, f.shiftKeys, t)) * scale;
        const a = Math.max(left, fx - fw / 2);
        const b = Math.min(right, fx + fw / 2);
        if (b - a < 1) continue;
        const push = evalChain(scene, f.stripeShift, t) * 2 * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(a, y0, b - a, h);
        ctx.clip();
        ctx.drawImage(image.source, c.x + push, c.y, c.dw, c.dh);
        ctx.restore();
      }
    }
    // each half's pattern is pushed out by its hole edge and glides on past it
    shapeRow = r.index;
    shapeFloater = false;
    drawStripes(ctx, origin - pushL, 0, left, y0, h, w, r.phase, cA, cB);
    drawStripes(ctx, origin + pushR, right, W, y0, h, w, r.phase, cA, cB);
    if (r.floaters.length && right - left > 1 && trail > 0.02) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, y0, right - left, h);
      ctx.clip();
      for (const f of r.floaters) {
        const fw = evalChain(scene, f.widthKeys, t) * scale * trail;
        if (fw < 4) continue; // shrunk away: no hairlines
        const fx = cx + (f.x0 * lag + evalChain(scene, f.shiftKeys, t)) * scale;
        const sm = evalChain(scene, f.stripeKeys, t);
        const sw = Math.max(1, unit * sm);
        const so = fx + evalChain(scene, f.stripeShift, t) * scale;
        const a = Math.max(left, fx - fw / 2);
        const b = Math.min(right, fx + fw / 2);
        shapeFloater = true;
        drawStripes(ctx, so, a, b, y0, h, sw, f.phase, cA, cB);
        shapeFloater = false;
      }
      ctx.restore();
    }
  }

  const lr = logoRect(p, scene, scale);
  if (lr && logoImages && logoOn) ctx.drawImage(p.logoColor === "white" ? logoImages.white : logoImages.black, lr.x, lr.y, lr.w, lr.h);

  const fam = p.fontFamily || "Avantt";
  const lc = labelColors(p);
  const colors: Colors = { ...p.colors, labelBg: lc.bg, labelText: lc.text };
  const gap = LABEL_GAP * S;
  const maxW = W * 0.92;
  const slide = 0.12 * S;
  const dirOf = (base: number) => (i: number) => (rand(p.blockSeed, 900 + base + i) < 0.5 ? -1 : 1);
  const out: Layout = { artistRect: null, stackRect: null, blocks: {} };

  // the icon block in a corner: flush with the card's edges, always there
  if (iconOn(p) && p.iconPos !== "inline") {
    const r = iconRow(ctx, S, fam);
    if (r) {
      const left = p.iconPos === "lt" || p.iconPos === "lb";
      const atTop = p.iconPos === "lt" || p.iconPos === "rt";
      specKey = "icon";
      specStacked = false;
      drawRow(ctx, r, left ? r.w / 2 : W - r.w / 2, atTop ? 0 : H - r.h, gap, () => 1, () => 1, 0, colors, fam);
    }
  }

  if (scene.layout === "reveal") {
    // Stage + day sit on the seam of the closed card and fold out as the
    // seam rows start opening; the artist group (times, name, B2B, stage)
    // unfolds on its own clock at the height set by dragging it on the
    // preview. Blocks come in one after another and leave in reverse
    // order, on the soft label easing; rows stay centred.
    const seamStage = layoutRow(ctx, words(p.stage, false), STYLE_BIG, S, gap, maxW, fam);
    const seamDay = layoutRow(ctx, words(p.day, true), STYLE_SMALL, S, gap, maxW, fam);
    const seamRows = [seamStage, seamDay].filter((r): r is LabelRow => !!r);
    const seamH = seamRows.reduce((a, r) => a + r.h, 0) + gap * (seamRows.length - 1);
    let y = H / 2 - seamH / 2;
    let seamFirst = 0;
    for (const r of seamRows) {
      const base = seamFirst;
      specKey = "seam";
      specStacked = false;
      const ss = scene.seamSlots;
      drawRow(ctx, r, cx, y, gap, (i) => 1 - blockProgress(scene, scene.seam, ss.slots[base + i] ?? base + i, ss.n, t, false), dirOf(base), slide, colors, fam);
      seamFirst += r.blocks.length;
      y += r.h + gap;
    }

    // the open card's text at the Type size (the closed card keeps its size)
    const tk = TYPE_SIZES[p.typeSize] ?? 1;
    const gGap = gap * tk;
    const groupRows = artistGroupRows(ctx, p, S * tk, gGap, maxW, fam);
    if (groupRows.length) {
      const gh = groupRows.reduce((a, r) => a + r.h, 0) + gGap * (groupRows.length - 1);
      const gw = groupRows.reduce((a, r) => Math.max(a, r.w), 0);
      const top = artistGroupTop(p, scene, scale, gh);
      // the icon may be missing (not loaded yet) while the scene counts it
      const slotSkip = iconInline(p) && !logoSet.icon ? 1 : 0;
      let first = 0;
      let yy = top;
      let anyOpen = 0;
      for (const r of groupRows) {
        const base = first;
        specKey = "artist";
        specStacked = false;
        drawRow(
          ctx,
          r,
          cx,
          yy,
          gGap,
          (i) => {
            const as = scene.artistSlots;
            const k = base + i + slotSkip;
            const pr = blockProgress(scene, scene.artist, as.slots[k] ?? k, as.n, t);
            anyOpen = Math.max(anyOpen, pr);
            return pr;
          },
          dirOf(50 + base),
          slide,
          colors,
          fam,
        );
        first += r.blocks.length;
        yy += r.h + gGap;
      }
      if (anyOpen > 0.5) out.artistRect = { x: cx - gw / 2, y: top, w: gw, h: gh };
    }
    ctx.restore();
    return out;
  }

  // One-stage posters: the blocks form a centred stack in the order of
  // p.stack (bottom edge at stackY); blocks dragged out of it sit at their
  // own height, still centred. Everything slides in once, in stack order,
  // after Hold closed, and leaves in reverse order before the loop ends.
  // Type size: Small sets every block but the info sentences (they have
  // their own S / M) at TYPE_SIZES.s
  const tk = TYPE_SIZES[p.typeSize] ?? 1;
  const S1 = S * tk;
  const gGap = gap * tk;
  if (artistMode(p)) {
    // preset 4 as an artist card: the open card's lockup (time, name, stage
    // or day), snapped or dragged like preset 1, clear of the bars and logo
    const groupRows = artistGroupRows(ctx, p, S1, gGap, maxW, fam);
    if (groupRows.length) {
      const gh = groupRows.reduce((a, r) => a + r.h, 0) + gGap * (groupRows.length - 1);
      const gw = groupRows.reduce((a, r) => Math.max(a, r.w), 0);
      const top = artistGroupTop(p, scene, scale, gh);
      const nBlocks = groupRows.reduce((a, r) => a + r.blocks.length, 0);
      let first = 0;
      let yy = top;
      for (const r of groupRows) {
        const base = first;
        specKey = "artist";
        specStacked = false;
        drawRow(ctx, r, cx, yy, gGap, (i) => blockProgress(scene, scene.artist, base + i, nBlocks, t), dirOf(50 + base), slide, colors, fam);
        first += r.blocks.length;
        yy += r.h + gGap;
      }
      out.artistRect = { x: cx - gw / 2, y: top, w: gw, h: gh };
    }
    ctx.restore();
    return out;
  }
  const items = new Map<StackKey, LabelRow[]>();
  const hasArtist = !!p.artist.trim();
  // preset 4 on Title keeps the artist fields for a switch back to Artist, unshown
  const titleOnly = p.layout === "row" && p.textMode === "title";
  for (const key of STACK_KEYS) {
    let rows: LabelRow[] = [];
    if (titleOnly && (key === "day" || key === "time" || key === "artist" || key === "stage")) continue;
    if (key === "title") rows = p.title.split(/\n/).flatMap((line) => wrapRows(ctx, words(line, false), STYLE_BIG, S1, gGap, maxW, fam));
    else if (key === "day") rows = wrapRows(ctx, words(p.day, true), STYLE_SMALL, S1, gGap, maxW, fam);
    else if (key === "time") rows = [layoutRow(ctx, timeLabel(p) ? [timeLabel(p)] : [], STYLE_TINY, S1, gGap, maxW, fam)].filter((r): r is LabelRow => !!r);
    else if (key === "artist") {
      rows = artistRows(ctx, p, S1, gGap, maxW, fam);
    } else if (key === "stage") rows = wrapRows(ctx, words(p.stage, hasArtist), hasArtist ? STYLE_SMALL : STYLE_BIG, S1, gGap, maxW, fam);
    else if (key === "icon") rows = iconInline(p) ? [iconRow(ctx, S1, fam)].filter((r): r is LabelRow => !!r) : [];
    else if (isInfoKey(key)) {
      const lim = infoWidthOf(p, key);
      const row = paragraphRow(ctx, p[key], Math.max(INFO_SIZE_MIN, Math.min(INFO_SIZE_MAX, infoSizeOf(p, key))), S, lim > 0 ? Math.min(W, lim * W) : maxW, fam);
      rows = row ? [row] : [];
    }
    if (rows.length) items.set(key, rows);
  }
  const order = [...p.stack.filter((k) => items.has(k)), ...STACK_KEYS.filter((k) => items.has(k) && !p.stack.includes(k))];
  const stacked = order.filter((k) => p.free[k] === undefined);
  const heightOf = (rows: LabelRow[]) => rows.reduce((a, r) => a + r.h, 0) + gGap * (rows.length - 1);
  const widthOf = (rows: LabelRow[]) => rows.reduce((a, r) => Math.max(a, r.w + 2 * Math.abs(r.shift)), 0);
  const nBlocks = order.reduce((a, k) => a + items.get(k)!.reduce((b, r) => b + r.blocks.length, 0), 0);
  let g = 0; // block index on the entrance clock, stack first then free blocks
  const drawItem = (key: StackKey, top: number, centreX: number) => {
    const rows = items.get(key)!;
    let yy = top;
    specKey = key;
    specStacked = p.free[key] === undefined;
    for (const r of rows) {
      const base = g;
      drawRow(ctx, r, centreX, yy, gGap, (i) => blockProgress(scene, scene.artist, base + i, nBlocks, t), dirOf(50 + base), slide, colors, fam);
      g += r.blocks.length;
      yy += r.h + gGap;
    }
    const w = widthOf(rows);
    out.blocks[key] = { x: centreX - w / 2, y: top, w, h: heightOf(rows) };
  };
  if (stacked.length) {
    const gh = stacked.reduce((a, k) => a + heightOf(items.get(k)!), 0) + gGap * (stacked.length - 1);
    const gw = stacked.reduce((a, k) => Math.max(a, widthOf(items.get(k)!)), 0);
    const edge = clamp01(p.stackY) * H;
    const top = Math.max(0, Math.min(H - gh, p.stackAnchor === "top" ? edge : edge - gh));
    let yy = top;
    for (const key of stacked) {
      drawItem(key, yy, cx);
      yy += heightOf(items.get(key)!) + gGap;
    }
    out.stackRect = { x: cx - gw / 2, y: top, w: gw, h: gh };
  }
  // free blocks: on their own, or snapped together as a group around one centre
  for (const members of freeGroups(p, (k) => items.has(k))) {
    const gh = members.reduce((a, k) => a + heightOf(items.get(k)!), 0) + gGap * (members.length - 1);
    let yy = clamp01(p.free[members[0]]!) * H - gh / 2;
    for (const key of members) {
      drawItem(key, yy, cx);
      yy += heightOf(items.get(key)!) + gGap;
    }
  }
  ctx.restore();
  return out;
}
