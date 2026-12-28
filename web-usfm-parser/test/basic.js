// const assert = require('assert');
// const {USFMParser} = require("../src/index");
import assert from 'assert'
import {USFM_VERSION} from '../src/utils/markers.js';
import {DOMParser} from '@xmldom/xmldom';
import {USFMParser, Filter} from '../src/index.js';
import {customMarkersExt} from './config.js';

const simpleUSFM = '\\id GEN\n\\c 1\n\\p\n\\v 1 In the begining..\\v 2';
const simpleUSJ = {
  type: 'USJ',
  version: '0.3.0',
  content: [
    { type: 'book', marker: 'id', code: 'GEN', content: [] },
    { type: 'chapter', marker: 'c', number: '1', sid: 'GEN 1' },
    { type: 'para', marker: 'p', content: [
        {type: 'verse', marker: 'v', number: 1 },
        "In the begining..",
        {type: 'verse', marker: 'v', number: 2 }
      ] }
  ]
}
describe("Sanity Check for the testing pipeline", () => {

  it("Parse, toUSJ and back toUSFM", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: simpleUSFM, markersExt: customMarkersExt});
    const output = usfmParser.toUSJ()
    assert.notStrictEqual(output, null, 'The result should not be null and no errors during conversion');

    const usfm = usfmParser.usjToUsfm(output)
    assert.notStrictEqual(usfm, null, 'The result should not be null and no errors during conversion');


  });
});

describe("USFMParser Object initialization", () => {
  before(async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
  });

  it("with USFM", () => {
    const usfmParser = new USFMParser({usfmString: simpleUSFM, markersExt: customMarkersExt});
    assert.strictEqual(usfmParser.usfm, simpleUSFM);
  });

  it("with USJ", () => {
    const usfmParser = new USFMParser({fromUsj: simpleUSJ, markersExt: customMarkersExt});
    assert.strictEqual(usfmParser.usj, simpleUSJ);
  });

  it("with USX", () => {
    const usx = new USFMParser({usfmString: simpleUSFM}).toUSX();
    const usfmParser = new USFMParser({fromUsx: usx});
    assert.strictEqual(usfmParser.usx, usx);
    assert.deepStrictEqual(usfmParser.errors, []);
  });

  it("with BibleNLP and book code", () => {
    const usfmParser = new USFMParser({
      fromBibleNlp: {vref: ["GEN 1:1", "EXO 1:1"], text: ["one", "two"]},
      bookCode: "EXO",
    });
    assert.ok(usfmParser.usfm.startsWith("\\id EXO"), usfmParser.usfm);
  });

  it("with options set to null or undefined", () => {
    const usfmParser = new USFMParser({
      usfmString: simpleUSFM, fromUsj: null, fromUsx: undefined, markersExt: null,
    });
    assert.strictEqual(usfmParser.usfm, simpleUSFM);
  });

  it("with nothing", () => {
    for (const args of [[], [{}]]) {
      assert.throws(() => new USFMParser(...args), {
        message: "Missing input! Either USFM, USJ, USX or BibleNLP is to be provided.",
      });
    }
  });

  it("with usfm and usj", () => {
    assert.throws(() => new USFMParser({usfmString: simpleUSFM, fromUsj: simpleUSJ}), {
      message: `Found more than one input!
Only one of USFM, USJ, USX or BibleNLP is supported in one object.`,
    });
  });

  it("with usj in place of USFM", () => {
    assert.throws(() => new USFMParser({usfmString: simpleUSJ}), {
      message: "Invalid input for USFM. Expected a string with \\ markups.",
    });
  });

  it("with usfm in place of USJ", () => {
    assert.throws(() => new USFMParser({fromUsj: simpleUSFM}), {
      message: "Invalid input for USJ. Expected USJ json object.",
    });
  });

  it("with an unknown option", () => {
    assert.throws(() => new USFMParser({usfmString: simpleUSFM, markers_ext: customMarkersExt}), {
      message: "Unknown option(s): markers_ext. " +
        "Supported options are: usfmString, fromUsj, fromUsx, fromBibleNlp, bookCode, markersExt.",
    });
  });

  it("with usj object in place of the options", () => {
    assert.throws(() => new USFMParser(simpleUSJ), /Unknown option\(s\): type, version, content/);
  });

  it("with an argument that is not an object", () => {
    for (const arg of [42, true, [simpleUSFM]]) {
      assert.throws(() => new USFMParser(arg), /Invalid argument! Expected an object/);
    }
  });

  describe("with the deprecated positional arguments", () => {
    it("USFM", () => {
      assert.strictEqual(new USFMParser(simpleUSFM).usfm, simpleUSFM);
    });

    it("USJ and markers.ext", () => {
      const usfmParser = new USFMParser(null, simpleUSJ, null, null, null, customMarkersExt);
      assert.strictEqual(usfmParser.usj, simpleUSJ);
      assert.ok(usfmParser.markerExtensions !== null);
    });

    it("USX", () => {
      const usx = new USFMParser(simpleUSFM).toUSX();
      assert.strictEqual(new USFMParser(null, null, usx).usx, usx);
    });

    it("BibleNLP and book code", () => {
      const usfmParser = new USFMParser(null, null, null,
          {vref: ["GEN 1:1", "EXO 1:1"], text: ["one", "two"]}, "EXO");
      assert.ok(usfmParser.usfm.startsWith("\\id EXO"), usfmParser.usfm);
    });

    it("usj in place of USFM", () => {
      assert.throws(() => new USFMParser(simpleUSJ, null, null, null, null, customMarkersExt), {
        message: "Invalid input for USFM. Expected a string with \\ markups.",
      });
    });
  });
});

describe("CRLF line endings", () => {
  const crlfUSFM = '\\id GEN test\r\n\\c 1\r\n\\p\r\n\\v 1 crlf text\r\n' +
    '\\v 2 more \\w word\\w* end\r\n\\q1 poem\r';
  it("are normalized and do not leak into outputs", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: crlfUSFM});
    assert.deepStrictEqual(usfmParser.errors, []);
    const lfParser = new USFMParser({usfmString: crlfUSFM.replace(/\r\n?/g, '\n')});
    assert.ok(!usfmParser.usfm.includes('\r'));
    const usj = usfmParser.toUSJ();
    assert.deepStrictEqual(usj, lfParser.toUSJ());
    assert.ok(!JSON.stringify(usj).includes('\\r'));
    assert.ok(!usfmParser.toUSX().toString().includes('\r'));
    assert.deepStrictEqual(usfmParser.toBibleNlpFormat().text,
        ['crlf text', 'more word end  poem']);
    assert.ok(!JSON.stringify(usfmParser.toList()).includes('\\r'));
    assert.ok(!usfmParser.usjToUsfm(usj).includes('\r'));
  });
});

describe("Generated USFM", () => {
  it("has \\usfm line followed by exactly one newline", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: '\\id GEN test\n\\c 1\n\\p\n\\v 1 one\n\\v 2 two\n'});
    for (const usfm of [
      new USFMParser({fromUsj: usfmParser.toUSJ()}).usfm,
      new USFMParser({fromUsx: usfmParser.toUSX()}).usfm,
    ]) {
      assert.match(usfm, /\\id GEN test\n\\usfm [\d.]+\n\\c 1/);
    }
    const nlpParser = new USFMParser({fromBibleNlp:
        {vref: ['GEN 1:1', 'GEN 1:'], text: ['one', 'tail']}});
    assert.ok(nlpParser.usfm.endsWith('\\v 1 one tail'), nlpParser.usfm);
  });

  it("collects warnings for multiple books in BibleNLP", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const nlpParser = new USFMParser({fromBibleNlp:
        {vref: ['GEN 1:1', 'EXO 1:1'], text: ['one', 'two']}});
    assert.strictEqual(nlpParser.warnings.length, 1);
  });
});

describe("USJ and USX to USFM", () => {
  // Kept identical to the python module's output
  const inputUSFM = "\\id GEN test\n\\c 1\n\\p\n\\v 1 The \\bk Acts\\bk* is \\w one\\w* \\w two\\w*\n" +
    '\\qt-s |sid="q1"\\*quoted\\qt-e |eid="q1"\\*\n' +
    '\\v 2 three \\fig cap|src="a.png"\\fig* end \\v 3 same line\n';
  const expectedUSFM = "\\id GEN test\n\\usfm 3.1.2\n\\c 1\n" +
    "\\p \\v 1 The \\bk Acts\\bk* is \\w one\\w* \\w two\\w*\n" +
    '\\qt-s |sid="q1"\\*quoted\\qt-e |eid="q1"\\*\n' +
    '\\v 2 three \\fig cap|src="a.png"\\fig* end \\v 3 same line\n';
  it("matches the python module's output", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: inputUSFM});
    assert.deepStrictEqual(usfmParser.errors, []);
    const expected = expectedUSFM.replace("3.1.2", USFM_VERSION);
    assert.strictEqual(new USFMParser({fromUsj: usfmParser.toUSJ()}).usfm, expected);
    assert.strictEqual(new USFMParser({fromUsx: usfmParser.toUSX()}).usfm, expected);
  });
});

describe("Quotes in attribute values", () => {
  const usj = {
    type: "USJ", version: "3.1.2", content: [
      {type: "book", marker: "id", code: "GEN", content: []},
      {type: "chapter", marker: "c", number: "1", sid: "GEN 1"},
      {type: "para", marker: "p", content: [
        {type: "verse", marker: "v", number: "1", sid: "GEN 1:1"},
        {type: "char", marker: "w", content: ["word"], lemma: '"lemma"'},
        " ",
        {type: "figure", marker: "fig", content: ["cap"], file: '"a.png"'},
        " ",
        {type: "ms", marker: "qt-s", sid: '"q1"'},
        "text",
      ]},
    ],
  };
  const usx = '<usx version="3.1.2"><book code="GEN" style="id"/>' +
    '<chapter number="1" style="c" sid="GEN 1"/><para style="p">' +
    '<verse number="1" style="v" sid="GEN 1:1"/>' +
    '<char style="w" closed="true" lemma="&quot;lemma&quot;">word</char> ' +
    '<figure style="fig" file="&quot;a.png&quot;">cap</figure> ' +
    '<ms style="qt-s" sid="&quot;q1&quot;"/>text</para></usx>';
  const expectedUSFM = "\\id GEN \n\\usfm 3.1.2\n\\c 1\n" +
    '\\p \\v 1 \\w word|lemma="lemma"\\w* \\fig cap|src="a.png"\\fig* ' +
    '\\qt-s |sid="q1"\\*text\n';
  it("are not written to USFM", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const expected = expectedUSFM.replace("3.1.2", USFM_VERSION);
    const usxElement = new DOMParser().parseFromString(usx, "text/xml").documentElement;
    for (const usfm of [
      new USFMParser({fromUsj: usj}).usfm,
      new USFMParser({fromUsx: usxElement}).usfm,
    ]) {
      assert.strictEqual(usfm, expected);
      assert.deepStrictEqual(new USFMParser({usfmString: usfm}).errors, []);
    }
  });
});

describe("Undeclared z markers", () => {
  const usfm = "\\id GEN\n\\c 1\n\\p\n\\v 1 text \\zfoo word\\zfoo* end\n\\zbar\n";
  const markersExt = "\\marker zfoo\n\\category char\n\n\\marker zbar\n\\category para\n";
  for (const api of ["toUSJ", "toUSX", "toList", "toBibleNlpFormat"]) {
    it(`give warnings in ${api}, unless declared in markers.ext`, async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
      let usfmParser = new USFMParser({usfmString: usfm});
      usfmParser[api]();
      assert.strictEqual(usfmParser.warnings.length, 2, JSON.stringify(usfmParser.warnings));
      for (const warning of usfmParser.warnings) {
        assert.ok(warning.startsWith("Encountered Undefined z node: (zNameSpaceUndefined"), warning);
        assert.ok(warning.endsWith("Use markers.ext to define user extended marker types."), warning);
      }
      usfmParser = new USFMParser({usfmString: usfm, markersExt: markersExt});
      usfmParser[api]();
      assert.deepStrictEqual(usfmParser.warnings, []);
    });
  }
});

describe("Line endings in BibleNLP text", () => {
  for (const verseText of ["one\r\ntwo", "one\rtwo", "one\ntwo", "one two"]) {
    it(`become a single space in ${JSON.stringify(verseText)}`, async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
      const usj = {
        type: "USJ", version: "3.1.2", content: [
          {type: "book", marker: "id", code: "GEN", content: []},
          {type: "chapter", marker: "c", number: "1", sid: "GEN 1"},
          {type: "para", marker: "p", content: [
            {type: "verse", marker: "v", number: "1", sid: "GEN 1:1"},
            verseText,
          ]},
        ],
      };
      const bibleNlp = new USFMParser({fromUsj: usj}).toBibleNlpFormat();
      assert.deepStrictEqual(bibleNlp, {text: ["one two"], vref: ["GEN 1:1"]});
    });
  }
});

describe("Spaces from input in generated USFM", () => {
  const inputUSFM = "\\id GEN test\n\\c 1\n\\p\n" +
    '\\v 1 text\\f +   \\fr 1.1 \\ft  two spaces\\f* and \\fig   cap|src="a.png"\\fig* end\n' +
    '\\v 2 b\\f +\\fr 1.2 \\ft no space\\f* see \\jmp  RSV|link-href="#x"\\jmp*\n  \n' +
    "\\v 3 c\n";
  const expectedUSFM = "\\id GEN test\n\\usfm 3.1.2\n\\c 1\n" +
    "\\p \\v 1 text\\f +   \\fr 1.1 \\fr*\\ft  two spaces\\ft*\\f* and " +
    '\\fig   cap|src="a.png"\\fig* end\n' +
    "\\v 2 b\\f +\\fr 1.2 \\fr*\\ft no space\\ft*\\f* see " +
    '\\jmp  RSV|link-href="#x"\\jmp*\n  \n' +
    "\\v 3 c\n";
  it("are kept as they are in the text", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: inputUSFM});
    assert.deepStrictEqual(usfmParser.errors, []);
    const usj = usfmParser.toUSJ();
    const expected = expectedUSFM.replace("3.1.2", USFM_VERSION);
    for (const usfm of [
      new USFMParser({fromUsj: usj}).usfm,
      new USFMParser({fromUsx: usfmParser.toUSX()}).usfm,
    ]) {
      assert.strictEqual(usfm, expected);
      assert.deepStrictEqual(new USFMParser({usfmString: usfm}).toUSJ(), usj);
    }
  });
});

describe("Line endings in text to USFM", () => {
  for (const verseText of ["one\r\ntwo", "one\rtwo", "one\ntwo"]) {
    it(`become a single LF for ${JSON.stringify(verseText)}`, async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
      const usj = {
        type: "USJ", version: "3.1.2", content: [
          {type: "book", marker: "id", code: "GEN", content: []},
          {type: "chapter", marker: "c", number: "1", sid: "GEN 1"},
          {type: "para", marker: "p", content: [
            {type: "verse", marker: "v", number: "1", sid: "GEN 1:1"},
            verseText,
          ]},
        ],
      };
      const usfm = new USFMParser({fromUsj: usj}).usfm;
      assert.ok(usfm.endsWith("\\v 1 one\ntwo\n"), JSON.stringify(usfm));
    });
  }
});

describe("Line endings in BibleNLP to USFM", () => {
  const cases = [
    ["one\r\ntwo", "one\ntwo"],
    ["one\rtwo", "one\ntwo"],
    ["one\ntwo", "one\ntwo"],
    ["one two", "one two"],
  ];
  for (const [verseText, expected] of cases) {
    it(`gives a single LF for ${JSON.stringify(verseText)}`, async () => {
      await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
      const usfmParser = new USFMParser({fromBibleNlp:
          {vref: ["GEN 1:1", "GEN 1:2"], text: [verseText, "three"]}});
      assert.strictEqual(usfmParser.usfm, `\\id GEN\n\\c 1\n\\p\n\\v 1 ${expected} \\v 2 three`);
    });
  }
});

describe("Custom marker names with a markers.ext", () => {
  const customNamesExt =
    '\\marker zpb\n\\category milestone\n\\description A custom milestone marker.\n';
  const usfm = '\\id GEN\n\\c 1\n\\p\n\\v 1 Alpha \\zpb |x-page="4"\\* beta.\n';

  it("are kept in usfm, generated USFM and error messages", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: usfm, markersExt: customNamesExt});
    assert.deepStrictEqual(usfmParser.errors, []);
    assert.strictEqual(usfmParser.usfm, usfm);

    const regenerated = new USFMParser({fromUsj: usfmParser.toUSJ(), markersExt: customNamesExt}).usfm;
    assert.ok(!regenerated.includes('custom'), regenerated);
    assert.ok(regenerated.includes('\\zpb'), regenerated);
    assert.deepStrictEqual(new USFMParser({usfmString: regenerated}).errors, []);

    const badParser = new USFMParser({usfmString: '\\zpb\\*\n' + usfm, markersExt: customNamesExt});
    assert.ok(badParser.errors.length > 0);
    assert.ok(!badParser.errors.join().includes('custom'), badParser.errors);
    assert.ok(badParser.errors.join().includes('\\zpb'), badParser.errors);
  });

  it("stay in sync when usjToUsfm replaces the document", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString: usfm, markersExt: customNamesExt});
    const usj = usfmParser.toUSJ();
    usj.content[2].content[2]['x-page'] = '5';
    usfmParser.usjToUsfm(usj);
    usfmParser.parseUSFM();
    assert.deepStrictEqual(usfmParser.errors, []);
    assert.strictEqual(usfmParser.toUSJ().content[2].content[2]['x-page'], '5');
  });

  it("are reported at the input's columns in errors", () => {
    for (const bad of [
      "\\id GEN\n\\c 1\n\\p\n\\v 1 A \\zpb\\* b \\qwerty c\n",
      "\\id GEN\n\\c 1\n\\p\n\\v 1 A \\zpb\\* b \\w c \\v 2 d\n",
    ]) {
      const withExt = new USFMParser({usfmString: bad, markersExt: customNamesExt}).errors;
      const withoutExt = new USFMParser({usfmString: bad}).errors;
      assert.ok(withExt.length > 0, 'expected a parse error');
      assert.deepStrictEqual(withExt, withoutExt);
    }
  });

  it("are left alone when the input itself has a customType_ name", () => {
    const cases = [
      ["\\customMS_zzz\\*\n\\id GEN\n\\c 1\n\\p\n\\v 1 x\n", "At 1:0, Error: \\customMS_zzz\\*"],
      ["\\id GEN\n\\c 1\n\\p\n\\v 1 A \\customMS_zzz\\* b \\qwerty c\n", "At 4:25, Error: \\qwerty c"],
    ];
    for (const [bad, firstError] of cases) {
      assert.strictEqual(new USFMParser({usfmString: bad}).errors[0], firstError);
      assert.strictEqual(
        new USFMParser({usfmString: bad, markersExt: customNamesExt}).errors[0], firstError);
    }
  });
});

describe("Filter.NOTES", () => {
  it("covers \\fm marks", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const parser = new USFMParser({usfmString:
      "\\id GEN\n\\c 1\n\\p\n\\v 1 Word\\f * \\ft note.\\f* one.\n" +
      "\\v 2 The earth\\fm *\\fm* was.\n"});
    assert.deepStrictEqual(parser.errors, []);
    const withoutNotes = JSON.stringify(parser.toUSJ(Filter.NOTES));
    assert.ok(!withoutNotes.includes('"fm"') && !withoutNotes.includes("*"), withoutNotes);
    const onlyNotes = parser.toUSJ(null, Filter.NOTES).content;
    assert.ok(onlyNotes.some((item) => item.marker === "fm"), JSON.stringify(onlyNotes));
  });
});

describe("USX ref elements", () => {
  it("carry style ref along with loc", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString:
        "\\id GEN test\n\\c 1\n\\p\n\\v 1 see \\ref Mark 1.1|loc=\"MRK 1:1\"\\ref* here\n"});
    assert.deepStrictEqual(usfmParser.errors, []);
    const refs = Array.from(usfmParser.toUSX().getElementsByTagName("ref"));
    assert.deepStrictEqual(
        refs.map((ref) => Array.from(ref.attributes).map((attr) => [attr.name, attr.value])),
        [[["style", "ref"], ["loc", "MRK 1:1"]]]);
  });
});

describe("USJ ref objects", () => {
  it("carry marker ref along with loc", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser({usfmString:
        "\\id GEN test\n\\c 1\n\\p\n\\v 1 see \\ref Mark 1.1|loc=\"MRK 1:1\"\\ref* here\n"});
    assert.deepStrictEqual(usfmParser.errors, []);
    const para = usfmParser.toUSJ().content[2];
    const refs = para.content.filter((item) => typeof item === "object" && item.type === "ref");
    assert.deepStrictEqual(refs,
        [{ type: "ref", marker: "ref", loc: "MRK 1:1", content: ["Mark 1.1"] }]);
  });
});

describe("Ref and fig in heading, title, intro and poetry paragraphs", () => {
  const inlines = [
    ["ref", "ref", "\\ref Ps. 1:2|loc=\"PSA 1:2\"\\ref*"],
    ["figure", "figure", "\\fig A picture|src=\"a.jpg\" size=\"col\" ref=\"1:1\"\\fig*"],
  ];
  const markers = [["mt1", true], ["ip", true], ["is1", true],
    ["s1", false], ["cd", false], ["d", false], ["q1", false]];
  for (const [usjType, usxTag, inline] of inlines) {
    for (const [marker, beforeChapter] of markers) {
      it(`keep ${usjType} inside \\${marker}`, async () => {
        await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
        const line = `\\${marker} See ${inline} here\n`;
        const usfm = "\\id PSA\n" + (beforeChapter ? line : "") + "\\c 1\n" +
          (beforeChapter ? "" : line) + "\\p\n\\v 1 a\n";
        const usfmParser = new USFMParser({usfmString: usfm});
        assert.deepStrictEqual(usfmParser.errors, []);
        const usj = usfmParser.toUSJ();
        const para = usj.content.find((item) => item.marker === marker);
        assert.deepStrictEqual(
            para.content.filter((item) => typeof item === "object").map((item) => item.type),
            [usjType]);
        assert.ok(!usj.content.some((item) => item.type === usjType));
        const found = Array.from(usfmParser.toUSX().getElementsByTagName(usxTag));
        assert.deepStrictEqual(found.map((el) => el.parentNode.getAttribute("style")), [marker]);
        assert.deepStrictEqual(new USFMParser({fromUsj: usj}).toUSJ(), usj);
      });
    }
  }
});

describe("Declared custom milestones in heading and intro paragraphs", () => {
  const ext = "\\marker zpb\n\\category milestone\n\\description A custom milestone marker.\n";
  const usfm = "\\id GEN\n" +
    "\\is1 Background \\zpb |x-page=\"4\"\\*\n" +
    "\\ip An \\zpb |x-page=\"5\"\\* introduction\n" +
    "\\c 1\n" +
    "\\s1 The \\zpb |x-page=\"6\"\\* Creation\n" +
    "\\zfoo A custom paragraph\n" +
    "\\p\n\\v 1 a\n";

  it("stay inside, and a custom paragraph after a heading stays outside", async () => {
    await USFMParser.init("./tree-sitter-usfm.wasm", "./web-tree-sitter.wasm");
    const usfmParser = new USFMParser(usfm, null, null, null, null, ext);
    assert.deepStrictEqual(usfmParser.errors, []);
    const usj = usfmParser.toUSJ();
    for (const marker of ["is1", "ip", "s1"]) {
      const para = usj.content.find((item) => item.marker === marker);
      assert.deepStrictEqual(
          para.content.filter((item) => typeof item === "object").map((item) => item.marker),
          ["zpb"]);
    }
    assert.deepStrictEqual(
        usj.content.filter((item) => item.type === "para").map((item) => item.marker),
        ["is1", "ip", "s1", "zfoo", "p"]);
    const usx = usfmParser.toUSX();
    const milestones = Array.from(usx.getElementsByTagName("ms"));
    assert.deepStrictEqual(
        milestones.map((el) => el.parentNode.getAttribute("style")), ["is1", "ip", "s1"]);
    const paras = Array.from(usx.getElementsByTagName("para"));
    assert.ok(paras.every((el) => el.parentNode.tagName === "usx"));
    assert.deepStrictEqual(new USFMParser(null, usj, null, null, null, ext).toUSJ(), usj);
  });
});

describe("Milestones after header and published chapter text", () => {
  const markersExt = "\\marker zpb\n\\category milestone\n\\description A custom milestone marker.\n";
  const milestones = {
    standard: { usfm: "\\ts\\*", usj: { type: "ms", marker: "ts" } },
    "declared custom": {
      usfm: "\\zpb |x-page=\"4\"\\*",
      usj: { type: "ms", marker: "zpb", "x-page": "4" },
    },
  };

  for (const [name, ms] of Object.entries(milestones)) {
    it(`${name}: stay outside \\h, \\toc, \\toca and \\cp, and are not lost`, async () => {
      const usfm = "\\id GEN\n" +
        `\\h Genesis ${ms.usfm}\n` +
        `\\toc1 The Book of Genesis ${ms.usfm}\n` +
        `\\toca1 Genesis Alternate ${ms.usfm}\n` +
        "\\c 1\n" +
        `\\cp A ${ms.usfm}\n` +
        "\\p\n\\v 1 a\n";
      const usfmParser = new USFMParser({ usfmString: usfm, markersExt });
      assert.deepStrictEqual(usfmParser.errors, []);
      const usj = usfmParser.toUSJ();
      assert.deepStrictEqual(
          usj.content.map((item) => item.type),
          ["book", "para", "ms", "para", "ms", "para", "ms", "chapter", "ms", "para"]);
      for (const index of [2, 4, 6, 8]) {
        assert.deepStrictEqual(usj.content[index], ms.usj);
      }
      assert.strictEqual(usj.content[7].pubnumber, "A");
      const usx = usfmParser.toUSX();
      assert.deepStrictEqual(
          Array.from(usx.getElementsByTagName("ms")).map((el) => el.parentNode.tagName),
          ["usx", "usx", "usx", "usx"]);

      // the regenerated USFM puts each milestone on a line of its own, so the
      // text before it gains a newline; everything else must be the same
      const usjAgain = new USFMParser({ fromUsj: usj, markersExt }).toUSJ();
      for (const index of [1, 3, 5]) {
        const para = usjAgain.content[index];
        para.content = para.content.map((text) => text.replace(/\n$/, ""));
      }
      assert.deepStrictEqual(usjAgain, usj);
    });

    for (const marker of ["h", "toc1", "toca1", "cp"]) {
      it(`${name}: is an error in the middle of \\${marker}`, async () => {
        const line = `\\${marker} A ${ms.usfm} B\n`;
        const usfm = "\\id GEN\n" + (marker === "cp" ? `\\c 1\n${line}` : `${line}\\c 1\n`) +
          "\\p\n\\v 1 a\n";
        assert.ok(new USFMParser({ usfmString: usfm, markersExt }).errors.length > 0);
      });
    }
  }
});
