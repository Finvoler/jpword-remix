export function beatToSeconds(beats: number, bpm: number): number {
  return beats * (60 / bpm);
}
