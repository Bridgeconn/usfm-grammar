# Release Notes

## 3.3.0-alpha.1

This release changes how the JavaScript parsers are set up and created, and drops support for Python 3.10. It also adds new character markers and fixes several grammar and output bugs.

### Major Changes

* **Node.js: `await USFMParser.init()` before parsing.** The grammar's node binding is now an ES module with top-level await, so it is loaded asynchronously. Call `await USFMParser.init()` once before creating any `USFMParser`, and `await Validator.init()` before creating any `Validator`, as is already done in the Web package. In CommonJS, make these calls inside an `async` function. In #491
  ```javascript
  const {USFMParser} = require('usfm-grammar');

  async function main() {
    await USFMParser.init();
    const usfmParser = new USFMParser({ usfmString: '\\id GEN\n\\c 1\n\\p\n\\v 1 In the beginning..' });
    console.log(usfmParser.toUSJ());
  }
  main();
  ```
* **Node.js and Web: the `USFMParser` constructor takes named arguments**, given as a single object, like the keyword arguments in Python. The older positional form still works but is deprecated. An unknown option name now throws an error. In #487
  ```javascript
  new USFMParser({ usfmString: usfm });
  new USFMParser({ fromUsx: usxElem });
  new USFMParser({ usfmString: usfm, markersExt });
  new USFMParser({ fromBibleNlp: bibleNlpObj, bookCode: "GEN" });
  ```
* **Python: Python 3.10 is no longer supported.** The Python package now requires Python 3.11 or later. In #479

### Other Changes

* `\fm` is now a character marker. It is output as `<char style="fm">` in USX and `{"type": "char", "marker": "fm"}` in USJ; earlier only its text was kept. It is also part of `Filter.NOTES`, so excluding notes removes the `\fm` along with the footnote it refers to, by @longbored in #475
* `\pl` is now parsed as a character marker, by @longbored in #477
* The `ref` objects in USJ now have `"marker": "ref"`, in #480
* With a `markers.ext`, the `usfm` output, the USFM regenerated from USJ or USX, and error messages now show the custom marker names as written in the input (e.g. `\zpb`), instead of internal names like `\customMS_zpb`. Error columns on lines with custom markers are also corrected, by @longbored in #450
* Node.js and Web: after `usjToUsfm()` on an existing parser, a later `parseUSFM()` now parses the new document instead of the earlier one, by @longbored in #450
* Node.js and Web now write `style="ref"` on USX `ref` elements, as Python does, by @longbored in #474
* `\rem` is now allowed between `\s` and `\sr`, and between `\ms` and `\mr`, by @longbored in #465
* Footnotes are now accepted in introduction paragraphs, by @longbored in #472
* `\d` can now contain a verse marker, in #476
* `\ref` and `\fig` now stay inside heading, introduction and poetry paragraphs, by @longbored in #483
* Character markers nested inside `\jmp` are now accepted, by @longbored in #484
* The `tree-sitter-usfm3` npm package is now an ES module (`"type": "module"`), and can't be loaded with `require()`, in #491
* Python: `lxml` and `jsonschema` are no longer pinned to exact versions; any `lxml` 6.x (from 6.0.1) and `jsonschema` 4.x (from 4.18) can be used, in #479
* Fixed wrong examples in the READMEs, in #470

### Dependency Upgrades

* tree-sitter-cli upgraded from 0.25.10 to 0.27.3 (#491)
* Python: tree-sitter 0.26.0 → 0.27.0, lxml 6.1.3 → 6.2.1 (#479)
* Python dev tools: rnc2rng 2.9.0, pylint 4.1.4, pytest 9.2.0 (#479)
* Node.js and Web dev tools: glob 14.0.3 → 15.0.0, and cross-spawn 7.1.2 as a security update (#478, #485)
* CI: pypa/gh-action-pypi-publish 1.14.3 (#463)
* Removed unused packages: xpath, @babel/core, path-browserify and process (#489)

**Full Changelog**: https://github.com/Bridgeconn/usfm-grammar/compare/v3.2.3...v3.3.0-alpha.1

## 3.2.2

This release adds the `\efe` marker, brings the vendored USX schema up to USFM/USX 3.1.2, and fixes several output bugs. It also makes whitespace, line breaks and `vid` handling match across the Python, Node.js and Web packages.

### Major Changes
* `\efe`, the extended study endnote, by @longbored in #446
* The vendored `usx.rng` schema is updated to tcdocs 3.1.2, by @longbored in #427. A file containing only `\id` and `\usfm` now correctly fails schema validation.
* Spaces and newlines in generated USFM are now the same in all three modules, and text spacing and line breaks are kept as they are when converting back to USFM, in #452
* Carriage returns (`\r`, `\r\n`) are now handled in USFM and BibleNLP input, in #452
* A warning is now given when a `\z` marker is used without being declared in `markers.ext`, even though it parses successfully, in #452
* Parsing and validation errors are now listed in the order they occur in the USFM, and their positions are given as `line:column` with lines counted from 1, in all three modules. In Python, error positions now look like `At 7:9` instead of `At <Point row=6, column=9>`.

### Bug fixes

* Right-aligned table cells (`\thr2`, `\tcr1-2`, etc.) were output as `align="start"` in the Python USJ output, by @longbored in #449
* A user-defined attribute on `\jmp` (e.g. `x-category="tg"`) lost its name and came out as `x-=`. It is now kept. An empty bar (`\jmp text|\jmp*`) is now reported as an error, by @longbored in #459
* Quotes in attribute values are now stripped when generating USFM, in #452
* The temporary `vid` is now dropped when the next `\v` or `\c` comes before any text, in USJ and USX output, in #460
* Custom markers were sometimes added to the outer paragraph. This is fixed, in #460
* Empty `content` is now removed from custom milestone objects in USJ, in #460

### Maintenance

* The USJ comparison tests had an inverted check (`==` / `!=`), so they were not actually comparing anything. This is fixed, and the test suite JSONs it exposed as wrong are corrected, including `vid` additions and newline normalization, in #460
* README and CLI help corrections: Filters, xmldom, all supported inputs documented, and quoted verse numbers in examples, in #442
* Architecture docs and the components diagram are updated, in #439
* Dependency upgrades across the grammar, Python, Node.js and Web packages (#442, #456), plus updates via @dependabot

**Full Changelog**: https://github.com/Bridgeconn/usfm-grammar/compare/v3.2.1...v3.2.2

## 3.2.1

This release brings usfm-grammar up to date with the markers and attributes added in [USFM 3.1.2](https://docs.usfm.bible/usfm/3.1.2/index.html), and adds support for user-defined extension markers — the `\z` namespace — across the Python, Node.js and Web packages and the CLI.


### Major Changes
* User-defined `\z` extension markers with different types are now handled via grammar and provided in the output formats.
* A markers.ext with details of the user-defined markers used in a USFM file can be provided to USFM-Grammar, optionally.
* `\ex`, the extended cross reference, by @longbored in #422
* `\wl`, for a word given in another language, with the `lang` attribute
* `\ta`, with its `a-*` attributes, for alternative spellings — `\ta color|a-uk="colour"\ta*`
* The nested forms `\+wl` and `\+ta`
* `\ipc`, the centred introduction paragraph
* `\vid` as a standalone marker, and the `@vid` attribute on paragraphs, in #410
* The `\list-s` and `\list-e` list milestones
* A version number on the `\usfm` marker, in #416
* Character markers are now allowed in titles and headings, in #400
* Hyphens are now allowed in custom attribute names, by @longbored in #418
* Attributes on `\tl`, and the `h` attribute

### Bug fixes

* Filtering no longer mutates the USJ passed into it, and the returned USJ no longer shares nested objects with the input (Node.js and Web)

### Maintenance

* Simplified the README description of the USFM parser, by @joelthe1 in #399
* Test helpers now take keyword arguments and an options file, so a `markers.ext` can be supplied per test case
* Dependency upgrades across the Python, Node.js and Web packages, via @dependabot

**New Contributors**: @longbored

**Full Changelog**: https://github.com/Bridgeconn/usfm-grammar/compare/v3.2.0...v3.2.1

## 3.0.0
With the 3.x versions, we are transitioning to a [Tree-Sitter](https://tree-sitter.github.io/tree-sitter/) based grammar implementation for usfm-grammar, replacing the [Ohm.js](https://ohmjs.org/) grammar used in the 2.x versions. This upgrade enhances performance, extensibility, and support for complex parsing scenarios.

#### Variants of USFM-Grammar
We now provide specialized variants of USFM-Grammar tailored for different environments:
* [usfm-grammar](https://pypi.org/project/usfm-grammar/) for Python
* [usfm-grammar](https://www.npmjs.com/package/usfm-grammar) for Node.js
* [usfm-grammar-web](https://www.npmjs.com/package/usfm-grammar-web) for frontend JavaScript and 
* A command-line interface (CLI) integrated into the Python package.

#### Independent Grammar Implementations
For developers working directly with syntax trees, we offer grammar implementations as standalone packages for improved performance:
* [tree-sitter-usfm3](https://pypi.org/project/tree-sitter-usfm3/) for Python,
* [tree-sitter-usfm3](https://www.npmjs.com/package/tree-sitter-usfm3) for Node.js,
* [WASM build](https://cdn.jsdelivr.net/npm/usfm-grammar-web@3.0.0/tree-sitter-usfm.wasm) for fornt-end applications.

#### USFM-USX-USJ Format Support
Version 3.0.0 expands support across all three formats in the [USFM ecosystem]((https://docs.usfm.bible/usfm/3.1/index.html)):

* Parse USFM, convert to other formats, and generate USFM from the other two formats.
* Parse USX (XML), convert to other formats, and generate USX from the other two formats.
* Parse USJ (JSON), convert to other formats, and generate USJ from the other two formats.
* Export to additional user-friendly formats such as CSV and BibleNLP.


#### Other Features

* *Marker-Based Filtering*: Simplify the cleanup and reformatting of marker-rich USFM files by specifying markers or marker types to include or exclude. This feature is centered on the USJ format.
* *Error Reporting and Validation*: When initializing a USFMParser with a USFM file, all errors in the file are reported in the USFMParser.errors field. A USJ input can also be validated against its JSON-Schema definition.
* *Error Ignoring Option*: An `ignore_errors=True/False` option is available for format conversion methods, allowing processing of imperfect input files wherever possible.
* *Autofix Errors (Experimental)*: Automatically identifies and fixes common errors in USFM files to streamline processing.

#### Standards and Testing

This release adheres to the comprehensive test suite and standards recommended by the USFM/X Technical Committee, ensuring robust validation and compatibility with approved file formats.

#### Breaking Changes

* The JSON output schema used in the 2.x versions has been completely replaced with the officially supported USJ format for better compatibility and adherence to standards.
* The APIs in the 2.x Node.js library have been re-designed to support new features and ensure cross-platform consistency.
