"""To test parsing success/errors for USFM/X committee's test suite"""

import json
import re
import pytest
from lxml import etree

from src.usfm_grammar import USFMParser
from src.usfm_grammar.usx_generator import USFM_VERSION
from tests import (
    all_usfm_files,
    initialise_parser,
    is_valid_usfm,
    negative_tests,
    find_all_markers,
)

test_files = all_usfm_files.copy()


@pytest.mark.parametrize("file_path", test_files)
def test_error_less_parsing(file_path):
    """Tests if input parses with or without errors, as expected"""
    test_parser, _ = initialise_parser(file_path)
    if is_valid_usfm(file_path):
        # positive tests
        assert not test_parser.errors, test_parser.errors
    else:
        # negative tests
        # assert test_parser.errors, "file has errors, but passed\n"+test_parser.to_syntax_tree()
        assert test_parser.errors or "MISSING" in test_parser.to_syntax_tree(), (
            "file has errors, but passed\n" + test_parser.to_syntax_tree()
        )


positive_files = test_files.copy()
for file in negative_tests:
    if file in positive_files:
        positive_files.remove(file)


def get_nodes(node):
    """Recursive function to traverse the syntax tree"""
    nodes = [node.type]
    if len(node.children) > 0:
        for child in node.children:
            nodes += get_nodes(child)
    return nodes


@pytest.mark.parametrize("file_path", positive_files)
@pytest.mark.timeout(30)
def test_all_markers_are_in_output(file_path):
    """Tests if all markers in USFM are present in output also"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors

    all_markers_in_input = find_all_markers(file_path, keep_number=False)

    all_nodes_in_st = get_nodes(test_parser.syntax_tree)
    for marker in all_markers_in_input:
        node_name = marker
        if marker in ["list-s", "list-e"]:
            node_name = marker.replace("-", "_")
        elif marker.startswith("z"):
            found = False
            for node in all_nodes_in_st:
                if node.startswith("zNameSpace"):
                    found = True
                    break
            assert found, marker
            continue
        elif (
            marker in ["qte", "qts", "ts"]
            or marker.endswith("-e")
            or marker.endswith("-s")
        ):
            node_name = "milestone"
        elif marker in ["xt"]:
            node_name = "crossref"
        # A marker used nested (\+nd) gets its own "<marker>Nested" node in the tree
        assert (
            node_name in all_nodes_in_st or f"{marker}Nested" in all_nodes_in_st
        ), marker


USFM_WITH_ERROR = """
\\id GEN
\\c 1
\\p
\\v 1 correct verse one
\\v 2 correct verse two
\\p
\\v3 wrong verse
\\c 3
\\v 1 verse in chapter without paragraph
\\p
\\v 2 a correct verse following one without para
\\c 4
\\s5
\\p
\\v 1 correct verse three after s5
"""


def test_partial_parsing_with_errors():
    """Test use of ignore_errors flag to obtain some output even when input has errors"""
    test_parser = USFMParser(USFM_WITH_ERROR)
    assert test_parser.errors

    # without ignore_errors flag
    def use_API_negative(test_parser, api_str_expression):
        """negative tests to ensure exception is raised"""
        threw_error = False
        try:
            eval(api_str_expression)
        except Exception as exe:
            assert "Errors present:" in str(exe), api_str_expression
            assert "Use ignore_errors=True" in str(exe)
            threw_error = True
        assert threw_error

    use_API_negative(test_parser, "test_parser.to_usj()")
    use_API_negative(test_parser, "test_parser.to_list()")
    use_API_negative(test_parser, "test_parser.to_usx()")

    # with ignore_errors=True
    def use_API_positive(test_parser, api_str_expression):
        """positive tests to ensure correct portions are made available in output"""
        output = eval(api_str_expression)
        if isinstance(output, etree._Element):
            str_output = etree.tostring(output).decode("utf-8")
        else:
            str_output = str(output)
        assert "correct verse one" in str_output, api_str_expression
        assert "correct verse two" in str_output, api_str_expression
        assert "correct verse three after s5" in str_output, api_str_expression

    use_API_positive(test_parser, "test_parser.to_usj(ignore_errors=True)")
    use_API_positive(test_parser, "test_parser.to_list(ignore_errors=True)")
    use_API_positive(test_parser, "test_parser.to_usx(ignore_errors=True)")


CRLF_USFM = (
    "\\id GEN test\r\n\\c 1\r\n\\p\r\n\\v 1 crlf text\r\n"
    "\\v 2 more \\w word\\w* end\r\n\\q1 poem\r"
)


def test_crlf_line_endings_normalized():
    """CRLF and CR line endings in input should not leak into outputs"""
    test_parser = USFMParser(CRLF_USFM)
    assert not test_parser.errors, test_parser.errors
    lf_parser = USFMParser(CRLF_USFM.replace("\r\n", "\n").replace("\r", "\n"))
    assert "\r" not in test_parser.usfm
    usj = test_parser.to_usj()
    assert usj == lf_parser.to_usj()
    assert "\\r" not in json.dumps(usj)
    usx = etree.tostring(test_parser.to_usx()).decode("utf-8")
    assert "\r" not in usx and "&#13;" not in usx
    biblenlp = test_parser.to_biblenlp_format()
    assert biblenlp["text"] == ["crlf text", "more word end  poem"]
    assert "\r" not in str(test_parser.to_list())
    assert "\r" not in USFMParser(from_usj=usj).usfm


def test_usfm_version_line_in_generated_usfm():
    """\\usfm line should be followed by exactly one newline in USJ and USX to USFM"""
    test_parser = USFMParser("\\id GEN test\n\\c 1\n\\p\n\\v 1 one\n\\v 2 two\n")
    for usfm in [
        USFMParser(from_usj=test_parser.to_usj()).usfm,
        USFMParser(from_usx=test_parser.to_usx()).usfm,
    ]:
        assert re.search(r"\\id GEN test\n\\usfm [\d.]+\n\\c 1", usfm), repr(usfm)
    biblenlp_parser = USFMParser(
        from_biblenlp={"vref": ["GEN 1:1", "GEN 1:"], "text": ["one", "tail"]}
    )
    assert biblenlp_parser.usfm.endswith("\\v 1 one tail"), repr(biblenlp_parser.usfm)


REVERSE_CONVERSION_USFM = (
    "\\id GEN test\n\\c 1\n\\p\n\\v 1 The \\bk Acts\\bk* is \\w one\\w* \\w two\\w*\n"
    '\\qt-s |sid="q1"\\*quoted\\qt-e |eid="q1"\\*\n'
    '\\v 2 three \\fig cap|src="a.png"\\fig* end \\v 3 same line\n'
)
REVERSE_CONVERSION_EXPECTED = (
    "\\id GEN test\n\\usfm 3.1.2\n\\c 1\n"
    "\\p \\v 1 The \\bk Acts\\bk* is \\w one\\w* \\w two\\w*\n"
    '\\qt-s |sid="q1"\\*quoted\\qt-e |eid="q1"\\*\n'
    '\\v 2 three \\fig cap|src="a.png"\\fig* end \\v 3 same line\n'
)


def test_usj_and_usx_to_usfm_output():
    """USJ and USX to USFM output is kept identical across python, node and web modules"""
    test_parser = USFMParser(REVERSE_CONVERSION_USFM)
    assert not test_parser.errors, test_parser.errors
    expected = REVERSE_CONVERSION_EXPECTED.replace("3.1.2", USFM_VERSION)
    assert USFMParser(from_usj=test_parser.to_usj()).usfm == expected
    assert USFMParser(from_usx=test_parser.to_usx()).usfm == expected


QUOTED_ATTRIBUTES_USJ = {
    "type": "USJ",
    "version": "3.1.2",
    "content": [
        {"type": "book", "marker": "id", "code": "GEN", "content": []},
        {"type": "chapter", "marker": "c", "number": "1", "sid": "GEN 1"},
        {
            "type": "para",
            "marker": "p",
            "content": [
                {"type": "verse", "marker": "v", "number": "1", "sid": "GEN 1:1"},
                {"type": "char", "marker": "w", "content": ["word"], "lemma": '"lemma"'},
                " ",
                {"type": "figure", "marker": "fig", "content": ["cap"], "file": '"a.png"'},
                " ",
                {"type": "ms", "marker": "qt-s", "sid": '"q1"'},
                "text",
            ],
        },
    ],
}
QUOTED_ATTRIBUTES_USX = (
    '<usx version="3.1.2"><book code="GEN" style="id"/>'
    '<chapter number="1" style="c" sid="GEN 1"/><para style="p">'
    '<verse number="1" style="v" sid="GEN 1:1"/>'
    '<char style="w" closed="true" lemma="&quot;lemma&quot;">word</char> '
    '<figure style="fig" file="&quot;a.png&quot;">cap</figure> '
    '<ms style="qt-s" sid="&quot;q1&quot;"/>text</para></usx>'
)
QUOTED_ATTRIBUTES_EXPECTED = (
    "\\id GEN \n\\usfm 3.1.2\n\\c 1\n"
    '\\p \\v 1 \\w word|lemma="lemma"\\w* \\fig cap|src="a.png"\\fig* '
    '\\qt-s |sid="q1"\\*text\n'
)


def test_quotes_removed_from_attribute_values():
    """Double quotes in attribute values of USJ or USX are not written to USFM"""
    expected = QUOTED_ATTRIBUTES_EXPECTED.replace("3.1.2", USFM_VERSION)
    for usfm in [
        USFMParser(from_usj=QUOTED_ATTRIBUTES_USJ).usfm,
        USFMParser(from_usx=etree.fromstring(QUOTED_ATTRIBUTES_USX)).usfm,
    ]:
        assert usfm == expected
        assert not USFMParser(usfm).errors


UNDECLARED_Z_USFM = "\\id GEN\n\\c 1\n\\p\n\\v 1 text \\zfoo word\\zfoo* end\n\\zbar\n"
Z_MARKERS_EXT = "\\marker zfoo\n\\category char\n\n\\marker zbar\n\\category para\n"


@pytest.mark.parametrize("api", ["to_usj", "to_usx", "to_list", "to_biblenlp_format"])
def test_undeclared_z_marker_warnings(api):
    """Undeclared z markers produce a warning each, declared ones do not"""
    test_parser = USFMParser(UNDECLARED_Z_USFM)
    getattr(test_parser, api)()
    assert len(test_parser.warnings) == 2, test_parser.warnings
    for warning in test_parser.warnings:
        assert warning.startswith("Encountered Undefined z node: (zNameSpaceUndefined")
        assert warning.endswith("Use markers.ext to define user extended marker types.")
    test_parser = USFMParser(UNDECLARED_Z_USFM, markers_ext=Z_MARKERS_EXT)
    getattr(test_parser, api)()
    assert test_parser.warnings == []


EXTRA_SPACES_USFM = (
    "\\id GEN test\n\\c 1\n\\p\n"
    '\\v 1 text\\f +   \\fr 1.1 \\ft  two spaces\\f* and \\fig   cap|src="a.png"\\fig* end\n'
    '\\v 2 b\\f +\\fr 1.2 \\ft no space\\f* see \\jmp  RSV|link-href="#x"\\jmp*\n  \n'
    "\\v 3 c\n"
)
EXTRA_SPACES_EXPECTED = (
    "\\id GEN test\n\\usfm 3.1.2\n\\c 1\n"
    "\\p \\v 1 text\\f +   \\fr 1.1 \\fr*\\ft  two spaces\\ft*\\f* and "
    '\\fig   cap|src="a.png"\\fig* end\n'
    "\\v 2 b\\f +\\fr 1.2 \\fr*\\ft no space\\ft*\\f* see "
    '\\jmp  RSV|link-href="#x"\\jmp*\n  \n'
    "\\v 3 c\n"
)


def test_spaces_from_input_are_kept_in_generated_usfm():
    """Spaces and line breaks in USJ/USX text are kept as they are in the generated USFM"""
    test_parser = USFMParser(EXTRA_SPACES_USFM)
    assert not test_parser.errors, test_parser.errors
    usj = test_parser.to_usj()
    expected = EXTRA_SPACES_EXPECTED.replace("3.1.2", USFM_VERSION)
    for usfm in [
        USFMParser(from_usj=usj).usfm,
        USFMParser(from_usx=test_parser.to_usx()).usfm,
    ]:
        assert usfm == expected
        assert USFMParser(usfm).to_usj() == usj


@pytest.mark.parametrize("verse_text", ["one\r\ntwo", "one\rtwo", "one\ntwo"])
def test_line_endings_in_text_to_usfm(verse_text):
    """CRLF and CR in USJ text become a single LF in the generated USFM"""
    usj = {
        "type": "USJ",
        "version": "3.1.2",
        "content": [
            {"type": "book", "marker": "id", "code": "GEN", "content": []},
            {"type": "chapter", "marker": "c", "number": "1", "sid": "GEN 1"},
            {
                "type": "para",
                "marker": "p",
                "content": [
                    {"type": "verse", "marker": "v", "number": "1", "sid": "GEN 1:1"},
                    verse_text,
                ],
            },
        ],
    }
    usfm = USFMParser(from_usj=usj).usfm
    assert usfm.endswith("\\v 1 one\ntwo\n"), repr(usfm)

custom_names_ext = """
\\marker zpb
\\category milestone
\\description A custom milestone marker.
"""


def test_custom_marker_names_are_kept():
    """With a markers.ext, the usfm attribute, the generated USFM and the error
    messages carry the marker names the input used, not the customType_ prefixes
    that are substituted for parsing"""
    usfm = '\\id GEN\n\\c 1\n\\p\n\\v 1 Alpha \\zpb |x-page="4"\\* beta.\n'
    test_parser = USFMParser(usfm, markers_ext=custom_names_ext)
    assert not test_parser.errors, test_parser.errors
    assert test_parser.usfm == usfm

    regenerated = USFMParser(
        from_usj=test_parser.to_usj(), markers_ext=custom_names_ext
    ).usfm
    assert "custom" not in regenerated
    assert "\\zpb" in regenerated
    assert not USFMParser(regenerated).errors

    bad_parser = USFMParser("\\zpb\\*\n" + usfm, markers_ext=custom_names_ext)
    assert bad_parser.errors
    assert "custom" not in str(bad_parser.errors)
    assert "\\zpb" in str(bad_parser.errors)


@pytest.mark.parametrize(
    "usfm",
    [
        "\\id GEN\n\\c 1\n\\p\n\\v 1 A \\zpb\\* b \\qwerty c\n",
        "\\id GEN\n\\c 1\n\\p\n\\v 1 A \\zpb\\* b \\w c \\v 2 d\n",
    ],
)
def test_error_positions_count_input_columns(usfm):
    """With a markers.ext, error and missing node positions are the columns of
    the input, not of the text with customType_ prefixes that is parsed"""
    with_ext = USFMParser(usfm, markers_ext=custom_names_ext).errors
    without_ext = USFMParser(usfm).errors
    assert with_ext, "expected a parse error"
    assert with_ext == without_ext


@pytest.mark.parametrize(
    "usfm,first_error",
    [
        (
            "\\customMS_zzz\\*\n\\id GEN\n\\c 1\n\\p\n\\v 1 x\n",
            ("At 1:0", "\\customMS_zzz\\*"),
        ),
        (
            "\\id GEN\n\\c 1\n\\p\n\\v 1 A \\customMS_zzz\\* b \\qwerty c\n",
            ("At 4:25", "\\qwerty c"),
        ),
    ],
)
def test_only_inserted_prefixes_are_restored(usfm, first_error):
    """A customType_ name written in the input itself was not inserted by the
    parser, so error snippets and positions leave it as it is, with or without
    a markers.ext"""
    assert USFMParser(usfm).errors[0] == first_error
    assert USFMParser(usfm, markers_ext=custom_names_ext).errors[0] == first_error


def test_usx_ref_has_style():
    """USX ref elements carry style="ref" along with loc, as in the node
    and web modules"""
    test_parser = USFMParser(
        '\\id GEN test\n\\c 1\n\\p\n\\v 1 see \\ref Mark 1.1|loc="MRK 1:1"\\ref* here\n'
    )
    assert not test_parser.errors, test_parser.errors
    refs = test_parser.to_usx().findall(".//ref")
    assert [ref.attrib for ref in refs] == [{"style": "ref", "loc": "MRK 1:1"}]


def test_usj_ref_has_marker():
    """USJ ref objects carry marker "ref" along with loc, like the style
    attribute on USX ref elements"""
    test_parser = USFMParser(
        '\\id GEN test\n\\c 1\n\\p\n\\v 1 see \\ref Mark 1.1|loc="MRK 1:1"\\ref* here\n'
    )
    assert not test_parser.errors, test_parser.errors
    para = test_parser.to_usj()["content"][2]
    refs = [item for item in para["content"] if isinstance(item, dict) and item["type"] == "ref"]
    assert refs == [
        {"type": "ref", "marker": "ref", "loc": "MRK 1:1", "content": ["Mark 1.1"]}
    ]


REF_IN_TEXT = '\\ref Ps. 1:2|loc="PSA 1:2"\\ref*'
FIG_IN_TEXT = '\\fig A picture|src="a.jpg" size="col" ref="1:1"\\fig*'


@pytest.mark.parametrize("marker, before_chapter", [
    ("mt1", True), ("ip", True), ("is1", True),
    ("s1", False), ("cd", False), ("d", False), ("q1", False),
])
@pytest.mark.parametrize("inline, usj_type, usx_tag", [
    (REF_IN_TEXT, "ref", "ref"),
    (FIG_IN_TEXT, "figure", "figure"),
])
def test_ref_and_fig_stay_in_their_paragraph(  # pylint: disable=too-many-arguments
        marker, before_chapter, inline, usj_type, usx_tag):
    """A \\ref or \\fig in a heading, title, intro or poetry paragraph stays
    inside that paragraph in USJ and USX, as it does in \\p"""
    line = f"\\{marker} See {inline} here\n"
    usfm = ("\\id PSA\n" + (line if before_chapter else "") + "\\c 1\n"
            + ("" if before_chapter else line) + "\\p\n\\v 1 a\n")
    test_parser = USFMParser(usfm)
    assert not test_parser.errors, test_parser.errors

    usj = test_parser.to_usj()
    para = next(item for item in usj["content"] if item.get("marker") == marker)
    assert [item["type"] for item in para["content"] if isinstance(item, dict)] == [usj_type]
    assert not any(item.get("type") == usj_type for item in usj["content"])

    usx = test_parser.to_usx()
    assert [el.getparent().get("style") for el in usx.iter(usx_tag)] == [marker]

    assert USFMParser(from_usj=usj).to_usj() == usj


DECLARED_MILESTONES_USFM = (
    "\\id GEN\n"
    "\\is1 Background \\zpb |x-page=\"4\"\\*\n"
    "\\ip An \\zpb |x-page=\"5\"\\* introduction\n"
    "\\c 1\n"
    "\\s1 The \\zpb |x-page=\"6\"\\* Creation\n"
    "\\zfoo A custom paragraph\n"
    "\\p\n\\v 1 a\n"
)


def test_declared_milestones_stay_in_headings_and_intro():
    """A custom milestone declared in markers.ext stays inside a heading or
    introduction paragraph, while an undeclared custom marker on the next line
    is still a paragraph of its own, not part of the heading"""
    test_parser = USFMParser(DECLARED_MILESTONES_USFM, markers_ext=custom_names_ext)
    assert not test_parser.errors, test_parser.errors

    usj = test_parser.to_usj()
    for marker in ["is1", "ip", "s1"]:
        para = next(item for item in usj["content"] if item.get("marker") == marker)
        assert [item["marker"] for item in para["content"] if isinstance(item, dict)] == ["zpb"]
    assert [item["marker"] for item in usj["content"] if item.get("type") == "para"] == [
        "is1", "ip", "s1", "zfoo", "p"]

    usx = test_parser.to_usx()
    assert [el.getparent().get("style") for el in usx.iter("ms")] == ["is1", "ip", "s1"]
    assert all(el.getparent().tag == "usx" for el in usx.iter("para"))

    assert USFMParser(from_usj=usj, markers_ext=custom_names_ext).to_usj() == usj


HEADER_MILESTONES = [
    ("\\ts\\*", {"type": "ms", "marker": "ts"}),
    ("\\zpb |x-page=\"4\"\\*", {"type": "ms", "marker": "zpb", "x-page": "4"}),
]


@pytest.mark.parametrize("milestone, expected", HEADER_MILESTONES)
def test_milestones_stay_out_of_header_and_cp(milestone, expected):
    """\\h, \\toc, \\toca and \\cp take no milestones: one after their text stays
    a sibling, as before, and is not lost in the chapter's pubnumber"""
    usfm = (
        "\\id GEN\n"
        f"\\h Genesis {milestone}\n"
        f"\\toc1 The Book of Genesis {milestone}\n"
        f"\\toca1 Genesis Alternate {milestone}\n"
        "\\c 1\n"
        f"\\cp A {milestone}\n"
        "\\p\n\\v 1 a\n"
    )
    test_parser = USFMParser(usfm, markers_ext=custom_names_ext)
    assert not test_parser.errors, test_parser.errors

    usj = test_parser.to_usj()
    assert [item["type"] for item in usj["content"]] == [
        "book", "para", "ms", "para", "ms", "para", "ms", "chapter", "ms", "para"]
    assert [usj["content"][index] for index in (2, 4, 6, 8)] == [expected] * 4
    assert usj["content"][7]["pubnumber"] == "A"

    usx = test_parser.to_usx()
    assert [el.getparent().tag for el in usx.iter("ms")] == ["usx"] * 4

    # the regenerated USFM puts each milestone on a line of its own, so the
    # text before it gains a newline; everything else must be the same
    usj_again = USFMParser(from_usj=usj, markers_ext=custom_names_ext).to_usj()
    for index in (1, 3, 5):
        para = usj_again["content"][index]
        para["content"] = [text.removesuffix("\n") for text in para["content"]]
    assert usj_again == usj


@pytest.mark.parametrize("marker", ["h", "toc1", "toca1", "cp"])
@pytest.mark.parametrize("milestone, _expected", HEADER_MILESTONES)
def test_milestones_inside_header_and_cp_text_are_errors(marker, milestone, _expected):
    """A milestone in the middle of \\h, \\toc, \\toca or \\cp text is an error"""
    line = f"\\{marker} A {milestone} B\n"
    usfm = ("\\id GEN\n" + (f"\\c 1\n{line}" if marker == "cp" else f"{line}\\c 1\n")
            + "\\p\n\\v 1 a\n")
    assert USFMParser(usfm, markers_ext=custom_names_ext).errors
