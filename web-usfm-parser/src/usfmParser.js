import { Parser, Language, Query } from './web-tree-sitter/web-tree-sitter.js';
import { initRuntime } from './treeSitterRuntime.js';
import USFMGenerator from './usfmGenerator.js';
import USJGenerator from './usjGenerator.js';
import ListGenerator from './listGenerator.js';
import USXGenerator from './usxGenerator.js';
import { ORIGINAL_VREF } from './utils/vrefs.js';
import { Filter } from './filters.js';
import ExtensionReader from './markersExtReader.js';

class USFMParser {
  static CONSTRUCTOR_OPTIONS = [
    'usfmString', 'fromUsj', 'fromUsx', 'fromBibleNlp', 'bookCode', 'markersExt',
  ];

  static language = null;
  static async init(
    grammarPath = 'node_modules/usfm-grammar/tree-sitter-usfm.wasm',
    parserPath = 'node_modules/usfm-grammar/web-tree-sitter.wasm',
  ) {
    await initRuntime(parserPath);
    USFMParser.language = await Language.load(grammarPath);
  }

  /**
   * Create a parser from exactly one of the input formats.
   *
   * @param {Object} options
   * @param {string} [options.usfmString] - USFM text.
   * @param {Object} [options.fromUsj] - USJ object.
   * @param {Element} [options.fromUsx] - USX root element.
   * @param {Object} [options.fromBibleNlp] - Bible NLP object, {vref: [...], text: [...]}.
   * @param {string} [options.bookCode] - Book to take from a Bible NLP input that has many books.
   * @param {string} [options.markersExt] - Contents of a markers.ext file, for custom markers.
   *
   * @example
   * new USFMParser({ usfmString: usfm });
   * new USFMParser({ fromUsx: usx });
   * new USFMParser({ usfmString: usfm, markersExt });
   * new USFMParser({ fromBibleNlp: bibleNlp, bookCode: 'GEN' });
   *
   * The older positional form,
   * new USFMParser(usfmString, fromUsj, fromUsx, fromBibleNlp, bookCode, markersExt),
   * is still accepted, but is deprecated.
   */
  constructor(...args) {
    const {
      usfmString, fromUsj, fromUsx, fromBibleNlp, bookCode, markersExt,
    } = USFMParser.readConstructorArgs(args);
    this.syntaxTree = null;
    this.errors = [];
    this.warnings = [];
    this.markerExtensions = null;
    this.usfmForParser = null;

    let inputsGiven = 0;
    if (usfmString !== null) {
      inputsGiven += 1;
    }
    if (fromUsj !== null) {
      inputsGiven += 1;
    }
    if (fromUsx !== null) {
      inputsGiven += 1;
    }
    if (fromBibleNlp !== null) {
      inputsGiven += 1;
    }

    if (inputsGiven > 1) {
      throw new Error(`Found more than one input!
Only one of USFM, USJ, USX or BibleNLP is supported in one object.`);
    }
    if (inputsGiven === 0) {
      throw Error(
        'Missing input! Either USFM, USJ, USX or BibleNLP is to be provided.',
      );
    }

    if (usfmString !== null) {
      if (
        typeof usfmString !== 'string' ||
        !usfmString.trim().startsWith('\\')
      ) {
        throw new Error(
          'Invalid input for USFM. Expected a string with \\ markups.',
        );
      }
      // Normalize CRLF/CR line endings to LF
      this.usfm = usfmString.replace(/\r\n?/g, '\n');
    } else if (fromUsj !== null) {
      this.usj = fromUsj;
      this.usfm = this.convertUSJToUSFM();
    } else if (fromUsx !== null) {
      this.usx = fromUsx;
      this.usfm = this.convertUSXToUSFM();
    } else if (fromBibleNlp !== null) {
      this.bibleNlp = fromBibleNlp;
      this.usfm = this.convertBibleNLPtoUSFM(bookCode);
    }

    // Custom markers get their type prefix only in the text that is parsed,
    // so this.usfm keeps the marker names the input used
    this.usfmForParser = this.usfm;
    if (markersExt !== null) {
      this.markerExtensions = new ExtensionReader();
      this.markerExtensions.readToObject(markersExt);
      if (Object.keys(this.markerExtensions.extensions).length > 0) {
        this.usfmForParser = this.markerExtensions.replaceCustomMarkers(this.usfm);
      }
    }

    this.parser = null;
    this.initializeParser();

    this.parseUSFM();
  }

  static readConstructorArgs(args) {
    // Legacy positional form: the first argument is the USFM string or null,
    // or more than one argument is given
    const [first] = args;
    if (args.length > 1 || first === null || typeof first === 'string') {
      const [
        usfmString = null, fromUsj = null, fromUsx = null,
        fromBibleNlp = null, bookCode = null, markersExt = null,
      ] = args;
      return { usfmString, fromUsj, fromUsx, fromBibleNlp, bookCode, markersExt };
    }
    const options = first === undefined ? {} : first;
    if (typeof options !== 'object' || Array.isArray(options)) {
      throw new Error(
        'Invalid argument! Expected an object like { usfmString }, { fromUsj }, ' +
          '{ fromUsx } or { fromBibleNlp }.',
      );
    }
    const unknown = Object.keys(options).filter(
      (key) => !USFMParser.CONSTRUCTOR_OPTIONS.includes(key),
    );
    if (unknown.length > 0) {
      throw new Error(
        `Unknown option(s): ${unknown.join(', ')}. ` +
          `Supported options are: ${USFMParser.CONSTRUCTOR_OPTIONS.join(', ')}.`,
      );
    }
    return Object.fromEntries(USFMParser.CONSTRUCTOR_OPTIONS.map(
      (key) => [key, options[key] === undefined ? null : options[key]],
    ));
  }

  initializeParser() {
    if (!USFMParser.language) {
      throw new Error(
        'USFMParser not initialized. Call USFMParser.init() before creating instances.',
      );
    }
    this.parser = new Parser();
    this.parser.setLanguage(USFMParser.language);
    this.parserOptions = Parser.Options = {
      bufferSize: 1024 * 1024,
    };
  }

  toSyntaxTree() {
    return this.syntaxTree.toString();
  }

  toUSJ(
    excludeMarkers = null,
    includeMarkers = null,
    ignoreErrors = false,
    combineTexts = true,
  ) {
    this.usj = this.convertUSFMToUSJ(
      (excludeMarkers = excludeMarkers),
      (includeMarkers = includeMarkers),
      (ignoreErrors = ignoreErrors),
      (combineTexts = combineTexts),
    );
    return this.usj;
  }

  usjToUsfm(usjObject) {
    if (
      typeof usjObject !== 'object' ||
      usjObject === null ||
      !usjObject.hasOwnProperty('type')
    ) {
      throw new Error('Invalid input for USJ. Expected USJ json object.');
    }
    if (!this.parser) {
      this.initializeParser();
    }
    this.usj = usjObject;
    this.usfm = this.convertUSJToUSFM();
    this.usfmForParser = this.markerExtensions
      ? this.markerExtensions.replaceCustomMarkers(this.usfm)
      : this.usfm;
    return this.usfm;
  }

  convertUSXToUSFM() {
    try {
      if (!(1 <= this.usx.nodeType && this.usx.nodeType <= 12)) {
        throw new Error('Input must be an instance of xmldom Document or Element');
      } 
      if (this.usx.tagName !== 'usx') {
        if (!(this.usx.getElementsByTagName('usx').length === 1)) {
          throw new Error(`Expects a <usx> node.
Refer docs: https://docs.usfm.bible/usfm/3.1.2/syntax.html#_usx_usfm_xml`);
        }

        this.usx = this.usx.getElementsByTagName('usx')[0];
      }
      // assert(this.usx.childNodes[0].tagName === 'book', "<book> expected as first element in <usx>")
    } catch (err) {
      throw new Error(`USX not in expected format. ${ err.message}`);
    }
    try {
      const usfmGen = new USFMGenerator();
      usfmGen.usxToUsfm(this.usx);
      // console.log(usfmGen.usfmString)
      return usfmGen.usfmString;
    } catch (err) {
      const message = 'Unable to do the conversion from USX to USFM. ';
      throw new Error(message, { cause: err });
    }
  }

  parseUSFM() {
    let tree = null;
    try {
      if (this.usfmForParser.length > 25000) {
        tree = this.parser.parse(this.usfmForParser, null, this.parserOptions);
      } else {
        tree = this.parser.parse(this.usfmForParser);
      }
    } catch (err) {
      throw err;
      // console.log("Error in parser.parse()");
      // console.log(err.toString());
      // console.log(this.usfm);
    }
    this.checkForErrors(tree);
    // if (error) throw error;
    this.syntaxTree = tree.rootNode;
  }

  // Text of the parsed input as it was given: the customType_ prefixes of
  // the defined custom markers are taken out again
  inputText(text) {
    return this.markerExtensions === null
      ? text
      : this.markerExtensions.restoreCustomMarkers(text);
  }

  // Position of a node in the input: the column is counted without the
  // customType_ prefixes that were inserted for parsing
  inputPosition(node) {
    const { row, column } = node.startPosition;
    if (this.markerExtensions === null) {
      return { row, column };
    }
    const lineStart = this.usfmForParser.lastIndexOf('\n', node.startIndex - 1) + 1;
    const prefix = this.usfmForParser.slice(lineStart, node.startIndex);
    return { row, column: this.inputText(prefix).length };
  }

  checkForErrors(tree) {
    const errorQuery = new Query(USFMParser.language, '(ERROR) @errors');
    const errorNodes = errorQuery.captures(tree.rootNode).map((cap) => cap.node);
    this.checkforMissing(tree.rootNode, errorNodes);
    // report errors in the order they occur in the USFM
    errorNodes.sort((a, b) => a.startIndex - b.startIndex);
    this.errors = errorNodes.map((err) => {
      const position = this.inputPosition(err);
      return err.isMissing
        ? `At ${position.row + 1}:${position.column}, Error: Missing ${err.type}`
        : `At ${position.row + 1}:${position.column}, Error: ${
          this.inputText(
            this.usfmForParser.substring(err.startIndex, err.endIndex),
          )}`;
    });
    if (this.errors.length > 0) {
      return new Error(`Errors found in USFM: ${this.errors.join(', ')}`);
    }
    return null;
  }

  checkforMissing(node, missingNodes) {
    const cursor = node.walk();

    // Delete the cursor explicitly: web-tree-sitter's GC finalizer for
    // TreeCursor frees the wrong memory and corrupts the wasm heap.
    try {
      do {
        const currentNode = cursor.currentNode;

        if (currentNode.isMissing) {
          missingNodes.push(currentNode);
        }

        if (cursor.gotoFirstChild()) {
          continue;
        }

        while (!cursor.gotoNextSibling()) {
          if (!cursor.gotoParent()) {
            return;
          }
        }
      } while (true);
    } finally {
      cursor.delete();
    }
  }
  // checkforMissing(node) {
  //   console.log('Checking for missing nodes in:', node.type, 'at');
  //   console.log(node.children.map(nod => nod.type).join(', '));
  //   for (const n of node.children) {
  //     if (n.isMissing) {
  //       console.log(`Missing node found: ${n.type} `);
  //       this.errors.push(
  //         `At ${n.startPosition.row + 1}:${
  //           n.startPosition.column
  //         }, Error: Missing ${n.type}`,
  //       );
  //     }
  //     this.checkforMissing(n);
  //   }
  // }

  convertUSJToUSFM() {
    const outputUSFM = new USFMGenerator().usjToUsfm(this.usj); // Simulated conversion
    return outputUSFM;
  }

  convertBibleNLPtoUSFM(bookCode) {
    try {
      if (typeof this.bibleNlp !== 'object' || this.bibleNlp === null) {
        throw new Error('Input must be a non-null object');
      }
      if (!this.bibleNlp.hasOwnProperty('vref') || !this.bibleNlp.hasOwnProperty('text') ) {
        throw new Error("Input object must have 'vref' and 'text' properties");
      }
      if (!Array.isArray(this.bibleNlp.vref) || !Array.isArray(this.bibleNlp.text) ||
        this.bibleNlp.vref.length === 0 || this.bibleNlp.text.length === 0 ) {
        throw new Error("'vref' and 'text' properties must be non empty arrays!");
      }

      let vrefs = this.bibleNlp.vref;
      if (
        [31170, 23213].includes(this.bibleNlp.text.length) &&
        vrefs.length === 41899
      ) {
        vrefs = vrefs.slice(0, this.bibleNlp.text.length);
        this.bibleNlp.vref = vrefs;
      }
      if (bookCode !== null) {
        bookCode = bookCode.trim().toUpperCase();
        vrefs = this.bibleNlp.vref.filter((ref) =>
          ref.trim().toUpperCase().startsWith(bookCode),
        );
      }

      if (vrefs.length !== this.bibleNlp.text.length) {
        if (
          this.bibleNlp.vref.length === this.bibleNlp.text.length &&
          bookCode !== null
        ) {
          const texts = this.bibleNlp.text.filter((txt, index) =>
            this.bibleNlp.vref[index].trim().toUpperCase().startsWith(bookCode),
          );
          this.bibleNlp.text = texts;
        }
        if (vrefs.length !== this.bibleNlp.text.length) {
          throw new Error(
            'Mismatch in lengths of vref and text lists. ' +
              'Specify a bookCode or check for versification differences. ' +
              `${vrefs.length} != ${this.bibleNlp.text.length}`,
          );
        }
      }
      this.bibleNlp.vref = vrefs;
    } catch (err) {
      throw new Error(`BibleNLP object not in expected format. ${ err.message}`);
    }
    try {
      const usfmGen = new USFMGenerator();
      usfmGen.bibleNlptoUsfm(this.bibleNlp);
      this.warnings = usfmGen.warnings;
      return usfmGen.usfmString;
    } catch (err) {
      const message = 'Unable to do the conversion from BibleNLP to USFM. ';
      throw new Error(message, { cause: err });
    }
  }

  convertUSFMToUSJ(
    excludeMarkers = null,
    includeMarkers = null,
    ignoreErrors = false,
    combineTexts = true,
  ) {
    if (!ignoreErrors && this.errors.length > 0) {
      const errorString = this.errors.join('\n\t');
      throw new Error(
        `Errors present:\n\t${errorString}
Use ignoreErrors = true, as third parameter of toUSJ(), to generate output despite errors.`,
      );
    }

    let outputUSJ;
    try {
      const usjGenerator = new USJGenerator(USFMParser.language, this.usfmForParser);

      usjGenerator.getUSJ(this.syntaxTree);
      outputUSJ = usjGenerator.jsonRootObj;
      this.warnings.push(...usjGenerator.warnings);
      this.errors.push(...usjGenerator.errors);
    } catch (err) {
      let message = 'Unable to do the conversion.';
      if (this.errors) {
        const errorString = this.errors.join('\n\t');
        message += `Could be due to an error in the USFM\n\t${errorString}`;
      } else {
        message = err.message;
      }
      return { error: message };
    }

    if (includeMarkers) {
      // Copy first: Filter members are shared arrays, and must not be appended to
      const includeList = [...includeMarkers];
      if (includeList.includes('list-s') || includeList.includes('list-e')) {
        includeList.push('list-s/e');
      }
      outputUSJ = Filter.keepOnly(
        outputUSJ,
        [...includeList, 'USJ'],
        combineTexts,
      );
    }
    if (excludeMarkers) {
      // Copy first: Filter members are shared arrays, and must not be appended to
      const excludeList = [...excludeMarkers];
      if (excludeList.includes('list-s') || excludeList.includes('list-e')) {
        excludeList.push('list-s/e');
      }
      outputUSJ = Filter.remove(outputUSJ, excludeList, combineTexts);
    }

    return outputUSJ;
  }

  toList(
    excludeMarkers = null,
    includeMarkers = null,
    ignoreErrors = false,
    combineTexts = true,
  ) {
    /* Uses the toJSON function and converts JSON to CSV
	       To be re-implemented to work with the flat JSON schema */

    if (!ignoreErrors && this.errors.length > 0) {
      const errorString = this.errors.join('\n\t');
      throw new Error(
        `Errors present:\n\t${errorString}
Use ignoreErrors=true to generate output despite errors`,
      );
    }

    try {
      let excludeList = null;
      let includeList = null;
      if (includeMarkers) {
        includeList = [...includeMarkers, ...Filter.BCV];
      }
      if (excludeMarkers) {
        excludeList = excludeMarkers.filter(
          (item) => !Filter.BCV.includes(item),
        );
      }
      const usjDict = this.toUSJ(
        excludeList,
        includeList,
        ignoreErrors,
        combineTexts,
      );

      const listGenerator = new ListGenerator();
      listGenerator.usjToList(usjDict, excludeMarkers, includeMarkers);
      return listGenerator.list;
    } catch (exe) {
      let message = 'Unable to do the conversion. ';
      if (this.errors.length > 0) {
        const errorString = this.errors.join('\n\t');
        message += `Could be due to an error in the USFM\n\t${errorString}`;
      }
      throw new Error(message, { cause: exe });
    }
  }

  toBibleNlpFormat(ignoreErrors = false) {
    /* Uses the toUSJ function with only BVC and text.
	       Then the JSOn is converted to list of verse texts and vrefs*/

    if (!ignoreErrors && this.errors.length > 0) {
      const errorString = this.errors.join('\n\t');
      throw new Error(
        `Errors present:\n\t${errorString}
Use ignoreErrors=true to generate output despite errors`,
      );
    }

    try {
      const usjDict = this.toUSJ(
        null,
        [...Filter.BCV, ...Filter.TEXT],
        ignoreErrors,
        true,
      );
      const listGenerator = new ListGenerator();
      listGenerator.usjToBibleNlpFormat(usjDict);
      return listGenerator.bibleNlpFormat;
    } catch (exe) {
      let message = 'Unable to do the conversion. ';
      if (this.errors.length > 0) {
        const errorString = this.errors.join('\n\t');
        message += `Could be due to an error in the USFM\n\t${errorString}`;
      }
      throw new Error(message, { cause: exe });
    }
  }

  toUSX(ignoreErrors = false) {
    /* Convert the syntax_tree to the XML format (USX) */

    if (!ignoreErrors && this.errors.length > 0) {
      const errorString = this.errors.join('\n\t');
      throw new Error(
        `Errors present:\n\t${errorString}
Use ignoreErrors=true to generate output despite errors`,
      );
    }
    let xmlContent = null;

    try {
      // Initialize the USX generator (assuming the constructor is already implemented in JS)
      const usxGenerator = new USXGenerator(USFMParser.language, this.usfmForParser);

      // Process the syntax tree and convert to USX format
      usxGenerator.getUSX(this.syntaxTree);

      // xmlContent = usxSerializer.serializeToString(usxGenerator.xmlRootNode);
      xmlContent = usxGenerator.xmlRootNode;
      this.warnings.push(...usxGenerator.warnings);
      this.errors.push(...usxGenerator.errors);
    } catch (exe) {
      let message = 'Unable to do the conversion. ';
      if (this.errors.length > 0) {
        const errorString = this.errors.join('\n\t');
        message += `Could be due to an error in the USFM\n\t${errorString}`;
      }
      throw new Error(message, { cause: exe });
    }

    // Return the generated XML structure (in JSON format)
    return xmlContent;
  }
}

export { USFMParser, Filter, ORIGINAL_VREF };
