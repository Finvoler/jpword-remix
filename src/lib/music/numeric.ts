const steps = "CDEFGAB";
const majorScale = [0, 2, 4, 5, 7, 9, 11];

type Accidental = "flat" | "sharp" | null;
interface Degree {
  degree: number;
  octaveShift: number;
  accidental: Accidental;
}
const rest: Degree = { degree: 0, octaveShift: 0, accidental: null };

export function tonicToMidiRoot(tonic: string): number {
  const root = steps.indexOf(tonic[0]);
  return (
    60 +
    (majorScale[root] ?? 0) +
    (tonic[1] === "b" ? -1 : tonic[1] === "#" ? 1 : 0)
  );
}

/** JP-Word and the text editor encode octave with punctuation or the g/d markers. */
export function parseDegree(token: string): Degree {
  const match = /^([#b]?)([gd]*)([0-7])([gd,']*)[_\-.]*$/i.exec(token);
  if (!match || match[3] === "0") return rest;
  const markers = (match[2] + match[4]).toLowerCase();
  let octaveShift = 0;
  for (const mark of markers)
    octaveShift += mark === "'" || mark === "g" ? 1 : -1;
  return {
    degree: Number(match[3]),
    octaveShift,
    accidental:
      match[1] === "#"
        ? "sharp"
        : match[1].toLowerCase() === "b"
          ? "flat"
          : null,
  };
}

function absoluteMidi(tonic: string, note: Degree): number | null {
  if (note.degree === 0) return null;
  const alteration =
    note.accidental === "flat" ? -1 : note.accidental === "sharp" ? 1 : 0;
  return (
    tonicToMidiRoot(tonic) +
    12 * note.octaveShift +
    majorScale[note.degree - 1] +
    alteration
  );
}
export function tokenToMidi(tonic: string, tokenCore: string): number | null {
  return absoluteMidi(tonic, parseDegree(tokenCore));
}

/** Keep source spelling when pitch matches. After editing, resolve degree and octave relative to this score's tonic. */
export function scoreSpelling(
  tonic: string,
  token: string,
  midi: number | null,
) {
  if (midi === null) return { ...rest, pitch: null, name: "休止" };
  let note = parseDegree(token);
  if (absoluteMidi(tonic, note) !== midi) {
    const distance = midi - tonicToMidiRoot(tonic);
    const chromatic = ((distance % 12) + 12) % 12;
    let scaleIndex = majorScale.indexOf(chromatic);
    let accidental: Accidental = null;
    if (scaleIndex < 0) {
      const useFlat =
        note.accidental === "flat" ||
        (note.accidental !== "sharp" && (tonic.includes("b") || tonic === "F"));
      scaleIndex = majorScale.indexOf(chromatic + (useFlat ? 1 : -1));
      accidental = useFlat ? "flat" : "sharp";
    }
    note = {
      degree: scaleIndex + 1,
      octaveShift: Math.floor(distance / 12),
      accidental,
    };
  }
  // Compute written pitch diatonically so e.g. B♭3 and A♯3 keep their distinct staff positions.
  const diatonic =
    steps.indexOf(tonic[0]) + note.degree - 1 + 7 * note.octaveShift;
  const octave = 4 + Math.floor(diatonic / 7);
  const letter = ((diatonic % 7) + 7) % 7;
  const step = steps[letter];
  const alter = midi - ((octave + 1) * 12 + majorScale[letter]);
  const symbol = alter < 0 ? "♭".repeat(-alter) : "♯".repeat(alter);
  return {
    ...note,
    pitch: { step, alter, octave },
    name: step + symbol + octave,
  };
}

export function clampDurationBeats(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0.25;
  return Math.max(0.25, Math.round(value * 1000) / 1000);
}

/** Conventional sharp spelling of a MIDI pitch for callers without a score key. */
export function midiToPitch(midi: number) {
  return scoreSpelling("C", "", midi).pitch!;
}
