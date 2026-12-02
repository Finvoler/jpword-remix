import test from "node:test";
import assert from "node:assert/strict";
import {parseDegree, tokenToMidi, scoreSpelling} from "../../src/lib/music/numeric.ts";

test("octave spelling retains Chinese numbered notation, rests and the score's tonic", () => {
  const cases = [
    ["C","1,,",36,"C2",1,-2], ["C","7,",59,"B3",7,-1],
    ["C","1'",72,"C5",1,1], ["C","5''",91,"G6",5,2],
    ["C","2dd_",38,"D2",2,-2], ["C","d5_",55,"G3",5,-1],
    ["C","g2.",74,"D5",2,1], ["C","3gg",88,"E6",3,2],
    ["F","b3,",56,"A♭3",3,-1], ["Bb","1,",58,"B♭3",1,-1],
    ["Eb","b1",62,"E♭♭4",1,0], ["B","1'",83,"B5",1,1],
    ["C","0,,_",null,"休止",0,0],
  ];
  for(const [key,raw,midi,name,degree,octave] of cases){
    assert.equal(tokenToMidi(key,raw),midi,`${key}: ${raw}`);
    const written=scoreSpelling(key,raw,midi);
    assert.deepEqual([written.name,written.degree,written.octaveShift],[name,degree,octave]);
  }
});
test("semitone editing wraps scale degrees across octaves, undo recovers source spelling",()=>{
  for(const tonic of ["C","F","D","Eb","Bb","Gb","F#"]){
    const center=tokenToMidi(tonic,"1");
    assert.deepEqual([scoreSpelling(tonic,"1",center-1).degree,scoreSpelling(tonic,"1",center-1).octaveShift],[7,-1]);
    assert.equal(scoreSpelling(tonic,"7,",center).name,scoreSpelling(tonic,"1",center).name);
    for(let midi=0;midi<=127;midi++){
      const n=scoreSpelling(tonic,"1",midi);
      const core=(n.accidental==="flat"?"b":n.accidental==="sharp"?"#":"")+n.degree+(n.octaveShift<0?",":"'").repeat(Math.abs(n.octaveShift));
      assert.equal(tokenToMidi(tonic,core),midi);
      assert.equal((n.pitch.octave+1)*12+[0,2,4,5,7,9,11]["CDEFGAB".indexOf(n.pitch.step)]+n.pitch.alter,midi);
    }
  }
  assert.equal(parseDegree("0g").octaveShift,0);
});
