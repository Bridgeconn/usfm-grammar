# Developer Notes

## Setting up the grammar module
(One time steps)
```bash
cd tree-sitter-usfm3
npm install tree-sitter-cli
export PATH=$PATH:./node_modules/.bin
tree-sitter init
tree-sitter generate
tree-sitter test
```

### Upgrading tree-sitter-cli

`tree-sitter init` doesn't overwrite files that already exist, so the bindings in a local checkout stay as the older CLI generated them. After changing the tree-sitter-cli version in `tree-sitter-usfm3/package.json`:
```bash
cd tree-sitter-usfm3
npm install
rm -r bindings/ build/
export PATH=$PATH:./node_modules/.bin
tree-sitter init
tree-sitter generate
tree-sitter test
```
CI starts from a clean checkout, so it always gets fresh bindings.

From tree-sitter-cli 0.26, the node binding (`bindings/node/index.js`) is an ES module with top-level await. It can't be loaded with `require()`, so node-usfm-parser loads it with `import()` in `USFMParser.init()` and `Validator.init()`.

## How to build the binary for python module?

First compile the grammar
```bash
cd tree-sitter-usfm3
export PATH=$PATH:./node_modules/.bin
tree-sitter generate
tree-sitter test
```
To use the grammar module still in developement from within the py-usfm-grammar module
```bash
cd py-usfm-parser
source ENV-dev/bin/actiavte
pip install ../tree-sitter-usfm3
```

To make the changes reflect automatically `pip install -e ../tree-sitter-usfm3`.

## How to change version number in files?

In python module,
```bash
cd usfm-grammar
source py-usfm-parser/ENV-dev/bin/activate
bumpversion --new-version 3.0.0-alpha.28 num
```

The github action is configured to automatically build and publish to PyPI and NPM upon a github code release. Make sure to use same version number in the python module bump command, and github release.

## Run tests
### To check Syntax trees in Grammar module
```bash
cd tree-sitter-usfm3
export PATH=$PATH:./node_modules/.bin
tree-sitter generate
tree-sitter test
```

Ensure the other modules have this newer grammar.

Python:
```bash
cd py-usfm-parser
pip install ../tree-sitter-usfm3/
```

Node:
```bash
cd node-usfm-parser
npm install ../tree-sitter-usfm3/ --no-save
```

Web:
```bash
cd tree-sitter-usfm3
tree-sitter build --wasm
cp tree-sitter-usfm3.wasm ../web-usfm-parser/tree-sitter-usfm.wasm
```


### In python module alone

```bash
cd py-usfm-parser
python -m pytest -n auto

# to run selectively
pytest -k "not compare_usx_with_testsuite_samples and not testsuite_usx_with_rnc_grammar and not generated_usx_with_rnc_grammar and not samples-from-wild" -n auto

```

### Dependency version compatibility in python module

CI runs the tests on only one Python version, with the exact pinned dependency versions. So, when changing dependency versions or the supported Python range, check the compatibility manually as below.

#### Where to look

- **`py-usfm-parser/pyproject.toml`**:
	- `requires-python` gives the supported Python versions. Test every minor version from its lower bound up to the latest stable Python release.
	- `dependencies` gives the supported version range of each dependency. These ranges are what our users get when they `pip install` the library.
- **`py-usfm-parser/requirements.txt` and `py-usfm-parser/dev-requirements.txt`**: The exact pinned versions used for development and CI. A package may have more than one pin, each with a `python_version` marker, when its latest release doesn't support all of our Python versions.
- **PyPI**: To list the available versions of a package, run `pip index versions <package>`. The "Requires: Python" field on a release's PyPI page shows which Python versions it supports.

#### What to test

For each supported Python version, test both:
1. **The pinned versions** from the requirements files.
2. **The lower bound of each dependency range** in `pyproject.toml`. An old release may not install on the newest Python (no wheels available), or may install but fail at runtime. So test the lower bounds on the newest supported Python as well as on the oldest.

#### How to run

Use throwaway virtual environments, one per Python version, kept outside the repo. [uv](https://docs.astral.sh/uv/) can download and manage Python versions that are not installed on the system.

```bash
cd py-usfm-parser

uv python list        # Python versions that are installed or can be downloaded

# Optional: keep the downloaded Pythons out of the home directory
export UV_PYTHON_INSTALL_DIR=/tmp/compat/pythons
export UV_PYTHON_PREFERENCE=only-managed

PY=<python-version>
E=/tmp/compat/venv-$PY
uv venv --python $PY $E
uv pip install --python $E/bin/python -e . -r dev-requirements.txt

# If the grammar changes are not yet released, use the local grammar module
uv pip install --python $E/bin/python --no-deps --reinstall ../tree-sitter-usfm3

$E/bin/python -m pytest -n auto
```

To test the lower bound (or any other version) of a dependency, install that version into the same environment and run the tests again:

```bash
uv pip install --python $E/bin/python "<package>==<version>"
$E/bin/python -m pytest -n auto
```

If uv is not available, `python<version> -m venv` and `pip` can be used the same way, for the Python versions installed on the system.

#### Reading the results

Some tests fail even with the pinned versions, and CI excludes them. So, instead of looking only at the pass/fail counts, compare the list of failing tests against a baseline run with the pinned versions:

```bash
$E/bin/python -m pytest -n auto -q 2>&1 | grep ^FAILED | sed 's/ - .*//' | sort > failed-<label>.txt
diff failed-baseline.txt failed-<label>.txt   # no output means no new failures
```

The combination is compatible if it installs and the list of failing tests is the same as the baseline. If a version fails:
- Fails on all Python versions: raise that dependency's lower bound in `pyproject.toml` above the failing version.
- Fails only on some Python versions: raise the lower bound to the oldest version that works on all of them.
- The pinned version doesn't support one of our Python versions: add a separate pin with a `python_version` marker in both requirements files. Leave the range in `pyproject.toml` wide enough that pip can pick a working version on every Python.

### In node module:

```bash
cd node-usfm-parser
npm run test

# to run selectively
node_modules/mocha/bin/mocha.js --timeout 40000 --grep "Compare" --bail
node_modules/mocha/bin/mocha.js --timeout 40000 test/basic.js
```

> In case the node test do not reflect recent grammar changes
> ```
> cd ../tree-sitter-usfm3
> rm -r bindings/ build/
> tree-sitter init
> tree-sitter generate
> cd ../node-usfm-parser
> npm uninstall tree-sitter-usfm3
> npm install ../tree-sitter-usfm3
>```

### In web module:

```bash
cd web-usfm-parser
npm run test

# to run selectively
node_modules/mocha/bin/mocha.js --timeout 40000 --grep "Compare" --bail
node_modules/mocha/bin/mocha.js --timeout 40000 test/basic.js
```


## How to build and publish JS web module for local Development

First compile the grammar and get the wasm file
```bash
cd tree-sitter-usfm3
export PATH=$PATH:./node_modules/.bin
tree-sitter generate
tree-sitter build --wasm
cp tree-sitter-usfm3.wasm ../web-usfm-parser/tree-sitter-usfm.wasm
cd ..
```
After npm install, copy the `tree-sitter.js` file from `node_modules/web-tree-sitter` to the `web-usfm-parser/src/web-tree-sitter` folder to include it in the bundle. Also copy the `tree-sitter.wasm` file to `web-usfm-parser/` to be included in the npm packaging.

```bash
cd web-usfm-parser/
npm install .
cp node_modules/web-tree-sitter/tree-sitter.js src/web-tree-sitter/
cp node_modules/web-tree-sitter/tree-sitter.wasm ./

```

### To publish the node and web modules

Build the code base generating both cjs and esm versions of the same code base. This used parcel and its configs are in package.json(main, module, source, etc). These steps can be followed in both the node module directory and web module directory.

```bash
rm -fr ./dist
npm run build
```

Use  a local publishing registry for local development and testing

```bash
npm install -g verdaccio # need not do again if done once
verdaccio # runs a server at localhost:4873
touch .npmrc
echo "registry=http://localhost:4873 # OR http://0.0.0.0:4873" > .npmrc
rm -r .parcel-cache
npm run build
npm publish .
```

