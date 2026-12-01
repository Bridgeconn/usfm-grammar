"""Test the to_dict or json conversion API"""

import pytest
import copy
import json
import re
from jsonschema import validate
from deepdiff import DeepDiff
from src.usfm_grammar import USFMParser, Filter


from src.usfm_grammar.filters import (
    exclude_markers_in_usj,
    include_markers_in_usj,
)
from tests import (
    all_usfm_files,
    initialise_parser,
    negative_tests,
    find_all_markers,
    Filter,
    generate_USFM_from_USJ,
    parse_USFM_string,
    exclude_USX_files,
    TEST_DIR,
)

all_valid_markers = []
for member in Filter:
    all_valid_markers += member.value

test_files = all_usfm_files.copy()
for file in negative_tests:
    if file in test_files:
        test_files.remove(file)

# We give vid to the table rows, while USX(and the testsuite) has it on the table
vid_on_table_row_files = [
    f"{TEST_DIR}/bugfixes/tcc/origin.usfm",
    f"{TEST_DIR}/bugfixes/thc/origin.usfm",
    f"{TEST_DIR}/paratextTests/MissingColumnInTable/origin.usfm",
    f"{TEST_DIR}/specExamples/table/origin.usfm",
]


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.timeout(30)
def test_usj_converions_without_filter(file_path):
    """Tests if input parses without errors"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usfm_dict = test_parser.to_usj()
    assert isinstance(usfm_dict, dict)
    # usj_file_path = file_path.replace("origin.usfm", "origin.json")
    # with open(usj_file_path, 'w', encoding='utf-8') as usj_file:
    #     json.dump(usfm_dict, usj_file, indent=2 )


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.parametrize(
    "exclude_markers",
    [["v", "c"], Filter.PARAGRAPHS, Filter.TITLES + Filter.BOOK_HEADERS],
)
@pytest.mark.timeout(30)
def test_usj_converions_with_exclude_markers(file_path, exclude_markers):
    """Tests if input parses without errors"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usj_dict = test_parser.to_usj(exclude_markers=exclude_markers)
    assert isinstance(usj_dict, dict)
    all_types_in_output = get_types(usj_dict)
    for marker in exclude_markers:
        assert marker not in all_types_in_output


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.parametrize(
    "include_markers",
    [["v", "c"], Filter.PARAGRAPHS, Filter.TITLES + Filter.BOOK_HEADERS],
)
@pytest.mark.timeout(30)
def test_usj_converions_with_include_markers(file_path, include_markers):
    """Tests if input parses without errors"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usj_dict = test_parser.to_usj(include_markers=include_markers)
    assert isinstance(usj_dict, dict)
    all_types_in_output = get_types(usj_dict)
    for marker in all_types_in_output:
        if marker in all_valid_markers:
            assert marker in include_markers


def get_types(element):
    """Recursive function to find all keys in the dict output"""
    types = []
    # print(element)
    if isinstance(element, str):
        pass
    else:
        if "marker" in element:
            types.append(element["marker"])
        if element["type"] == "ref":
            types.append("ref")
        if element["type"] == "list":
            types.append("list-s")
            types.append("list-e")
        if "altnumber" in element:
            if element["marker"] == "c":
                types.append("ca")
            else:
                types.append("va")
        if "pubnumber" in element:
            if element["marker"] == "c":
                types.append("cp")
            else:
                types.append("vp")
        if "category" in element:
            types.append("cat")
        if "content" in element:
            for item in element["content"]:
                types += get_types(item)
    return types


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.timeout(30)
def test_usj_all_markers_are_in_output(file_path):
    """Tests if all markers in USFM are present in output also"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors

    all_markers_in_input = find_all_markers(file_path)

    usj_dict = test_parser.to_usj()
    all_json_types = get_types(usj_dict)
    for marker in all_markers_in_input:
        # if (marker in ["ts", "qt"] or marker.endswith("-s") or \
        #     marker.endswith("-e") or marker.startswith("z")):
        #     marker = "milestone"
        assert marker in all_json_types, print(
            f"{marker} not in {all_json_types} with all input of {all_markers_in_input}"
        )
        # f"{marker} not in {all_json_types}\nAST:{test_parser.to_syntax_tree()}\nUSJ:{usj_dict}"


USJ_SCHEMA = None
with open("../schemas/usj.js", "r", encoding="utf-8") as json_file:
    USJ_SCHEMA = json.load(json_file)


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.timeout(30)
def test_usj_output_is_valid(file_path):
    """Test generated USJ against USJ schema"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usj_dict = test_parser.to_usj()
    validate(instance=usj_dict, schema=USJ_SCHEMA)


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.timeout(30)
def test_usj_round_tripping(file_path):
    """Convert USFM to USJ and back to USFM.
    Compare first USFM and second USFM based on parse tree"""
    test_parser1, markers_ext = initialise_parser(file_path)
    assert not test_parser1.errors, test_parser1.errors
    usj_dict = test_parser1.to_usj()

    generated_USFM = generate_USFM_from_USJ(usj_dict, markers_ext=markers_ext)
    test_parser2 = parse_USFM_string(generated_USFM, markers_ext=markers_ext)
    assert not test_parser2.errors, str(test_parser2.errors)  # +"\n"+ generated_USFM

    # assert test_parser1.to_syntax_tree() == test_parser2.to_syntax_tree(), generated_USFM


def remove_newlines_in_text(usj_dict):
    """The test samples in testsuite do not preserve new lines in. But we do in usfm-grammar.
    So removing them just for comparison"""
    if "content" in usj_dict:
        for i, item in enumerate(usj_dict["content"]):
            if isinstance(item, str):
                usj_dict["content"][i] = item.replace("\n", " ")
                usj_dict["content"][i] = re.sub(r"\s+", " ", usj_dict["content"][i])
            else:
                remove_newlines_in_text(item)


def strip_text_value(usj_dict):
    """Trailing and preceding space handling can be different between tcdocs and our logic.
    Strip both before comparison"""
    if "content" in usj_dict:
        for i, item in enumerate(usj_dict["content"]):
            if isinstance(item, str):
                usj_dict["content"][i] = item.strip()
                continue
            strip_text_value(item)
        usj_dict["content"] = list(filter(lambda x: x != "", usj_dict["content"]))


def strip_default_attrib_value(usj_dict):
    """The USX samples in test suite have space in lemma values when given as default attribute"""
    if "content" in usj_dict:
        for item in usj_dict["content"]:
            if isinstance(item, dict):
                if item["type"] == "char" and item["marker"] == "w":
                    if "lemma" in item:
                        item["lemma"] = item["lemma"].strip()
                strip_default_attrib_value(item)


def add_ref_marker(usj_dict):
    """The testsuite samples have no marker on ref objects. We write marker "ref" on them,
    like style="ref" on USX ref elements. So adding it just for comparison"""
    if usj_dict.get("type") == "ref":
        usj_dict.setdefault("marker", "ref")
    if "content" in usj_dict:
        for item in usj_dict["content"]:
            if isinstance(item, dict):
                add_ref_marker(item)


def remove_vid(usj_dict):
    """Drop the vid attributes, for comparisons that are vid agnostic"""
    usj_dict.pop("vid", None)
    if "content" in usj_dict:
        for item in usj_dict["content"]:
            if isinstance(item, dict):
                remove_vid(item)


def compare_usj_with_testsuite_sample(file_path, ignore_vid=False):
    """Compare the generated USJ with the origin.json in test suite"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usx_file_path = file_path.replace("origin.usfm", "origin.xml")
    if usx_file_path not in exclude_USX_files:
        usj_dict = test_parser.to_usj()
        remove_newlines_in_text(
            usj_dict
        )  # need this if using USJ generated from tcdocs
        try:
            usj_file_path = file_path.replace("origin.usfm", "origin.json")
            with open(usj_file_path, "r", encoding="utf-8") as usj_file:
                origin_usj = json.load(usj_file)
            add_ref_marker(origin_usj)
            if ignore_vid:
                remove_vid(usj_dict)
                remove_vid(origin_usj)
            assert usj_dict == origin_usj, (
                f"generated USJ:\n{usj_dict}\n"
                + f"USJ in testsuite:\n{origin_usj}\n syntax tree: {test_parser.to_syntax_tree()}"
            )
        except FileNotFoundError:
            pass
        except AssertionError:
            strip_default_attrib_value(origin_usj)
            remove_newlines_in_text(origin_usj)
            strip_text_value(usj_dict)
            strip_text_value(origin_usj)
            dict_diff = DeepDiff(usj_dict, origin_usj, ignore_order=True)
            assert dict_diff == {}, (
                f"generated USJ:\n{usj_dict}\n"
                + f"USJ in testsuite:\n{origin_usj}\n syntax tree: {test_parser.to_syntax_tree()}"
            )


@pytest.mark.parametrize(
    "file_path", [file for file in test_files if file not in vid_on_table_row_files]
)
@pytest.mark.timeout(30)
def test_compare_usj_with_testsuite_samples(file_path):
    """Compare the generated USJ with the origin.json in test suite"""
    compare_usj_with_testsuite_sample(file_path)


@pytest.mark.parametrize("file_path", vid_on_table_row_files)
@pytest.mark.timeout(30)
def test_compare_usj_with_testsuite_samples_ignoring_vid(file_path):
    """Compare the generated USJ with the origin.json in test suite, ignoring vids.
    For samples where we differ from the testsuite only in the vid placement on tables"""
    compare_usj_with_testsuite_sample(file_path, ignore_vid=True)


def collect_table_cells(usj_obj, cells=None):
    """List (marker, align) of every table:cell in a USJ, in document order"""
    if cells is None:
        cells = []
    if isinstance(usj_obj, dict):
        if usj_obj.get("type") == "table:cell":
            cells.append((usj_obj["marker"], usj_obj.get("align")))
        for item in usj_obj.get("content", []):
            collect_table_cells(item, cells)
    return cells


@pytest.mark.parametrize("file_path", test_files)
@pytest.mark.timeout(30)
def test_table_cell_alignment_matches_testsuite(file_path):
    """Compare the align of every table cell with the origin.json in test suite"""
    usj_file_path = file_path.replace("origin.usfm", "origin.json")
    try:
        with open(usj_file_path, "r", encoding="utf-8") as usj_file:
            origin_cells = collect_table_cells(json.load(usj_file))
    except FileNotFoundError:
        pytest.skip("No origin.json in test suite")
    if not origin_cells:
        pytest.skip("No table cells in this sample")
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    assert collect_table_cells(test_parser.to_usj()) == origin_cells


def test_try_invalid_usj():
    """Ensure error is raised for incorrect USJ"""
    usj = {"some key": ["test"], "content": [["test"]]}
    error = False
    try:
        test_parser = USFMParser(from_usj=usj)
    except Exception as exce:
        assert "Ensure USJ is valid" in str(exce)
        error = True
    assert error


@pytest.mark.parametrize("file_path", ["../tests/bugfixes/custom_markers/origin.usfm"])
@pytest.mark.parametrize(
    "exclude_markers",
    [Filter.ZNAMESPACES, ['user-extension']],
)
@pytest.mark.timeout(30)
def test_usj_exclude_custom_markers(file_path, exclude_markers):
    """Tests if input parses without errors"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usj_dict = test_parser.to_usj(exclude_markers=exclude_markers)
    assert isinstance(usj_dict, dict)
    all_types_in_output = get_types(usj_dict)
    assert all_types_in_output, "Expected non z-markers to be retained"
    for marker in all_types_in_output:
        assert not marker.startswith('z'), f"{marker} should have been excluded"

@pytest.mark.parametrize("file_path", ["../tests/bugfixes/custom_markers/origin.usfm"])
@pytest.mark.parametrize(
    "include_markers",
    [Filter.ZNAMESPACES, ['user-extension']],
)
@pytest.mark.timeout(30)
def test_usj_include_custom_markers(file_path, include_markers):
    """Tests if input parses without errors"""
    test_parser, _ = initialise_parser(file_path)
    assert not test_parser.errors, test_parser.errors
    usj_dict = test_parser.to_usj(include_markers=include_markers)
    assert isinstance(usj_dict, dict)
    all_types_in_output = get_types(usj_dict)
    assert all_types_in_output, "Expected the z-markers to be retained"
    for marker in all_types_in_output:
        assert marker.startswith('z'), f"{marker} should have been filtered out"


SAMPLE_FOR_MUTATION_TEST = "../tests/bugfixes/custom_markers/origin.usfm"


@pytest.mark.timeout(30)
def test_filter_members_are_not_mutated():
    """Filter members are shared lists; to_usj must not append 'list-s/e' to them"""
    before = list(Filter.LISTS)
    assert before, "Filter.LISTS should be defined and non-empty"
    for _ in range(3):
        test_parser, _ = initialise_parser(SAMPLE_FOR_MUTATION_TEST)
        test_parser.to_usj(include_markers=Filter.LISTS)
        test_parser, _ = initialise_parser(SAMPLE_FOR_MUTATION_TEST)
        test_parser.to_usj(exclude_markers=Filter.LISTS)
    assert list(Filter.LISTS) == before


@pytest.mark.timeout(30)
def test_caller_marker_list_is_not_mutated():
    """A list passed in by the caller must come back unchanged"""
    my_markers = ["list-s", "p"]
    test_parser, _ = initialise_parser(SAMPLE_FOR_MUTATION_TEST)
    test_parser.to_usj(include_markers=my_markers)
    assert my_markers == ["list-s", "p"]


@pytest.mark.timeout(30)
def test_filters_do_not_mutate_input_usj():
    """Filters must return a new tree, leaving the caller's USJ object as it was"""
    test_parser, _ = initialise_parser("../tests/specExamples/chapter-verse/origin.usfm")
    usj_dict = test_parser.to_usj()
    before = copy.deepcopy(usj_dict)
    kept = include_markers_in_usj(usj_dict, list(Filter.BCV) + ["USJ"])
    assert usj_dict == before, "input USJ was modified by include_markers_in_usj"
    assert kept != usj_dict, "filtering should have changed something"

    removed = exclude_markers_in_usj(usj_dict, list(Filter.PARAGRAPHS))
    assert usj_dict == before, "input USJ was modified by exclude_markers_in_usj"
    assert removed != usj_dict, "filtering should have changed something"


def _usj_with_nested_object():
    """Real USJ only holds strings beside 'content'; this guards the general case"""
    return {
        "type": "USJ",
        "version": "3.1",
        "content": [
            {
                "type": "para",
                "marker": "p",
                "meta": {"nested": ["a"]},
                "content": ["some text"],
            }
        ],
    }


@pytest.mark.timeout(30)
def test_include_filter_deep_copies_non_primitive_values():
    """No object reachable from the output may be shared with the input"""
    usj_dict = _usj_with_nested_object()
    kept = include_markers_in_usj(usj_dict, ["p", "USJ"])
    kept["content"][0]["meta"]["nested"].append("mutated")
    assert usj_dict["content"][0]["meta"]["nested"] == ["a"], "input was reached"


@pytest.mark.timeout(30)
def test_exclude_filter_deep_copies_non_primitive_values():
    """No object reachable from the output may be shared with the input"""
    usj_dict = _usj_with_nested_object()
    removed = exclude_markers_in_usj(usj_dict, ["rem"])
    removed["content"][0]["meta"]["nested"].append("mutated")
    assert usj_dict["content"][0]["meta"]["nested"] == ["a"], "input was reached"


@pytest.mark.timeout(30)
def test_fm_is_filtered_with_notes():
    """\\fm marks point at a footnote, so the NOTES filter group covers them"""
    test_parser = USFMParser(
        "\\id GEN\n\\c 1\n\\p\n\\v 1 Word\\f * \\ft note.\\f* one.\n"
        "\\v 2 The earth\\fm *\\fm* was.\n"
    )
    assert not test_parser.errors, test_parser.errors
    without_notes = json.dumps(test_parser.to_usj(exclude_markers=Filter.NOTES))
    assert '"fm"' not in without_notes and "*" not in without_notes, without_notes
    only_notes = test_parser.to_usj(include_markers=Filter.NOTES)["content"]
    assert {"type": "char", "marker": "fm", "content": ["*"]} in only_notes, only_notes
