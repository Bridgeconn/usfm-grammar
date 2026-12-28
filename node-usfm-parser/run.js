const {USFMParser} = require("./src/index.js");
const {readFile} = require("fs/promises");

(async () => {
  await USFMParser.init();
  const simpleUSFM = "\\id GEN\n\\c 1\n\\p\n\\v 1 In the begining..\\v 2";
  const usfmParser = new USFMParser({ usfmString: simpleUSFM });
  const output = usfmParser.toUSJ();
  const usfm = usfmParser.usjToUsfm(output);
})();
