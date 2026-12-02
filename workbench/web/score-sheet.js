import { esc } from "./core.js";
import { scoreSpelling } from "./notation.js";

const letters = "CDEFGAB";
const staffOffset = (p) =>
  24 - ((p.octave - 4) * 7 + letters.indexOf(p.step) - 2) * 3;
const circle = (kind, x, y, size = 2) =>
  `<circle class="${kind}" cx="${x}" cy="${y}" r="${size}"/>`;
const line = (x1, y1, x2, y2, color = "currentColor") =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" fill="none"/>`;
const label = (x, y, content, size, className = "") =>
  `<text class="${className}" x="${x}" y="${y}" font-size="${size}" text-anchor="middle">${esc(content)}</text>`;

function drawNumber(token, spelling, x, y, beatWidth) {
  const mark = token.notation,
    digitY = y + 13;
  let svg = label(x, digitY, spelling.degree, 25, "jianpu-degree");
  if (spelling.accidental)
    svg += label(
      x - 14,
      digitY - 2,
      spelling.accidental === "flat" ? "♭" : "♯",
      18,
      "accidental",
    );
  // Duration dots sit to the right. Only octave dots belong to the vertical stack.
  const dotCount = (token.rawToken.match(/\./g) || []).length;
  for (let i = 0; i < dotCount; i++)
    svg += circle("duration-dot", x + 12 + i * 5, digitY - 7);
  for (let i = 0; i < mark.underscoreCount; i++)
    svg += line(x - 8, digitY + 4 + i * 4, x + 8, digitY + 4 + i * 4);
  for (let i = 0; i < Math.abs(spelling.octaveShift); i++) {
    const high = spelling.octaveShift > 0;
    const cy = high
      ? digitY - 24 - i * 6
      : digitY + 6 + mark.underscoreCount * 4 + i * 6;
    svg += circle(high ? "octave-high" : "octave-low", x, cy, 2.15);
  }
  for (let i = 1; i <= mark.dashCount; i++) {
    const center = x + beatWidth * i;
    svg += line(center - 5, digitY - 8, center + 5, digitY - 8);
  }
  return svg;
}

function drawStaff(token, p, x, y) {
  if (!p) {
    const d = token.durationBeats;
    const rest =
      d >= 4 ? "𝄻" : d >= 2 ? "𝄼" : d >= 1 ? "𝄽" : d >= 0.5 ? "𝄾" : "𝄿";
    return label(x, y + 19, rest, 22, "staff-rest");
  }
  const py = y + staffOffset(p),
    filled = token.durationBeats < 2;
  let svg = "";
  for (let ledger = y + 30; ledger <= py; ledger += 6)
    svg += line(x - 9, ledger, x + 9, ledger);
  for (let ledger = y - 6; ledger >= py; ledger -= 6)
    svg += line(x - 9, ledger, x + 9, ledger);
  svg += `<ellipse cx="${x}" cy="${py}" rx="5.6" ry="4" fill="${filled ? "currentColor" : "var(--paper)"}" stroke="currentColor" transform="rotate(-17 ${x} ${py})"/>`;
  if (token.durationBeats < 4) svg += line(x + 5, py, x + 5, py - 22);
  for (let l = 0; l < token.notation.underscoreCount; l++)
    svg += `<path d="M${x + 5} ${py - 22 + l * 5}q10 8 4 15" fill="none" stroke="currentColor"/>`;
  if (token.notation.dotted) svg += circle("duration-dot", x + 11, py - 2);
  if (p.alter)
    svg += label(
      x - 15,
      py + 5,
      (p.alter < 0 ? "♭" : "♯").repeat(Math.abs(p.alter)),
      16,
    );
  return svg;
}

export function describeTone(spelling, beats) {
  if (spelling.degree === 0) return `休止 · ${beats} 拍`;
  const octave =
    spelling.octaveShift === 0
      ? "中音"
      : (spelling.octaveShift > 0 ? "高" : "低") +
        Math.abs(spelling.octaveShift) +
        "个八度";
  const accidental =
    spelling.accidental === "sharp"
      ? "升"
      : spelling.accidental === "flat"
        ? "降"
        : "";
  return `${accidental}${spelling.degree} · ${octave} · ${spelling.name} · ${beats} 拍`;
}

export function renderSheet(project, measure, selected, staff, pitch) {
  const rows = project.voices.map((v) =>
    v.tokens
      .filter((t) => t.measureIndex === measure)
      .map((t) => {
        const midi = pitch(t);
        return {
          t,
          midi,
          spelling: scoreSpelling(project.meta.tonic, t.rawToken, midi),
        };
      }),
  );
  const span = rows.reduce(
    (n, row) =>
      row.reduce(
        (m, { t }) => Math.max(m, t.beatInMeasure + t.durationBeats),
        n,
      ),
    project.meta.beatsPerMeasure,
  );
  const shortest = Math.min(
    1,
    ...rows.flatMap((row) => row.map(({ t }) => t.durationBeats)),
  );
  const beatWidth = Math.max(625 / span, 28 / shortest),
    width = Math.max(800, Math.ceil(145 + span * beatWidth));
  let at = 0,
    svg = "";
  for (const [i, row] of rows.entries()) {
    let top = -29,
      bottom = 45;
    for (const { t, spelling } of row) {
      if (staff && spelling.pitch) {
        const pos = staffOffset(spelling.pitch);
        top = Math.min(top, pos - 30);
        bottom = Math.max(bottom, pos + 9);
      }
      if (!staff) {
        top = Math.min(top, -16 - Math.max(0, spelling.octaveShift) * 6);
        bottom = Math.max(
          bottom,
          25 +
            Math.max(0, -spelling.octaveShift) * 6 +
            t.notation.underscoreCount * 4,
        );
      }
    }
    const y = at - top + 10,
      next = y + bottom + 10;
    svg += label(
      38,
      y + 8,
      "声部" + ["一", "二", "三", "四"][i],
      15,
      "voice-name",
    );
    if (staff) {
      for (let l = 0; l < 5; l++)
        svg += line(82, y + l * 6, width - 20, y + l * 6, "#8d8390");
      svg += label(94, y + 19, "𝄞", 24);
    } else {
      svg += line(82, next - 1, width - 20, next - 1, "#dcd0c0");
    }
    for (const { t, midi, spelling } of row) {
      const x = 121 + t.beatInMeasure * beatWidth,
        sel = t.id === selected;
      const description = describeTone(spelling, t.durationBeats),
        tone = sel ? "#af431c" : "#413947";
      const attrs =
        midi === null
          ? 'role="img"'
          : `role="button" tabindex="0" data-note="${esc(t.id)}"`;
      svg += `<g ${attrs} aria-label="${esc(description)}" data-token="${esc(t.id)}" color="${tone}" fill="currentColor"><title>${esc(description)}</title><rect x="${x - 14}" y="${at + 2}" width="29" height="${next - at - 4}" rx="8" fill="${sel ? "#e9d1ac" : "transparent"}"/>`;
      svg += staff
        ? drawStaff(t, spelling.pitch, x, y)
        : drawNumber(t, spelling, x, y, beatWidth);
      svg += "</g>";
    }
    at = next;
  }
  return `<svg role="group" aria-label="${staff ? "五线谱" : "简谱"}" viewBox="0 0 ${width} ${at + 3}" style="display:block;width:100%;min-width:${Math.max(355, Math.round(width * 0.47))}px">${svg}</svg>`;
}
