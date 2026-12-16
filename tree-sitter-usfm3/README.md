# Tree-sitter-usfm

[Tree sitter](https://tree-sitter.github.io/tree-sitter/) implementation of the [USFM](https://ubsicap.github.io/usfm/) language.

## Installation

`npm install tree-sitter-usfm3`

## Usage

In an ES module:
```javascript
import Parser from 'tree-sitter';
import USFM3 from 'tree-sitter-usfm3';

const parser = new Parser();
parser.setLanguage(USFM3);

const sourceCode = '\\id GEN\n\\c 1\n\\p\n\\v 1 In the begining..';
const tree = parser.parse(sourceCode);

console.log(tree.rootNode.toString());
```

In CommonJS, load it with a dynamic `import()`:
```javascript
const Parser = require('tree-sitter');

async function main() {
  const { default: USFM3 } = await import('tree-sitter-usfm3');

  const parser = new Parser();
  parser.setLanguage(USFM3);

  const sourceCode = '\\id GEN\n\\c 1\n\\p\n\\v 1 In the begining..';
  const tree = parser.parse(sourceCode);

  console.log(tree.rootNode.toString());
}
main();
```

### Migrating from 3.2.x

`require('tree-sitter-usfm3')` no longer works. Use `import USFM3 from 'tree-sitter-usfm3'`, or `(await import('tree-sitter-usfm3')).default` in CommonJS.
