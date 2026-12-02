import { $, esc, req, json, notice, download } from "./core.js";
import {
  parseJpwProject,
  readTextFile,
  buildMusicXml,
  buildMidiFile,
  renderMp3Blob,
  scoreSpelling,
} from "./notation.js";
import { renderSheet, describeTone } from "./score-sheet.js";
const names = ["声部一", "声部二", "声部三", "声部四"],
  timbres = ["亮音钢琴", "暖弦乐", "簧风琴", "晶体钟", "独奏合成"];
const fmt = (n) => Math.round(n * 100) / 100;
let doc,
  proj,
  measure = 0,
  selected = "",
  staff = true,
  history = [],
  sound = null,
  playTimer,
  dirty = false;
const demo = [
  ".StudioVoices=4",
  ".Voice",
  ...["1 3 5 3", "5, 1 3 1", "3, 5, 1 5,", "1, 1, 5, 1,"].map(
    (s) =>
      "|{C:3} " +
      s
        .split(" ")
        .map((x) => x + "{C:3}")
        .join(" "),
  ),
  "$",
  ...["2 4 6 5", "7, 2 4 3", "5, 7, 2 1", "5, 5, 1, 1,"].map(
    (s) =>
      "|{C:3} " +
      s
        .split(" ")
        .map((x) => x + "{C:3}")
        .join(" "),
  ),
  ".Words",
].join("\n");
function stop() {
  clearTimeout(playTimer);
  if (sound) {
    sound.close().catch(() => {});
    sound = null;
  }
}
function open(d) {
  const p = parseJpwProject(d.Source, d.Title);
  if (
    !p.voices.length ||
    !p.durationBeats ||
    p.meta.beatsPerMeasure < 1 ||
    p.meta.beatsPerMeasure > 32
  )
    throw Error("没有可识别的有效小节");
  stop();
  doc = d;
  doc.Changes ??= {};
  doc.Mix ??= Object.fromEntries(
    p.voices.map((v) => [
      v.id,
      { enabled: true, volumeDb: -4, instrumentId: 2000 + v.id },
    ]),
  );
  proj = p;
  history = [];
  selected = "";
  measure = 0;
  dirty = false;
  $("title").value = d.Title;
  $("bpm").value = d.BPM;
  render();
}
function pitch(t) {
  return doc.Changes[t.id] ?? t.midi;
}
function snap() {
  return {
    ...proj,
    meta: { ...proj.meta, title: $("title").value },
    voices: proj.voices.map((v) => ({
      ...v,
      events: v.events.map((e) => ({ ...e, midi: pitch(e) })),
    })),
  };
}
function enabled() {
  return proj.voices.filter((v) => doc.Mix[v.id]?.enabled).map((v) => v.id);
}
const timingShapes = new Map([
  [0.25, "__"],
  [0.375, "__."],
  [0.5, "_"],
  [0.75, "_."],
  [1, ""],
  [1.5, "."],
  [2, "-"],
  [3, "--"],
  [4, "---"],
]);
function adjacentPair(token) {
  if (!token || !doc.Source.includes(".StudioVoices=")) return null;
  const bar = proj.voices
    .find((v) => v.id === token.voiceId)
    .tokens.filter((t) => t.measureIndex === token.measureIndex);
  const i = bar.findIndex((t) => t.id === token.id),
    j = i + 1 < bar.length ? i + 1 : i - 1;
  if (j < 0) return null;
  return { token, neighbor: bar[j], i, j };
}
function showDuration(token) {
  const pair = adjacentPair(token),
    field = $("lengthField");
  field.hidden = !pair;
  field.style.display = pair ? "grid" : "none";
  if (!pair) return;
  const total = pair.token.durationBeats + pair.neighbor.durationBeats;
  $("noteLength").innerHTML = [...timingShapes.keys()]
    .filter((n) => timingShapes.has(total - n))
    .map((n) => '<option value="' + n + '">' + n + " 拍</option>")
    .join("");
  $("noteLength").value = String(token.durationBeats);
}
$("noteLength").onchange = () => {
  const token = proj.voices
      .flatMap((v) => v.tokens)
      .find((t) => t.id === selected),
    pair = adjacentPair(token);
  if (!pair) return;
  const duration = Number($("noteLength").value),
    other = token.durationBeats + pair.neighbor.durationBeats - duration;
  if (!timingShapes.has(duration) || !timingShapes.has(other))
    throw Error("两音时值无法分配");
  const pre = doc.Source.indexOf(".Voice\n") + 7,
    post = doc.Source.indexOf("\n.Words", pre);
  if (pre < 7 || post < 0) throw Error("此曲目不支持节奏编辑");
  const groups = doc.Source.slice(pre, post).split("\n$\n"),
    lines = groups[token.measureIndex].split("\n");
  let index = 0;
  lines[token.voiceId - 1] = lines[token.voiceId - 1].replace(
    /([#b]?[0-7][,']*)[_\.\-]*\{C:3\}/g,
    (raw, core) => {
      const k = index++;
      return k === pair.i
        ? core + timingShapes.get(duration) + "{C:3}"
        : k === pair.j
          ? core + timingShapes.get(other) + "{C:3}"
          : raw;
    },
  );
  groups[token.measureIndex] = lines.join("\n");
  const source =
    doc.Source.slice(0, pre) + groups.join("\n$\n") + doc.Source.slice(post);
  const next = parseJpwProject(source, doc.Title);
  history.push({ source: doc.Source });
  doc.Source = source;
  proj = next;
  dirty = true;
  stop();
  render();
  notice("已调整时值，当前小节保持四拍");
};
function render() {
  const count = Math.ceil(proj.durationBeats / proj.meta.beatsPerMeasure);
  const key = proj.meta.tonic;
  $("song").textContent = $("title").value;
  $("meta").textContent = "1 = " + key + " · " + proj.meta.timeSignature;
  $("page").textContent = "第 " + (measure + 1) + " / " + count + " 小节";
  $("previous").disabled = measure === 0;
  $("next").disabled = measure + 1 >= count;
  $("mode").textContent = staff ? "切换简谱" : "切换五线谱";
  $("sheet").innerHTML = renderSheet(proj, measure, selected, staff, pitch);
  const t = proj.voices.flatMap((v) => v.tokens).find((t) => t.id === selected);
  $("selection").textContent = t
    ? names[t.voiceId - 1] +
      " · " +
      describeTone(scoreSpelling(key, t.rawToken, pitch(t)), t.durationBeats) +
      " · MIDI " +
      pitch(t)
    : "点一个音符校订音高";
  $("lower").disabled = $("raise").disabled = !t;
  $("undo").disabled = !history.length;
  showDuration(t);
  $("voices").innerHTML = proj.voices
    .map((v) => {
      const mix = doc.Mix[v.id];
      return (
        '<div class="row item"><label><span><input type="checkbox" data-mix="enabled" data-v="' +
        v.id +
        '" ' +
        (mix.enabled ? "checked" : "") +
        "> " +
        names[v.id - 1] +
        '</span></label><select aria-label="音色" data-mix="instrumentId" data-v="' +
        v.id +
        '">' +
        timbres
          .map(
            (s, i) =>
              '<option value="' +
              (i + 2001) +
              '" ' +
              (mix.instrumentId === i + 2001 ? "selected" : "") +
              ">" +
              s +
              "</option>",
          )
          .join("") +
        '</select><input aria-label="声部音量" type="range" min="-30" max="0" data-mix="volumeDb" data-v="' +
        v.id +
        '" value="' +
        mix.volumeDb +
        '"><small>' +
        mix.volumeDb +
        " dB</small></div>"
      );
    })
    .join("");
}
function pick(e) {
  const g = e.target.closest("[data-note]");
  if (g) {
    selected = g.dataset.note;
    render();
  }
}
$("sheet").onclick = pick;
$("sheet").onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    pick(e);
  }
};
function edit(diff) {
  const t = proj.voices.flatMap((v) => v.tokens).find((t) => t.id === selected);
  if (!t) return;
  const prior = doc.Changes[selected];
  history.push({ id: selected, prior });
  doc.Changes[selected] = Math.min(127, Math.max(0, pitch(t) + diff));
  dirty = true;
  stop();
  render();
}
$("raise").onclick = () => edit(1);
$("lower").onclick = () => edit(-1);
$("undo").onclick = () => {
  const action = history.pop();
  if (action.source !== undefined) {
    doc.Source = action.source;
    proj = parseJpwProject(doc.Source, doc.Title);
    dirty = true;
    stop();
    render();
    return;
  }
  let { id, prior } = action;
  if (prior == null) delete doc.Changes[id];
  else doc.Changes[id] = prior;
  dirty = true;
  stop();
  render();
};
$("voices").onchange = (e) => {
  const { mix, v } = e.target.dataset;
  if (!mix) return;
  doc.Mix[v][mix] =
    mix === "enabled" ? e.target.checked : Number(e.target.value);
  dirty = true;
  stop();
  render();
};
$("previous").onclick = () => {
  stop();
  measure--;
  selected = "";
  render();
};
$("next").onclick = () => {
  stop();
  measure++;
  selected = "";
  render();
};
$("mode").onclick = () => {
  staff = !staff;
  render();
};
function bpm() {
  const v = Number($("bpm").value);
  if (v < 20 || v > 240 || !Number.isInteger(v))
    throw Error("速度须为 20–240 的整数");
  return v;
}
async function play(all) {
  stop();
  const ids = enabled(),
    tempo = bpm();
  if (!ids.length) throw Error("请选一个声部");
  const ctx = new AudioContext();
  sound = ctx;
  await ctx.resume();
  if (sound !== ctx) return;
  const start = measure * proj.meta.beatsPerMeasure,
    end = all ? proj.durationBeats : start + proj.meta.beatsPerMeasure;
  const now = ctx.currentTime + 0.035;
  for (const v of snap().voices.filter((v) => ids.includes(v.id))) {
    const m = doc.Mix[v.id];
    for (const e of v.events.filter(
      (e) => e.startBeats >= start && e.startBeats < end,
    )) {
      const osc = ctx.createOscillator(),
        g = ctx.createGain(),
        at = now + ((e.startBeats - start) * 60) / tempo,
        d = Math.max(0.02, (e.durationBeats * 60) / tempo);
      osc.type = ["triangle", "sine", "sawtooth", "sine", "triangle"][
        m.instrumentId - 2001
      ];
      osc.frequency.value = 440 * 2 ** ((e.midi - 69) / 12);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(
        0.11 * 10 ** (m.volumeDb / 20),
        at + 0.008,
      );
      g.gain.exponentialRampToValueAtTime(0.0001, at + d);
      osc.connect(g).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + d + 0.01);
    }
  }
  notice(all ? "正在从本节连播" : "正在播放本节");
  playTimer = setTimeout(
    () => {
      if (!all && $("loop").checked) {
        void play(false);
      } else {
        stop();
        notice("播放完毕");
      }
    },
    ((end - start) * 60000) / tempo + 150,
  );
}
$("play").onclick = () => play(false);
$("whole").onclick = () => play(true);
$("stop").onclick = () => {
  stop();
  notice("已停止");
};
async function list() {
  const rows = await req("/api/scores");
  $("library").innerHTML =
    '<option value="">选择乐谱</option>' +
    rows
      .map((r) => '<option value="' + r.ID + '">' + esc(r.Title) + "</option>")
      .join("");
  $("library").value = doc?.ID || "";
  return rows;
}
$("save").onclick = async () => {
  doc.Title = $("title").value.trim();
  doc.BPM = bpm();
  doc = await req("/api/scores", json("POST", doc));
  dirty = false;
  await list();
  render();
  notice("已保存 · 版本 " + doc.Revision);
};
$("title").oninput = () => {
  dirty = true;
  $("song").textContent = $("title").value;
};
$("bpm").oninput = () => {
  dirty = true;
  stop();
};
$("library").onchange = async () => {
  const id = $("library").value;
  if (!id) return;
  if (dirty && !confirm("打开其他曲目会放弃未保存的编辑，继续？")) {
    await list();
    return;
  }
  open(await req("/api/scores/" + id));
  notice("已打开乐谱");
};
$("upload").onchange = async () => {
  const f = $("upload").files[0];
  if (!f || (dirty && !confirm("放弃当前未保存的编辑并导入？"))) return;
  const raw = await readTextFile(f);
  const p = parseJpwProject(raw, f.name);
  open({
    Title: p.meta.title,
    Source: raw,
    BPM: Math.min(240, Math.max(20, Math.round(p.meta.bpm))),
  });
  dirty = true;
  $("library").value = "";
  notice("已导入，请保存到曲库");
};
for (const k of ["xml", "midi", "mp3"])
  $(k).onclick = async () => {
    const ids = enabled();
    if (!ids.length) throw Error("请选一个声部");
    const p = snap(),
      tempo = bpm();
    const btn = $(k);
    btn.disabled = true;
    try {
      const out =
        k === "mp3"
          ? await renderMp3Blob(p, ids, doc.Mix, tempo, (pct) =>
              notice("MP3 " + Math.round(pct) + "%"),
            )
          : new Blob([
              k === "xml"
                ? buildMusicXml(p, ids)
                : buildMidiFile(p, ids, doc.Mix, tempo),
            ]);
      download(
        out,
        p.meta.title + "." + { xml: "musicxml", midi: "mid", mp3: "mp3" }[k],
      );
      notice("已导出 " + k.toUpperCase());
    } finally {
      btn.disabled = false;
    }
  };
$("write").onclick = async () => {
  const title = $("newtitle").value.trim();
  if (!title) throw Error("请填写曲名");
  const voices = $("phrase")
    .value.trim()
    .split(/\n/)
    .map((line) => line.split("|").map((bar) => bar.trim().split(/\s+/)));
  if (
    voices.length > 4 ||
    voices[0].length > 128 ||
    voices.some((v) => v.length !== voices[0].length)
  )
    throw Error("各声部需要相同数量的小节，上限为 128 小节、4 个声部");
  for (const [i, v] of voices.entries())
    for (const [m, notes] of v.entries()) {
      let beats = 0;
      for (const token of notes) {
        const hit = /^[#b]?[0-7][,']*(_*|-*)(\.?)$/.exec(token);
        if (!hit) throw Error("无法读取音符 " + token);
        const shape = hit[1];
        beats +=
          (shape.includes("_") ? 1 / 2 ** shape.length : 1 + shape.length) *
          (hit[2] ? 1.5 : 1);
      }
      if (Math.abs(beats - 4) > 0.001)
        throw Error(
          "声部 " +
            (i + 1) +
            " 第 " +
            (m + 1) +
            " 小节合计 " +
            beats +
            " 拍，应为 4 拍",
        );
    }
  if (dirty && !confirm("放弃当前未保存的编辑？")) return;
  const blocks = voices[0].map((_, m) =>
    voices
      .map((v) => "|{C:3} " + v[m].map((n) => n + "{C:3}").join(" "))
      .join("\n"),
  );
  const source =
    "KeyAndMeters = {1=" +
    $("keyname").value +
    ", 4/4}\n.StudioVoices=" +
    voices.length +
    "\n.Voice\n" +
    blocks.join("\n$\n") +
    "\n.Words";
  open({ Title: title, Source: source, BPM: 92 });
  dirty = true;
  $("library").value = "";
  notice("新乐谱已生成，可试听、校订、保存");
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
const rows = await list();
open(
  rows.length
    ? await req("/api/scores/" + rows[0].ID)
    : { Title: "晨光练声曲", Source: demo, BPM: 92 },
);
$("library").value = doc.ID || "";
notice(
  rows.length ? "已恢复最近曲目" : "示范乐谱已就位，可直接点音、试听或保存",
);
