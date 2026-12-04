import assert from "assert";
import fs from "node:fs";
import Ajv from "ajv";
import {
  allUsfmFiles,
  initialiseParser,
  isValidUsfm,
  excludeUSJs,
  findAllMarkers,
  generateUSFMFromUSJ,
  TEST_DIR,
} from "./config.js";
import {USFMParser, Filter} from "../src/index.js";

// Cache for parsed USFM files and their generated USJ to avoid repeated parsing. Not a testing vioaltion cause tests read the same usfm in, and are checking several things against usj out
const parsedCache = new Map();

// Setup function to populate the cache
before(async function () {
  // Increase timeout to handle the parsing of many files
  this.timeout(90_000); // 90 seconds timeout
  console.log("Initializing USJ test cache...");
  const schemaStr = fs.readFileSync("../schemas/usj.js", "utf8");
  const schema = JSON.parse(schemaStr);
  parsedCache.set("ajvSchema", schema);
  for (const filepath of allUsfmFiles) {
    if (isValidUsfm[filepath]) {
      try {
        const {testParser, markersExt} = await initialiseParser(filepath);
        const usj = testParser.toUSJ();
        parsedCache.set(filepath, {
          parser: testParser,
          usj,
          usfm: testParser.usfm,
          markersExt,
        });
      } catch (error) {
        console.error(`Failed to pre-parse ${filepath}: ${error.message}`);
      }
    }
  }
  console.log(`Cached ${parsedCache.size} USFM files for testing`);
});

beforeEach(() => {
  if (global.gc) {
    global.gc();
  }
});

describe("Check successful USFM-USJ conversion for positive samples", () => {
  allUsfmFiles.forEach(function (value) {
    if (isValidUsfm[value]) {
      it(`Convert ${value} to USJ`, async (inputUsfmPath = value) => {
        const cached = parsedCache.get(value);
        assert(cached, `File ${value} should be in cache`);

        const usj = cached.usj;
        assert(usj instanceof Object);
        assert.strictEqual(usj["type"], "USJ");
        assert.strictEqual(usj["version"], "3.1.2");
        assert.strictEqual(usj.content[0].type, "book");
        assert.strictEqual(usj.content[0].marker, "id");
      });
    }
  });
});

// Samples where we keep the vid on table rows, while the testsuite has it on the table
const vidOnTableRowFiles = [
  `${TEST_DIR}/bugfixes/tcc/origin.usfm`,
  `${TEST_DIR}/bugfixes/thc/origin.usfm`,
  `${TEST_DIR}/paratextTests/MissingColumnInTable/origin.usfm`,
  `${TEST_DIR}/specExamples/table/origin.usfm`,
];

describe("Compare generated USJ with testsuite sample", () => {
  allUsfmFiles.forEach(function (filepath) {
    const usjPath = filepath.replace(".usfm", ".json");
    if (isValidUsfm[filepath] && !excludeUSJs.includes(usjPath) &&
        !vidOnTableRowFiles.includes(filepath)) {
      it(`Compare generated USJ to ${usjPath}`, function () {
        compareUsjWithTestsuiteSample(this, filepath);
      });
    }
  });
});

describe("Compare generated USJ with testsuite sample, ignoring vid", () => {
  // For samples where we differ from the testsuite only in the vid placement on tables
  vidOnTableRowFiles.forEach(function (filepath) {
    const usjPath = filepath.replace(".usfm", ".json");
    if (isValidUsfm[filepath] && !excludeUSJs.includes(usjPath)) {
      it(`Compare generated USJ to ${usjPath}, ignoring vid`, function () {
        compareUsjWithTestsuiteSample(this, filepath, true);
      });
    }
  });
});

describe("Test USFM-USJ-USFM roundtripping", () => {
  allUsfmFiles.forEach(function (filepath) {
    if (isValidUsfm[filepath]) {
      it(`Roundtrip ${filepath} via USJ`, function () {
        const cached = parsedCache.get(filepath);
        assert(cached, `File ${filepath} should be in cache`);

        const usj = cached.usj;
        const originalUsfm = cached.usfm;

        const generatedUSFM = generateUSFMFromUSJ(usj, {
          markersExt: cached.markersExt,
        });

        assert.strictEqual(typeof generatedUSFM, "string");
        assert(generatedUSFM.startsWith("\\id"));

        const inputMarkers = findAllMarkers(originalUsfm);
        const finalMarkers = findAllMarkers(generatedUSFM);

        assert.deepStrictEqual(
          inputMarkers,
          finalMarkers,
          `Markers in input and generated USFMs differ`
        );
      });
    }
  });
});

describe("Ensure all markers are in USJ", () => {
  allUsfmFiles.forEach(function (filepath) {
    if (isValidUsfm[filepath]) {
      it(`Check for markers of ${filepath} in USJ`, function () {
        const cached = parsedCache.get(filepath);
        assert(cached, `File ${filepath} should be in cache`);

        const usj = cached.usj;
        const originalUsfm = cached.usfm;

        const inputMarkers = [...new Set(findAllMarkers(originalUsfm, true))];
        const allUSJTypes = getTypes(usj);

        assert.deepStrictEqual(
          inputMarkers,
          allUSJTypes,
          `Markers in input and generated USJ differ. In: ${inputMarkers}, USJ: ${allUSJTypes}\nUSJ content: ${JSON.stringify(usj)}`,
        );
      });
    }
  });
});

describe("Validate USJ against schema", () => {
  // Test generated USJ against USJ schema
  // const ajv = new Ajv();
  // const schemaStr = fs.readFileSync("../schemas/usj.js", "utf8");
  const ajv = new Ajv();
  const schema = parsedCache;
  const validate = ajv.compile(schema);

  allUsfmFiles.forEach(function (value) {
    if (isValidUsfm[value]) {
      it(`Validate USJ generated from ${value}`, async () => {
        const cached = parsedCache.get(value);
        assert(cached, `File ${value} should be in cache`);

        const usj = cached.usj;
        assert(validate(usj), JSON.stringify(validate.errors, null, 2));
      });
    }
  });
});

describe("Test Exclude Marker option", () => {
  // Test Exclude Maker option by checking markers in the USJ
  const excludeTests = [
    ["v", "c"],
    Filter.PARAGRAPHS,
    [...Filter.TITLES, ...Filter.BOOK_HEADERS],
  ];
  excludeTests.forEach(function (exList) {
    allUsfmFiles.forEach(function (filepath) {
      if (isValidUsfm[filepath]) {
        it(`Exclude ${exList.slice(0, 5)} from ${filepath}`, async function () {
          const cached = parsedCache.get(filepath);
          assert(cached, `File ${filepath} should be in cache`);

          // For exclude tests, we need to regenerate the USJ with specific options
          const parser = cached.parser;
          const usj = parser.toUSJ(exList);

          const allUSJTypes = getTypes(usj);
          let types = new Set(allUSJTypes);
          let intersection = exList.filter((value) => types.has(value));
          assert.deepStrictEqual(intersection, []);
        });
      }
    });
  });
});

describe("Test Include Marker option", () => {
  const includeTests = [
    ["v", "c"],
    Filter.PARAGRAPHS,
    [...Filter.TITLES, ...Filter.BOOK_HEADERS],
  ];

  includeTests.forEach(function (inList) {
    allUsfmFiles.forEach(function (filepath) {
      if (isValidUsfm[filepath]) {
        it(`Include ${inList.slice(0, 5)} in ${filepath}`, async function () {
          const cached = parsedCache.get(filepath);
          assert(cached, `File ${filepath} should be in cache`);

          // For include tests, we need to regenerate the USJ with specific options
          const parser = cached.parser;
          const usj = parser.toUSJ(null, inList);

          let allUSJTypes = getTypes(usj, false);
          assert(
            allUSJTypes.every((element) => inList.includes(element)),
            allUSJTypes
          );
        });
      }
    });
  });
});

describe("Try invalid USJ", () => {
  it("without type", async () => {
    const usj = {"some key": "qwerty", content: []};
    try {
      const testParser = new USFMParser({fromUsj: usj});
    } catch (err) {
      assert.strictEqual(
        "Invalid input for USJ. Expected USJ json object.",
        err.message
      );
    }
  });

  it("interger", () => {
    const usj = {type: "para", content: [1, 2, 3]};
    try {
      const testParser = new USFMParser({fromUsj: usj});
    } catch (err) {
      assert.strictEqual(
        "Invalid input for USJ. Expected USJ json object.",
        err.message
      );
    }
  });

  it("content with array", () => {
    const usj = {"some key": "qwerty", content: [["test", "test", "test"]]};
    try {
      const testParser = new USFMParser({fromUsj: usj});
    } catch (err) {
      assert.strictEqual(
        "Invalid input for USJ. Expected USJ json object.",
        err.message
      );
    }
  });
});

function compareUsjWithTestsuiteSample(testContext, filepath, ignoreVid = false) {
  /* Compare the generated USJ with the origin.json in test suite */
  const usjPath = filepath.replace(".usfm", ".json");
  const cached = parsedCache.get(filepath);
  assert(cached, `File ${filepath} should be in cache`);
  let fileData = null;
  try {
    fileData = fs.readFileSync(usjPath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") {
      testContext.skip();
    }
    throw err;
  }

  const generatedUSJ = JSON.parse(JSON.stringify(cached.usj)); // Deep clone to avoid modifying cached object
  const testsuiteUSJ = JSON.parse(fileData);

  addRefMarker(testsuiteUSJ);
  stripDefaultAttribValue(testsuiteUSJ);
  removeNewlinesInText(testsuiteUSJ);
  stripTextValue(testsuiteUSJ);
  removeNewlinesInText(generatedUSJ);
  stripTextValue(generatedUSJ);
  if (ignoreVid) {
    removeVid(generatedUSJ);
    removeVid(testsuiteUSJ);
  }

  assert.deepEqual(generatedUSJ, testsuiteUSJ);
}

function addRefMarker(usjObj) {
  /* The testsuite samples have no marker on ref objects. We write marker "ref" on them,
     like style="ref" on USX ref elements. So adding it just for comparison */
  if (usjObj["type"] === "ref" && !usjObj.hasOwnProperty("marker")) {
    usjObj["marker"] = "ref";
  }
  if (usjObj.hasOwnProperty("content")) {
    usjObj["content"].forEach((item) => {
      if (typeof item === "object") {
        addRefMarker(item);
      }
    });
  }
}

function removeVid(usjObj) {
  /* Drop the vid attributes, for comparisons that are vid agnostic */
  delete usjObj["vid"];
  if (usjObj.hasOwnProperty("content")) {
    usjObj["content"].forEach((item) => {
      if (typeof item === "object") {
        removeVid(item);
      }
    });
  }
}

function stripTextValue(usjObj) {
  /* Trailing and preceding space handling can be different between tcdocs and our logic.
       Strip both before comparison */
  if (usjObj.hasOwnProperty("content")) {
    usjObj["content"].forEach((item, index) => {
      if (typeof item === "string") {
        usjObj["content"][index] = item.trim(); // Strip spaces from strings
      } else {
        stripTextValue(item); // Recursively handle nested objects
      }
    });
    // there will be difference in number of white space only text snippets
    usjObj["content"] = usjObj["content"].filter((item) => item !== "");
  }
}

function removeNewlinesInText(usjDict) {
  /* The test samples in testsuite do not preserve new lines. But we do in usfm-grammar.
       So removing them just for comparison */
  if (usjDict.hasOwnProperty("content")) {
    usjDict["content"].forEach((item, index) => {
      if (typeof item === "string") {
        // Replace newlines with spaces
        usjDict["content"][index] = item.replace(/\n/g, " ");
        // Replace multiple spaces with a single space
        usjDict["content"][index] = usjDict["content"][index].replace(
          /\s+/g,
          " "
        );
      } else {
        removeNewlinesInText(item); // Recursively handle nested dictionaries
      }
    });
  }
}

function stripDefaultAttribValue(usjDict) {
  /* The USX samples in test suite have space in lemma values when given as default attribute */
  if (usjDict.hasOwnProperty("content")) {
    usjDict["content"].forEach((item) => {
      if (typeof item === "object" && !Array.isArray(item)) {
        if (item["type"] === "char" && item["marker"] === "w") {
          if (item.hasOwnProperty("lemma")) {
            item["lemma"] = item["lemma"].trim(); // Strip spaces from 'lemma'
          }
        }
        stripDefaultAttribValue(item); // Recursively handle nested dictionaries
      }
    });
  }
}

function getTypes(element, keepNumber = true) {
  // Recursive function to find all keys in the dict output
  let types = [];
  if (typeof element === "string") {
    return types; // Return empty array if element is a string
  } else {
    if ("marker" in element) {
      types.push(element.marker);
    }
    if (element.type === "ref") {
      types.push("ref");
    } else if (element.type === "list") {
      types.push("list-s");
    }
    if ("altnumber" in element) {
      if (element.marker === "c") {
        types.push("ca");
      } else {
        types.push("va");
      }
    }
    if ("pubnumber" in element) {
      if (element.marker === "c") {
        types.push("cp");
      } else {
        types.push("vp");
      }
    }
    if ("category" in element) {
      types.push("cat");
    }
    if ("content" in element) {
      element.content.forEach((item) => {
        types = types.concat(getTypes(item)); // Recursively get types from content
      });
    }
  }
  if (element.type === "list") {
    types.push("list-e");
  }
  let uniqueTypes = [...new Set(types)];
  if (!keepNumber) {
    uniqueTypes = uniqueTypes.map((item) => item.replace(/\d+$/, ""));
  }
  return uniqueTypes;
}

describe("Test filtering of custom z-namespace markers", () => {
  // The z-markers are filtered as one group, under the name "user-extension"
  const customMarkersFile = "../tests/bugfixes/custom_markers/origin.usfm";
  const znsLists = [Filter.ZNAMESPACES, ["user-extension"]];

  znsLists.forEach(function (exList) {
    it(`Exclude ${exList} from ${customMarkersFile}`, async function () {
      const {testParser} = await initialiseParser(customMarkersFile);
      const usj = testParser.toUSJ([...exList]);
      const allUSJTypes = getTypes(usj);
      assert(allUSJTypes.length > 0, "Expected non z-markers to be retained");
      allUSJTypes.forEach((marker) => {
        assert(!marker.startsWith("z"), `${marker} should have been excluded`);
      });
    });
  });

  znsLists.forEach(function (inList) {
    it(`Include only ${inList} in ${customMarkersFile}`, async function () {
      const {testParser} = await initialiseParser(customMarkersFile);
      const usj = testParser.toUSJ(null, [...inList]);
      const allUSJTypes = getTypes(usj);
      assert(allUSJTypes.length > 0, "Expected the z-markers to be retained");
      allUSJTypes.forEach((marker) => {
        assert(marker.startsWith("z"), `${marker} should have been filtered out`);
      });
    });
  });
});

describe("Test that Filter members are not mutated", () => {
  // Filter members are shared arrays; toUSJ used to push 'list-s/e' onto the caller's array
  const sampleFile = "../tests/bugfixes/custom_markers/origin.usfm";

  it(`Filter.LISTS stays unchanged across repeated toUSJ calls`, async function () {
    const before = [...Filter.LISTS];
    assert(before.length > 0, "Filter.LISTS should be defined and non-empty");
    for (let i = 0; i < 3; i++) {
      const {testParser: p1} = await initialiseParser(sampleFile);
      p1.toUSJ(null, Filter.LISTS);
      const {testParser: p2} = await initialiseParser(sampleFile);
      p2.toUSJ(Filter.LISTS, null);
    }
    assert.deepStrictEqual([...Filter.LISTS], before);
  });

  it(`A caller's own array stays unchanged across toUSJ calls`, async function () {
    const myMarkers = ["list-s", "p"];
    const {testParser} = await initialiseParser(sampleFile);
    testParser.toUSJ(null, myMarkers);
    assert.deepStrictEqual(myMarkers, ["list-s", "p"]);
  });
});

describe("Test that filtering does not mutate the input USJ", () => {
  // Filters must return a new tree, leaving the caller's USJ object as it was
  const sampleFile = "../tests/specExamples/chapter-verse/origin.usfm";

  it(`Filter.keepOnly leaves the input USJ untouched`, async function () {
    const {testParser} = await initialiseParser(sampleFile);
    const usj = testParser.toUSJ();
    const before = JSON.parse(JSON.stringify(usj));
    const kept = Filter.keepOnly(usj, [...Filter.BCV, "USJ"]);
    assert.deepStrictEqual(usj, before, "input USJ was modified");
    assert.notDeepStrictEqual(kept, usj, "filtering should have changed something");
  });

  it(`Filter.remove leaves the input USJ untouched`, async function () {
    const {testParser} = await initialiseParser(sampleFile);
    const usj = testParser.toUSJ();
    const before = JSON.parse(JSON.stringify(usj));
    const removed = Filter.remove(usj, [...Filter.PARAGRAPHS]);
    assert.deepStrictEqual(usj, before, "input USJ was modified");
    assert.notDeepStrictEqual(removed, usj, "filtering should have changed something");
  });

  it(`keepOnly still drops ca/cp/va/vp when they are not included`, async function () {
    const {testParser} = await initialiseParser(sampleFile);
    const usj = testParser.toUSJ();
    assert(JSON.stringify(usj).includes("altnumber"), "sample should have altnumber");
    const kept = Filter.keepOnly(usj, [...Filter.BCV, "USJ"]);
    assert(!JSON.stringify(kept).includes("altnumber"), "altnumber should be dropped");
    const keptWithCa = Filter.keepOnly(usj, [...Filter.BCV, "ca", "va", "USJ"]);
    assert(JSON.stringify(keptWithCa).includes("altnumber"), "altnumber should be kept");
  });
});

describe("Test that filtering deep copies non-primitive values", () => {
  // Real USJ only holds strings beside `content`, so this guards the general case:
  // no object reachable from the output may be shared with the input.
  const makeUsj = () => ({
    type: "USJ",
    version: "3.1",
    content: [
      {type: "para", marker: "p", meta: {nested: ["a"]}, content: ["some text"]},
    ],
  });

  it(`Filter.keepOnly does not share nested objects with the input`, function () {
    const usj = makeUsj();
    const kept = Filter.keepOnly(usj, ["p", "USJ"]);
    kept.content[0].meta.nested.push("mutated");
    assert.deepStrictEqual(usj.content[0].meta.nested, ["a"], "input was reached");
  });

  it(`Filter.remove does not share nested objects with the input`, function () {
    const usj = makeUsj();
    const removed = Filter.remove(usj, ["rem"]);
    removed.content[0].meta.nested.push("mutated");
    assert.deepStrictEqual(usj.content[0].meta.nested, ["a"], "input was reached");
  });
});
