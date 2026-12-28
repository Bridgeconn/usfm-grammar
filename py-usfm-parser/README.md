# USFM-Grammar

The python library that facilitates
* Parsing and validation of USFM files using `tree-sitter-usfm3`
* Conversion of USFM files to other formats (USX, dict, list etc)
* Extraction of specific contents from USFM files like scripture alone(clean verses), notes (footnotes, cross-refs) etc

Requires python 3.11 or above

## Installation

`pip install usfm-grammar`

This requires a C compiler. On Windows, Microsoft Visual C++ 14.0 or above is required. 
It is recommended that you update `pip`, `setuptools` and `wheel`.


## Usage

### By importing library in Python code

```python
from usfm_grammar import USFMParser, Filter

# input_usfm_str = open("sample.usfm","r", encoding='utf8').read()
input_usfm_str = '''
\\id GEN
\\c 1
\\p
\\v 1 test verse
'''

my_parser = USFMParser(input_usfm_str)

errors = my_parser.errors
print(errors)
```

##### To convert to USX
```python
from lxml import etree

usx_elem = my_parser.to_usx() # default filter=ALL
print(etree.tostring(usx_elem, encoding="unicode", pretty_print=True))
```

##### To convert to Dict/USJ

```python
output = my_parser.to_usj() # default all markers

# filters out specified markers from output
# output = my_parser.to_usj(exclude_markers=['s1','h', 'toc1','toc2','mt'])

# retains only specified contents from output
# output = my_parser.to_usj(include_markers=['id', 'c', 'v']) 

# use predefined marker groups instead of listing them one by one
# output = my_parser.to_usj(include_markers=Filter.BCV+Filter.TEXT)

# for a flattened JSON removing nesting brought in by paragraphs, lists, quotes, tables and character level markups
# output = my_parser.to_usj(exclude_markers=Filter.PARAGRAPHS+Filter.CHARACTERS)

# To NOT concatenate text extracted from different markers
# output = my_parser.to_usj(exclude_markers=Filter.PARAGRAPHS+Filter.CHARACTERS, combine_texts=False) 

print(output)
```
To understand more about how `exclude_markers`, `include_markers`, `combine_texts`  and `Filter` works refer the section on [filtering on USJ](#filtering-on-usj)

##### To save as json
```python
import json
dict_output = my_parser.to_usj()
with open("file_path.json", "w", encoding='utf-8') as fp:
	json.dump(dict_output, fp)
```

##### To convert to List or table like format
```python
list_output = my_parser.to_list() 
#list_output = my_parser.to_list(include_markers=Filter.BCV+Filter.TEXT)

table_output = "\n".join(["\t".join(row) for row in list_output])
print(table_output)

```

##### To convert to BibleNLP format
[The BibleNLP format](https://github.com/BibleNLP/ebible?tab=readme-ov-file#data-format) consists of two `txt` files: the first, with verse texts, one per line and the second, with corresponding references.

```python
dict_output = my_parser.to_biblenlp_format() 
#dict_output = my_parser.to_biblenlp_format(ignore_errors=True)

with open("bibleNLP.txt", "w", encoding='utf-8') as out_file1:
  out_file1.writelines(f"{verse}\n" for verse in dict_output['text'])

with open("vref.txt", "w", encoding='utf-8') as out_file2:
  out_file2.writelines(f"{ref}\n" for ref in dict_output['vref'])

```

Biblenlp format data can also be used to initialize the parser and generate other formats like USFM, USX, USJ, List etc from it. 
```python
from usfm_grammar import USFMParser, ORIGINAL_VREF

bible_nlp_obj = {'vref': ["GEN 1:1", "GEN 1:2"], 'text':["In the begining ...", "The earth was formless ..."]}

my_parser = USFMParser(from_biblenlp=bible_nlp_obj)
print(my_parser.usfm)

# To use the default versification supported by BibleNLP
bible_nlp_obj = {'vref':ORIGINAL_VREF, 'text':["In the begining ...", "The earth was formless ...", ...]} # Full text of a book or the whole Bible as per BibleNLP format (23213, 31170 or 41899 lines)
my_parser2 = USFMParser(from_biblenlp=bible_nlp_obj, book_code="GEN")
print(my_parser2.warnings)
print(my_parser2.usfm)
```
> :warning: USFM and its sister formats are designed to contain only one book per file. In contrast, the BibleNLP format can store an entire Bible with multiple books in a single file. When converting BibleNLP to USFM, if multiple books are present, the resulting USFM file will contain multiple books. This deviates from the expected structure of a valid USFM file, causing further conversions to other formats to fail. To ensure successful parsing, the generated USFM file must be split into separate files, each containing a single book.

##### To round trip with USJ
```python
from usfm_grammar import USFMParser, Filter

my_parser = USFMParser(input_usfm_str)
usj_obj = my_parser.to_usj()

my_parser2 = USFMParser(from_usj=usj_obj)
print(my_parser2.usfm)
```
:warning: There will be differences between first USFM and the generated one in 1. Spaces and lines 2. Default attributes will be given their names 3. Closing markers may be newly added

##### To remove unwanted markers from USFM
```python
from usfm_grammar import USFMParser, Filter

my_parser = USFMParser(input_usfm_str)
usj_obj = my_parser.to_usj(include_markers=Filter.BCV+Filter.TEXT)

my_parser2 = USFMParser(from_usj=usj_obj)
print(my_parser2.usfm)
```
##### USJ to USX or Table
```python
from usfm_grammar import USFMParser, Filter

my_parser = USFMParser(input_usfm_str)
usj_obj = my_parser.to_usj()

my_parser2 = USFMParser(from_usj=usj_obj)
# print(my_parser2.usfm)
print(my_parser2.to_usx())
# print(my_parser2.to_list())
# print(my_parser2.to_biblenlp_format())
```

##### USX to USFM, USJ or Table
```python
from usfm_grammar import USFMParser, Filter
from lxml import etree

test_xml_file = "sample_usx.xml"
with open(test_xml_file, 'r', encoding='utf-8') as usx_file:
    usx_str = usx_file.read()
    usx_obj = etree.fromstring(usx_str)

    my_parser = USFMParser(from_usx=usx_obj)
    print(my_parser.usfm)
    # print(my_parser.to_usj())
    # print(my_parser.to_list())
    # print(my_parser.to_biblenlp_format())
```

#### Experimental Validation and Autofix

For USFM:
```python
from usfm_grammar import Validator

wrong_USFM="\\id GEN\n\\c 1\n\\v 1 test verse"
checker = Validator();
resp = checker.is_valid_usfm(wrong_USFM); # true or false
print(checker.message) # List of errors if present

edited_USFM = checker.auto_fix_usfm(wrong_USFM);
print(checker.message); # Report on autofix attempt 
```


### From CLI

```
usage: usfm-grammar [-h] [--in_format {usfm,usj,usx,biblenlp}]
                    [--out_format {usj,table,syntax-tree,usx,markdown,usfm,biblenlp}]
                    [--include_markers {book_headers,titles,comments,paragraphs,characters,notes,lists,study_bible,bcv,text,znamespaces,ide,usfm,h,toc,toca,imt,is,ip,ipi,im,imi,ipq,imq,ipr,ipc,iq,ib,ili,iot,io,iex,imte,ie,mt,mte,cl,cd,ms,mr,s,sr,r,sp,sd,sts,rem,lit,restore,p,m,po,pr,cls,pmo,pm,pmc,pmr,pi,mi,nb,pc,ph,q,qr,qc,qa,qm,qd,d,lh,li,lf,lim,litl,tr,tc,th,tcr,thr,table,b,add,bk,dc,ior,iqt,k,litl,nd,ord,pn,png,qac,qs,qt,rq,sig,sls,tl,wj,pl,ta,em,bd,bdit,it,no,sc,sup,rb,pro,w,wh,wa,wg,wl,lik,liv,jmp,f,fe,ef,efe,x,ex,fr,ft,fk,fq,fqa,fl,fw,fp,fv,fdc,fm,xo,xop,xt,xta,xk,xq,xot,xnt,xdc,list-s,list-e,lh,li,lf,lim,lik,liv,esb,cat,id,c,v,text-in-excluded-parent,text,user-extension}]
                    [--exclude_markers {book_headers,titles,comments,paragraphs,characters,notes,lists,study_bible,bcv,text,znamespaces,ide,usfm,h,toc,toca,imt,is,ip,ipi,im,imi,ipq,imq,ipr,ipc,iq,ib,ili,iot,io,iex,imte,ie,mt,mte,cl,cd,ms,mr,s,sr,r,sp,sd,sts,rem,lit,restore,p,m,po,pr,cls,pmo,pm,pmc,pmr,pi,mi,nb,pc,ph,q,qr,qc,qa,qm,qd,d,lh,li,lf,lim,litl,tr,tc,th,tcr,thr,table,b,add,bk,dc,ior,iqt,k,litl,nd,ord,pn,png,qac,qs,qt,rq,sig,sls,tl,wj,pl,ta,em,bd,bdit,it,no,sc,sup,rb,pro,w,wh,wa,wg,wl,lik,liv,jmp,f,fe,ef,efe,x,ex,fr,ft,fk,fq,fqa,fl,fw,fp,fv,fdc,fm,xo,xop,xt,xta,xk,xq,xot,xnt,xdc,list-s,list-e,lh,li,lf,lim,lik,liv,esb,cat,id,c,v,text-in-excluded-parent,text,user-extension}]
                    [--csv_col_sep CSV_COL_SEP] [--csv_row_sep CSV_ROW_SEP] [--ignore_errors] [--combine_text]
                    [--vref VREF] [--bookcode BOOKCODE] [--markers_ext MARKERS_EXT] [--version]
                    infile

Uses the tree-sitter-usfm grammar to parse and convert USFM to Syntax-tree, JSON, CSV, USX etc.

positional arguments:
  infile                input usfm, usj, usx or biblenlp file

options:
  -h, --help            show this help message and exit
  --in_format {usfm,usj,usx,biblenlp}
                        input file format
  --out_format {usj,table,syntax-tree,usx,markdown,usfm,biblenlp}
                        output format
  --include_markers {book_headers,titles,comments,paragraphs,characters,notes,lists,study_bible,bcv,text,znamespaces,ide,usfm,h,toc,toca,imt,is,ip,ipi,im,imi,ipq,imq,ipr,ipc,iq,ib,ili,iot,io,iex,imte,ie,mt,mte,cl,cd,ms,mr,s,sr,r,sp,sd,sts,rem,lit,restore,p,m,po,pr,cls,pmo,pm,pmc,pmr,pi,mi,nb,pc,ph,q,qr,qc,qa,qm,qd,d,lh,li,lf,lim,litl,tr,tc,th,tcr,thr,table,b,add,bk,dc,ior,iqt,k,litl,nd,ord,pn,png,qac,qs,qt,rq,sig,sls,tl,wj,pl,ta,em,bd,bdit,it,no,sc,sup,rb,pro,w,wh,wa,wg,wl,lik,liv,jmp,f,fe,ef,efe,x,ex,fr,ft,fk,fq,fqa,fl,fw,fp,fv,fdc,fm,xo,xop,xt,xta,xk,xq,xot,xnt,xdc,list-s,list-e,lh,li,lf,lim,lik,liv,esb,cat,id,c,v,text-in-excluded-parent,text,user-extension}
                        the list of contents to be included
  --exclude_markers {book_headers,titles,comments,paragraphs,characters,notes,lists,study_bible,bcv,text,znamespaces,ide,usfm,h,toc,toca,imt,is,ip,ipi,im,imi,ipq,imq,ipr,ipc,iq,ib,ili,iot,io,iex,imte,ie,mt,mte,cl,cd,ms,mr,s,sr,r,sp,sd,sts,rem,lit,restore,p,m,po,pr,cls,pmo,pm,pmc,pmr,pi,mi,nb,pc,ph,q,qr,qc,qa,qm,qd,d,lh,li,lf,lim,litl,tr,tc,th,tcr,thr,table,b,add,bk,dc,ior,iqt,k,litl,nd,ord,pn,png,qac,qs,qt,rq,sig,sls,tl,wj,pl,ta,em,bd,bdit,it,no,sc,sup,rb,pro,w,wh,wa,wg,wl,lik,liv,jmp,f,fe,ef,efe,x,ex,fr,ft,fk,fq,fqa,fl,fw,fp,fv,fdc,fm,xo,xop,xt,xta,xk,xq,xot,xnt,xdc,list-s,list-e,lh,li,lf,lim,lik,liv,esb,cat,id,c,v,text-in-excluded-parent,text,user-extension}
                        the list of contents to be excluded
  --csv_col_sep CSV_COL_SEP
                        column separator or delimiter. Only useful with format=table.
  --csv_row_sep CSV_ROW_SEP
                        row separator or delimiter. Only useful with format=table.
  --ignore_errors       to get some output from successfully parsed portions
  --combine_text        to be used along with exclude_markers or include_markers, to concatenate the consecutive text
                        snippets, from different components, or not
  --vref VREF           path to the vref file containing line by line verse reference for biblenlp input file
  --bookcode BOOKCODE   book to be exported from biblenlp to usfm format
  --markers_ext MARKERS_EXT
                        path to the marker extensions file, defining the custom \z markers used
  --version             show program's version number and exit

```
Example
```bash
>>> python3 -m usfm_grammar sample.usfm --out_format usx

>>> usfm-grammar sample.usfm

>>> usfm-grammar sample.usfm --out_format usx

>>> usfm-grammar sample.usfm --include_markers bcv --include_markers text --include_markers s

>>> usfm-grammar sample-usj.json --out_format usfm
```

For the `biblenlp` out_format option, two files will be generated: `<name>_biblenlp.txt` and `<name>_biblenlp_vref.txt`. For all other `out_format` options, the output is displayed directly in the console (standard output). If needed, it can be redirected to a file using the following approach:
```bash
>>> usfm-grammar sample.usfm --out_format usx > converted_usx.xml
```

### Filtering on USJ

The filtering on USJ, the JSON output, is a feature incorporated to allow data extraction, markup cleaning etc. The arguments `exclude_markers` and `include_markers` in the methods `USFMParser.to_usj()` makes this possible. Also the  `USFMParser.to_list()`, can accept these inputs and perform similar operations. There is CLI versions also for these arguments to replicate the filtering feature there.

- *include_markers*

  Optional input parameter to `to_usj()` and `to_list` in python library and also in CLI when `format=json` or `format=table`. Defaults to `None`.When proivded, only those markers listed will be included in the output. `include_markers` is applied before applying `exclude_markers`. 

- *exclude_markers*

  Optional input parameter to `to_usj()` and `to_list` in python library and also in CLI when `format=json` or `format=table`. Defaults to `None`. When proivded, all markers except those listed will be included in the output.

- *combine_texts*

   Optional input parameter to `to_usj()` and `to_list` in python library and also in CLI when `format=json` or `format=table`. Defaults to `True`. After filtering out makers like paragraphs and characters, we are left with texts from within them, if 'text-in-excluded-parent' is also not excluded. These text snippets may come as separate components in the contents list. When this option is `True`, the consequetive text snippets will be concatenated together. The text concatenation is done in a puctuation and space aware manner. If users need more control over the space handling or for any other reason, would prefer the texts snippets as different components in the output, this can be set to `False`.

- *usfm_grammar.Filter*

  This Class provides a set of enums that would be useful in providing in the `exclude_markers` and `include_markers` inputs rather than users listing out individual markers. The class has following options
  ```
    BOOK_HEADERS : identification and introduction markers
    TITLES : section headings and associated markers
    COMMENTS : comment markers like \rem
    PARAGRAPHS : paragraph markers like \p, poetry markers, list table markers
    CHARACTERS : all character level markups like \em, \w, \wj etc and their nested versions with +
    NOTES : foot note, cross-reference and their content markers
    LISTS : list markers like \li, \lh, \lim and the \list-s/\list-e milestones
    STUDY_BIBLE : \esb and \cat
    BCV : \id, \c and \v
    TEXT : 'text-in-excluded-parent' and 'text'
    ZNAMESPACES : all user-extended \z markers, as one group
    ```
    To inspect which are the markers in each of these options, it could be just printed out, `print(list(Filter.TITLES))`. These could be used individually or concatenated to get the desired filtering of markers and data:
    ```python
    output = my_parser.to_usj(include_markers=Filter.BCV)
    output = my_parser.to_usj(include_markers=Filter.BCV+Filter.TEXT)
    output = my_parser.to_usj(exclude_markers=Filter.PARAGRAPHS+Filter.CHARACTERS)
    ``` 
- Inner contents of excluded markers

  For markers like `\p` `\q` etc, by excluding them, we only remove them from the heirachy and retain the inner contents like `\v`, text etc that would be coming inside it. But for certain other markers like `\f`, `\x`, `\esb`  etc, if they are excluded their inner contents are also excluded. Following is the set of all markers, who inner contents are discarded if they are mentioned in `exclude_markers` or not included in `include_markers`.
  ```
  BOOK_HEADERS, TITLES, COMMENTS, NOTES, STUDY_BIBLE
  ```
  :warning: Generally, it is recommended to NOT use both `exclude_markers` and `include_markers` together as it could lead to unexpected behavours and data loss. For instance if `include_makers` has `\fk` and `exclude_markers` has `\f`, the output will not contain `\fk` as all inner contents of `\f` will be discarded.

### User-extended markers (\z)

The USFM spec reserves markers beginning with `\z` for [user-defined extensions](https://docs.usfm.bible/usfm/3.1.2/extensions.html). usfm-grammar parses these, and represents them in USJ and USX using the type the extension belongs to. A `markers.ext` file can be supplied to declare which markers exist and what each one is, so that the output is what you expect. Without it, the type is guessed from how the marker is written.

- *Supplying a markers.ext*

  The `markers_ext` argument of `USFMParser` takes the **contents** of the file, not its path. Supply it when parsing USFM; it is not needed, and should not be passed, when converting from USJ or USX.
  ```python
  from usfm_grammar import USFMParser, Filter

  input_usfm = open("sample.usfm", "r", encoding="utf8").read()
  markers_ext = open("markers.ext", "r", encoding="utf8").read()

  my_parser = USFMParser(input_usfm, markers_ext=markers_ext)
  output = my_parser.to_usj()
  ```
  From the CLI, `--markers_ext` takes the path to the file:
  ```bash
  >>> usfm-grammar sample.usfm --markers_ext markers.ext --out_format usj
  ```

- *The markers.ext file*

  A plain text file, in a USFM-like syntax, with one block per extension marker. Blank lines separate the blocks.
  ```
  \marker zheading
  \category title
  \description A custom section heading.

  \marker zbadge
  \category char
  \description A custom character marker.

  \marker zalign-s
  \category milestone
  \description A custom alignment milestone.

  \marker znote
  \category footnote
  \description A custom note marker.
  ```
  `\marker` and `\category` are the two fields that matter. `\description`, and any other field, is read but does not affect parsing. Only markers starting with `z` are accepted; a block declaring anything else is ignored.

- *Categories and the four major types*

  `\category` must be one of the values below. Each maps onto one of four major types, and that major type is what decides how the marker is parsed and what it becomes in the output.

  | Major type | `\category` values | USJ `type` | USX element |
  | --- | --- | --- | --- |
  | para | `para`, `header`, `title`, `introduction`, `section`, `versepara`, `list`, `otherpara` | `para` | `<para>` |
  | char | `char`, `introchar`, `listchar`, `footnotechar`, `crossreferencechar` | `char` | `<char>` |
  | note | `note`, `footnote`, `crossreference` | `note` | `<note>` |
  | milestone | `milestone` | `ms` | `<ms>` |

  A `\category` outside this list, or a block with no `\category` at all, raises an error.

  :warning: Only the major type is used. The minor type, and the rules the spec attaches to it about where such a marker may occur, are not enforced — a declared extension marker is accepted anywhere in the document. So declaring `\category title` rather than `\category para` changes nothing about the output; both produce a `para`. In particular, a `versepara` extension is not treated as verse text: its content is not attributed to the preceding verse (e.g. for `vid` on continuation paragraphs or the BibleNLP/list outputs and filtered USJs).

- *Expected syntax per major type*

  Each major type has to be written the way the corresponding standard markers are written, otherwise parsing fails.
  ```
  para        \zheading A line of its own
  char        \zbadge inline content\zbadge*          (closing marker required)
  milestone   \zalign-s\*   or   \zalign-s|x-strong="G25320"\*
  note        \znote + \zbadge note body\zbadge*\znote*
  ```
  A note takes a caller as its first token, exactly like `\f` and `\x` do. Its body must be made of extension markers; plain text directly inside a note is not accepted.

- *What may appear inside an extension marker*

  Within a user-extended marker, only other user-extended markers (`\z...`, or `\+z...` when nested) and custom attributes (`x-...`) are allowed. Markers from the common pool are not. So this parses:
  ```
  \zbadge outer \+zbadge nested\+zbadge* text\zbadge*
  \zbadge content|x-key="value"\zbadge*
  ```
  and these are parsing errors:
  ```
  \zbadge outer \nd Lord\nd* text\zbadge*
  \zbadge content|lemma="value"\zbadge*
  \c 1
  \zheading A line \v 1 verse text
  ```
  A verse cannot be part of a custom para either. A `\v` ends the custom para. When the custom para sits within a verse para such as `\p`, the verse continues in that enclosing para; otherwise, as in the last example, it is a parsing error.

- *When no markers.ext is given*

  The markers are still parsed, and the type is inferred from the syntax alone. A warning is recorded for each one, listing the node and suggesting that a markers.ext be supplied.
  ```
  \zheading A line of its own       ->  para   (no closing marker)
  \zbadge inline\zbadge*            ->  char   (closed with its own marker)
  \zalign-s\*                       ->  ms     (closed with \*)
  ```
  :warning: Notes cannot be told apart from character markers this way, since both are written as an opening marker closed by its own marker. An undeclared note-like marker is reported as `char`. Declare it in a markers.ext if you need it to come out as a `note`.

- *Filtering extension markers*

  All `\z` markers are filtered as a single group, named `user-extension`, rather than one marker at a time. See the `ZNAMESPACES` option in [Filtering on USJ](#filtering-on-usj).

- *A worked example*

  With this `markers.ext`
  ```
  \marker zheading
  \category title
  \description A custom section heading.

  \marker zbadge
  \category char
  \description A custom character marker.

  \marker zalign-s
  \category milestone
  \description A custom alignment milestone.
  ```
  this USFM
  ```
  \id GEN
  \c 1
  \p
  \v 1 Text with \zbadge inline content\zbadge* and more.
  \zheading A line of its own
  \v 2 Aligned \zalign-s|x-strong="G25320"\* text.
  ```
  gives these USJ nodes
  ```json
  {"type": "char", "content": [" inline content"], "marker": "zbadge"}
  {"type": "para", "content": [" A line of its own\n"], "marker": "zheading"}
  {"type": "ms", "marker": "zalign-s", "x-strong": "G25320"}
  ```
  and this USX
  ```xml
  <usx version="3.1.2">
    <book code="GEN" style="id"/>
    <chapter number="1" style="c" sid="GEN 1"/>
    <para style="p"><verse number="1" style="v" sid="GEN 1:1"/>Text with <char style="zbadge"> inline content</char> and more.
  <para style="zheading"> A line of its own
  </para><verse eid="GEN 1:1"/><verse number="2" style="v" sid="GEN 1:2"/>Aligned <ms style="zalign-s" x-strong="G25320"/> text.
  <verse eid="GEN 1:2"/></para>
    <chapter eid="GEN 1"/>
  </usx>
  ```
