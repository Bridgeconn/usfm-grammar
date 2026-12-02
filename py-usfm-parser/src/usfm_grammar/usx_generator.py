"""Logics for syntax-tree to xml(USX) conversions"""
import re
from lxml import etree
from tree_sitter import QueryCursor
from usfm_grammar.queries import create_queries_as_needed

REF_PATTERN = re.compile(r"(\w+) (\d+):([\d\w]+(-[\d\w]+)?)")
USFM_VERSION = "3.1.2"

class USXGenerator:  # pylint: disable=too-many-instance-attributes
    """A binding for all methods used in generating USX from Syntax tree"""

    # handled alike by the node_2_usx_generic method
    PARA_STYLE_MARKERS = [
        "ide", "h", "toc", "toca",  # identification
        "imt", "is", "ip", "ipi", "im", "imi", "ipq", "imq",
        "ipr", "ipc", "iq", "ib", "ili", "iot", "io", "iex", "imte", "ie",  # intro
        "mt", "mte", "cl", "cd", "ms", "mr", "s", "sr", "r", "d", "sp", "sd",  # titles
        "q", "qr", "qc", "qa", "qm", "qd",  # poetry
        "lh", "li", "lf", "lim", # lists
        "sts", "rem", "lit", "restore",  # comments
        "b",
    ]

    NOTE_MARKERS = ["f", "fe", "ef", "efe", "x", "ex"]
    CHAR_STYLE_MARKERS = [
        "add", "bk", "dc", "ior", "iqt", "k", "litl", "nd", "ord",
        "pn", "png", "qac", "qs", "qt", "rq", "sig", "sls", "tl", "wj", "pl", "ta",  # Special-text
        "em", "bd", "bdit", "it", "no", "sc", "sup",  # character styling
        "rb", "pro", "w", "wh", "wa", "wg","wl",  # special-features
        "lik", "liv",  # structred list entries
        "jmp",
        "fr", "ft", "fk", "fq", "fqa", "fl", "fw", "fp", "fv", "fdc", "fm",  # footnote-content
        "xo", "xop", "xt", "xta", "xk", "xq", "xot", "xnt", "xdc",  # crossref-content
    ]
    NESTED_CHAR_STYLE_MARKERS = [item + "Nested" for item in CHAR_STYLE_MARKERS]
    DEFAULT_ATTRIB_MAP = {
        "w": "lemma",
        "wl": "lang",
        "rb": "gloss",
        "xt": "href",
        "fig": "alt",
        "xt_standalone": "href",
        "xtNested": "href",
        "ref": "loc",
        "milestone": "who",
        "k": "key",
        "tl": "lang",
        "vid": "ref",
    }
    TABLE_CELL_MARKERS = ["tc", "th", "tcr", "thr", "tcc", "thc"]
    MISC_MARKERS = ["fig", "cat", "esb", "b", "ph", "pi"]
    OTHER_PARA_NESTABLES = [
        "text",
        "footnote",
        "crossref",
        "verseText",
        "v",
        "b",
        "milestone",
        "ref",
        "fig",
        # the node types in _zNameSpace of the grammar
        "zNameSpacePara",
        "zNameSpaceChar",
        "zNameSpaceMS",
        "zNameSpaceNote",
        "zNameSpaceUndefined",
    ]
    # Paragraph markers with TextType VerseText, as per
    # https://docs.usfm.bible/usfm/3.1.2/para/index.html (numbers stripped)
    VERSE_TEXT_PARA_MARKERS = ["p", "m", "mi", "nb", "pc", "ph", "pi", "pm", "pmc", "pmo",
                               "pmr", "po", "pr", "cls", "lit", "b", "q", "qc", "qd", "qm",
                               "qr", "li", "lh", "lf", "lim", "tr", "d"]
    MARKER_LISTS = {
        "para_style": PARA_STYLE_MARKERS,
        "note": NOTE_MARKERS,
        "char_style": CHAR_STYLE_MARKERS,
        "nested_char_style": NESTED_CHAR_STYLE_MARKERS,
        "table_cell": TABLE_CELL_MARKERS,
        "misc": MISC_MARKERS,
        "other_para_nestables": OTHER_PARA_NESTABLES,
        "verse_text_para": VERSE_TEXT_PARA_MARKERS,
    }
    MARKER_SETS = {
        "table_cell": set(TABLE_CELL_MARKERS),
        "char_style": set(CHAR_STYLE_MARKERS),
        "nested_char_style": set(NESTED_CHAR_STYLE_MARKERS),
        "other_para_nestables": set(OTHER_PARA_NESTABLES),
        "note_markers": set(NOTE_MARKERS),
        "para_style": set(PARA_STYLE_MARKERS),
        "misc": set(MISC_MARKERS),
        "verse_text_para": set(VERSE_TEXT_PARA_MARKERS),
    }

    def __init__(self, tree_sitter_language_obj, usfm_bytes, usx_root_element=None):
        """Initialize the class with usfm language and an empty output"""
        self.usfm_language = tree_sitter_language_obj
        self.usfm = usfm_bytes
        self.warnings = []
        self.errors = []
        if usx_root_element is None:
            self.xml_root_node = etree.Element("usx")
            self.xml_root_node.set("version", USFM_VERSION)
        else:
            self.xml_root_node = usx_root_element
        self.parse_state = {
            "book_slug": None,
            "current_chapter": None,
            "prev_verse_parent": None,
            "prev_verse_sid_to_close": None,
            "prev_chapter_sid": None,
            "prev_verse": None,
            "vid-h": None,
            "vid-ref": None,
            # nodes given a vid, to be kept only if the verse continues
            "pending_vids": [],
            # whether text being processed is verse text
            "in_verse_text": False,
            # sidebar content is not verse text, whatever its para markers
            "in_sidebar": False,
        }
        self.dispatch_map = self._populate_dispatch_map()
        self.queries = {}

    def _get_query(self, name):
        """Get or create a query by name"""
        if name not in self.queries:
            self.queries[name] = self._create_query(name)
        return self.queries[name]

    def _create_query(self, name):
        """Create a query by name"""
        return create_queries_as_needed(name, self.usfm_language)

    def _node_2_usx_id(self, node, parent_xml_node):
        """build id node in USX"""
        id_cursor = QueryCursor(self._get_query("id"))
        id_captures = id_cursor.captures(node)
        code = self.usfm[id_captures['book-code'][0].start_byte :
                         id_captures['book-code'][0].end_byte].decode("utf-8")\
            if 'book-code' in id_captures else None
        desc = self.usfm[id_captures['desc'][0].start_byte :
                         id_captures['desc'][0].end_byte].decode("utf-8")\
            if 'desc' in id_captures else None

        book_xml_node = etree.SubElement(parent_xml_node, "book")
        book_xml_node.set("code", code)
        book_xml_node.set("style", "id")
        self.parse_state["book_slug"] = code
        if desc is not None and desc.strip() != "":
            book_xml_node.text = desc.strip()

    def _node_2_usx_c(self, node, parent_xml_node):
        """Build c, the chapter milestone node in usx"""
        chap_cursor = QueryCursor(self._get_query("chapter"))
        chap_cap = chap_cursor.captures(node)
        chap_num = self.usfm[
            chap_cap['chap-num'][0].start_byte : chap_cap['chap-num'][0].end_byte
        ].decode("utf-8")
        chap_ref = self.parse_state["book_slug"] + " " + chap_num
        self.parse_state["prev_chapter_sid"] = chap_ref
        chap_xml_node = etree.SubElement(parent_xml_node, "chapter")
        chap_xml_node.set("number", chap_num)
        chap_xml_node.set("style", "c")
        chap_xml_node.set("sid", chap_ref)
        self.parse_state["current_chapter"] = chap_num
        alt_num = self.usfm[chap_cap['alt-num'][0].start_byte :
                             chap_cap['alt-num'][0].end_byte].decode("utf-8")\
            if 'alt-num' in chap_cap else None
        pub_num = self.usfm[chap_cap['pub-num'][0].start_byte :
                            chap_cap['pub-num'][0].end_byte].decode("utf-8")\
            if 'pub-num' in chap_cap else None
        if alt_num is not None:
            chap_xml_node.set("altnumber", alt_num.strip())
        if pub_num is not None:
            chap_xml_node.set("pubnumber", pub_num.strip())
        for child in node.children:
            if child.type in ["cl", "cd"]:
                self.node_2_usx(child, parent_xml_node)

    def _node_2_usx_chapter(self, node, parent_xml_node):
        """build chapter node in USX"""
        for child in node.children:
            if child.type == "c":
                self._node_2_usx_c(child, parent_xml_node)
            else:
                self.node_2_usx(child, parent_xml_node)

        self._resolve_pending_vids(verse_continues=False)
        last_verse = self.parse_state["prev_verse"]
        if last_verse is not None and last_verse.get("eid") is None:
            v_end_xml_node = etree.Element("verse")
            v_end_xml_node.set("eid", last_verse.get("sid"))
            self.parse_state["prev_verse"] = None
            self.parse_state["prev_verse_sid_to_close"] = None
            last_sibbling = parent_xml_node[-1]
            if last_sibbling.tag == "para":
                last_sibbling.append(v_end_xml_node)
            elif last_sibbling.tag == "table":
                rows = list(last_sibbling)
                rows[-1].append(v_end_xml_node)
            else:
                parent_xml_node.append(v_end_xml_node)
        chap_end_xml_node = etree.SubElement(parent_xml_node, "chapter")
        chap_ref = self.parse_state["book_slug"] + " " + self.parse_state["current_chapter"]
        chap_end_xml_node.set("eid", chap_ref)
        self.parse_state["prev_chapter_sid"] = None

    def _node_2_usx_verse(self, node, parent_xml_node):
        """build verse node in USX"""
        self._resolve_pending_vids(verse_continues=False)
        eid = self.parse_state["prev_verse_sid_to_close"]
        if eid is not None:
            prev_para = self.parse_state["prev_verse_parent"]
            v_end_xml_node = etree.SubElement(prev_para, "verse")
            v_end_xml_node.set("eid", eid)
            self.parse_state["prev_verse_sid_to_close"] = None
        verse_cursor = QueryCursor(self._get_query("verseNumCap"))
        verse_num_cap = verse_cursor.captures(node)
        verse_num = self.usfm[
            verse_num_cap['vnum'][0].start_byte : verse_num_cap['vnum'][0].end_byte
        ].decode("utf-8")
        v_xml_node = etree.SubElement(parent_xml_node, "verse")
        self.parse_state["prev_verse"] = v_xml_node
        alt_num = self.usfm[verse_num_cap['alt'][0].start_byte :
                            verse_num_cap['alt'][0].end_byte].decode("utf-8")\
            if 'alt' in verse_num_cap else None
        pub_num = self.usfm[verse_num_cap['vp'][0].start_byte :
                            verse_num_cap['vp'][0].end_byte].decode("utf-8")\
            if 'vp' in verse_num_cap else None
        if alt_num is not None:
            v_xml_node.set("altnumber", alt_num.strip())
        if pub_num is not None:
            v_xml_node.set("pubnumber", pub_num.strip())
        ref = (
            self.parse_state["book_slug"]
            + " "
            + self.parse_state["current_chapter"]
            + ":"
            + verse_num.strip()
        )
        # ref = self.xml_root_node.findall('.//chapter')[-1].get('sid')+ ":"+ verse_num
        sid = ref.strip()
        v_xml_node.set("number", verse_num.strip())
        v_xml_node.set("style", "v")
        v_xml_node.set("sid", ref.strip())
        self.parse_state["prev_verse_sid_to_close"] = sid

    def _node_2_usx_ca_va(self, node, parent_xml_node):
        """Build elements for independant ca and va away from c and v"""
        style = node.type
        char_xml_node = etree.SubElement(parent_xml_node, "char")
        char_xml_node.set("style", style)
        alt_num_cursor = QueryCursor(self._get_query("usjCaVa"))
        alt_num_match = alt_num_cursor.captures(node)
        alt_num = self.usfm[alt_num_match['alt-num'][0].start_byte :
                      alt_num_match['alt-num'][0].end_byte].decode("utf-8").strip()
        char_xml_node.set("altnumber", alt_num)
        char_xml_node.set("closed", "true")

    def _node_2_usx_vid(self, node, _):
        """Build elements for vid and its attributes"""
        self.parse_state["vid-h"] = None
        self.parse_state["vid-ref"] = None
        for child in node.children:
            attrib_value = None
            for inner_child in child.children:
                if inner_child.type == "attributeValue":
                    attrib_value = self.usfm[inner_child.start_byte : inner_child.end_byte]\
                        .decode("utf-8").strip()
                    break
            match child.type:
                case "hAttribute":
                    self.parse_state["vid-h"] = attrib_value
                case "refAttribute":
                    self.parse_state["vid-ref"] = attrib_value
                case "defaultAttribute":
                    self.parse_state["vid-ref"] = attrib_value
                # case _:
                #     self.warnings.append(f"Unknown child type in vid: {child.type}")
        if self.parse_state["vid-ref"] is not None:
            ref_match = re.match(REF_PATTERN, self.parse_state["vid-ref"])
            if not ref_match:
                self.warnings.append("vid-ref attribute value does not match expected pattern:"+\
                                     f" {self.parse_state['vid-ref']}")
                self.parse_state["vid-ref"] = None
            else:
                self.parse_state["book_slug"] = ref_match.group(1)
                self.parse_state["current_chapter"] = ref_match.group(2)
                # self.parse_state["current_verse"] = ref_match.group(3)


    def _add_vid_attributes(self, xml_node):
        """Add vid attributes to the given xml node if they exist in parse state"""
        if self.parse_state["vid-h"] is not None:
            xml_node.set("h", self.parse_state["vid-h"])
            self.parse_state["vid-h"] = None
        if self.parse_state["vid-ref"] is not None:
            xml_node.set("vid", self.parse_state["vid-ref"])
            self.parse_state["vid-ref"] = None

    def _add_vid_attribute_second_attempt(self, xml_node, first_child):
        """Add vid if first is not a verse tag. It is provisional until
        we know whether the verse continues after this node"""
        if not xml_node.get("vid") and\
            not self.parse_state["in_sidebar"] and\
            self.parse_state['prev_verse_sid_to_close'] is not None and\
                first_child is not None and\
                    first_child.type != "v":
            xml_node.set("vid", self.parse_state['prev_verse_sid_to_close'])
            self.parse_state["pending_vids"].append(xml_node)

    def _resolve_pending_vids(self, verse_continues):
        """Keep the provisional vids if verse text follows them,
        drop them if the verse ended (at a \\v, \\c or end of document)"""
        if not verse_continues:
            for xml_node in self.parse_state["pending_vids"]:
                xml_node.attrib.pop("vid", None)
        self.parse_state["pending_vids"].clear()

    def _set_verse_text_context(self, is_verse_text):
        """Mark whether the text that follows is verse text. Returns the previous value"""
        prev = self.parse_state["in_verse_text"]
        self.parse_state["in_verse_text"] = is_verse_text
        return prev

    def _is_verse_text_para(self, marker):
        """Check if the para marker has TextType VerseText"""
        return re.sub(r"\d+$", "", marker) in self.MARKER_SETS["verse_text_para"]


    def _node_2_usx_para(self, node, parent_xml_node):
        """build paragraph nodes in USX"""
        if node.children[0].type.endswith("Block"):
            for child in node.children[0].children:
                self._node_2_usx_para(child, parent_xml_node)
        elif node.type == "paragraph":
            para_tag_cursor = QueryCursor(self._get_query("para"))
            para_tag_cap = para_tag_cursor.captures(node)
            para_marker = para_tag_cap['para-marker'][0].type
            if not para_marker.endswith("Block"):
                para_xml_node = etree.SubElement(parent_xml_node, "para")
                para_xml_node.set("style", para_marker)
                self._add_vid_attributes(para_xml_node)
                first_child = para_tag_cap['para-marker'][0].children[1] \
                    if len(para_tag_cap['para-marker'][0].children) > 1 else None
                self._add_vid_attribute_second_attempt(para_xml_node, first_child)
                prev = self._set_verse_text_context(self._is_verse_text_para(para_marker))
                for child in para_tag_cap['para-marker'][0].children[1:]:
                    self.node_2_usx(child, para_xml_node)
                self._set_verse_text_context(prev)
        elif node.type in ["pi", "ph"]:
            para_marker = (
                self.usfm[node.children[0].start_byte : node.children[0].end_byte]
                .decode("utf-8")
                .replace("\\", "")
                .strip()
            )
            para_xml_node = etree.SubElement(parent_xml_node, "para")
            para_xml_node.set("style", para_marker)
            self._add_vid_attributes(para_xml_node)
            first_child = node.children[1] if len(node.children) > 1 else None
            self._add_vid_attribute_second_attempt(para_xml_node, first_child)
            prev = self._set_verse_text_context(self._is_verse_text_para(para_marker))
            for child in node.children[1:]:
                self.node_2_usx(child, para_xml_node)
            self._set_verse_text_context(prev)

    def _node_2_usx_notes(self, node, parent_xml_node):
        """build USX nodes for footnotes and corss-refs"""
        tag_node = node.children[0]
        caller_node = node.children[1]
        note_xml_node = etree.SubElement(parent_xml_node, "note")
        note_xml_node.set(
            "style",
            self.usfm[tag_node.start_byte : tag_node.end_byte]
            .decode("utf-8")
            .replace("\\", "")
            .strip(),
        )
        note_xml_node.set(
            "caller",
            self.usfm[caller_node.start_byte : caller_node.end_byte]
            .decode("utf-8")
            .strip(),
        )
        self._add_vid_attributes(note_xml_node)
        # Note text doesn't count as continuing the verse
        prev = self._set_verse_text_context(False)
        for child in node.children[2:-1]:
            self.node_2_usx(child, note_xml_node)
        self._set_verse_text_context(prev)

    def _node_2_usx_char(self, node, parent_xml_node):
        """build USX nodes for character markups, both regular and nested"""
        tag_node = node.children[0]
        closing_node = None
        children_range = len(node.children)
        for i in range(len(node.children)-1, 0, -1):
            if node.children[i].type.startswith("\\") or\
                node.children[i].type == "*" or\
                node.children[i].type.endswith("Tag"):
                children_range -= 1
                closing_node = node.children[i]
            else:
                break
        char_xml_node = etree.SubElement(parent_xml_node, "char")
        char_xml_node.set(
            "style",
            self.usfm[tag_node.start_byte : tag_node.end_byte]
            .decode("utf-8")
            .replace("\\", "")
            .replace("+", "")
            .strip(),
        )
        if closing_node is None:
            char_xml_node.set("closed", "false")
        else:
            char_xml_node.set("closed", "true")
        for child in node.children[1:children_range]:
            self.node_2_usx(child, char_xml_node)

    def _node_2_usx_attrib(self, node, parent_xml_node):
        """add attribute values to USX elements"""
        attrib_name_node = node.children[0]
        attrib_name = (
            self.usfm[attrib_name_node.start_byte : attrib_name_node.end_byte]
            .decode("utf-8")
            .strip()
        )
        if attrib_name == "|":
            parent_type = node.parent.type
            if "Nested" in parent_type:
                parent_type = parent_type.replace("Nested", "")
            attrib_name = self.DEFAULT_ATTRIB_MAP[parent_type]
        if attrib_name == "src":  # for \fig
            attrib_name = "file"

        attrib_cursor = QueryCursor(self._get_query("attribVal"))
        attrib_val_cap = attrib_cursor.captures(node)
        if 'attrib-val' in attrib_val_cap and len(attrib_val_cap['attrib-val']) > 0:
            attrib_value = (
                self.usfm[
                    attrib_val_cap['attrib-val'][0].start_byte :
                    attrib_val_cap['attrib-val'][0].end_byte
                ].decode("utf-8").strip()
            )
        else:
            attrib_value = ""
        parent_xml_node.set(attrib_name, attrib_value)

    def _node_2_usx_table(self, node, parent_xml_node):
        """Handle table related components and convert to usx"""
        if node.type == "table":
            table_xml_node = etree.SubElement(parent_xml_node, "table")
            for child in node.children:
                self.node_2_usx(child, table_xml_node)
        elif node.type == "tr":
            row_xml_node = etree.SubElement(parent_xml_node, "row")
            row_xml_node.set("style", "tr")
            self._add_vid_attributes(row_xml_node)
            first_child = node.children[1] if len(node.children) > 1 else None
            self._add_vid_attribute_second_attempt(row_xml_node, first_child)
            prev = self._set_verse_text_context(True)
            for child in node.children[1:]:
                self.node_2_usx(child, row_xml_node)
            self._set_verse_text_context(prev)
        elif node.type in self.TABLE_CELL_MARKERS:
            tag_node = node.children[0]
            style = (
                self.usfm[tag_node.start_byte : tag_node.end_byte]
                .decode("utf-8")
                .replace("\\", "")
                .strip()
            )
            cell_xml_node = etree.SubElement(parent_xml_node, "cell")
            cell_xml_node.set("style", style)
            if "r" in style:
                cell_xml_node.set("align", "end")
            elif "tcc" in style or "thc" in style:
                cell_xml_node.set("align", "center")
            else:
                cell_xml_node.set("align", "start")
            for child in node.children[1:]:
                self.node_2_usx(child, cell_xml_node)

    def _node_2_usx_list(self, node, parent_xml_node):
        """Handle list related components and convert to usx"""
        first_child = node.children[0] if len(node.children) > 0 else None
        if first_child and first_child.type == "list_s":
            list_xml_node = etree.SubElement(parent_xml_node, "list")
            self._add_vid_attributes(list_xml_node)
            for child in node.children[1:-1]:
                self.node_2_usx(child, list_xml_node)
        else:
            for child in node.children:
                self.node_2_usx(child, parent_xml_node)

    def _node_2_usx_milestone(self, node, parent_xml_node):
        """create ms node in USX"""
        ms_name_cursor = QueryCursor(self._get_query("milestone"))
        ms_name_cap = ms_name_cursor.captures(node)['ms-name']
        style = (
            self.usfm[ms_name_cap[0].start_byte : ms_name_cap[0].end_byte]
            .decode("utf-8")
            .replace("\\", "")
            .strip()
        )
        ms_xml_node = etree.SubElement(parent_xml_node, "ms")
        ms_xml_node.set("style", style)
        self._add_vid_attributes(ms_xml_node)
        for child in node.children:
            if child.type.endswith("Attribute"):
                self.node_2_usx(child, ms_xml_node)

    def _node_2_usx_special(self, node, parent_xml_node):
        """Build nodes for esb, cat, fig, optbreak in USX"""
        if node.type == "esb":
            style = "esb"
            sidebar_xml_node = etree.SubElement(parent_xml_node, "sidebar")
            sidebar_xml_node.set("style", style)
            self._add_vid_attributes(sidebar_xml_node)
            self.parse_state["in_sidebar"] = True
            for child in node.children[1:-1]:
                self.node_2_usx(child, sidebar_xml_node)
            self.parse_state["in_sidebar"] = False
        elif node.type == "cat":
            cat_cursor = QueryCursor(self._get_query("category"))
            cat_cap = cat_cursor.captures(node)['category']
            category = (
                self.usfm[cat_cap[0].start_byte : cat_cap[0].end_byte]
                .decode("utf-8")
                .strip()
            )
            parent_xml_node.set("category", category)
        elif node.type == "fig":
            fig_xml_node = etree.SubElement(parent_xml_node, "figure")
            fig_xml_node.set("style", "fig")
            self._add_vid_attributes(fig_xml_node)
            prev = self._set_verse_text_context(False)
            for child in node.children[1:-1]:
                self.node_2_usx(child, fig_xml_node)
            self._set_verse_text_context(prev)
        elif node.type == "ref":
            ref_xml_node = etree.SubElement(parent_xml_node, "ref")
            ref_xml_node.set("style", "ref")
            for child in node.children[1:-1]:
                self.node_2_usx(child, ref_xml_node)

    def _node_2_usx_custom(self, node, parent_xml_node):  # pylint: disable=too-many-branches
        """Convert user extension nodes starting with z to USJ of appropriate type"""
        curr_node = (
            node.children[0]
            if node.type == "zNameSpaceUndefined" and node.children
            else node
        )
        if node.type == "zNameSpaceUndefined":
            self.warnings.append(
                f"Encountered Undefined z node: {node}. "+\
                    "Use markers.ext to define user extended marker types.")
        match curr_node.type:
            case "zNameSpacePara":
                node_type = "para"
            case "zNameSpaceChar":
                node_type = "char"
            case "zNameSpaceCharNested":
                node_type = "char"
            case "zNameSpaceNote":
                node_type = "note"
            case "zNameSpaceMS":
                node_type = "ms"
            case "zNameSpaceClosed":
                node_type = "ms"
                if len(curr_node.children) > 0 \
                    and curr_node.children[-1].type.startswith("zSpaceClose"):
                    # not attempting to identify note. note will be given char type in output
                    node_type = "char"
            case "zNameSpaceRegular":
                node_type = "para"
            case _ :
                self.errors.append(f"Unknown custom node type: {node.type}")
                return
        custom_xml_node = etree.SubElement(parent_xml_node, node_type)
        # Consume any vid/h pending from a preceding \vid marker, as the other
        # node handlers do, so it is not left to attach to a later node
        self._add_vid_attributes(custom_xml_node)
        # TextType of custom paras and notes is unknown, so their text is not counted
        prev = self.parse_state["in_verse_text"]
        if node_type in ("para", "note"):
            self._set_verse_text_context(False)
        for child in curr_node.children:
            if child.type.startswith("zSpaceTag"):
                marker_name = self.usfm[child.start_byte : child.end_byte].decode("utf-8").strip()
                # A nested tag keeps its + between the backslash and the type prefix
                marker_name = marker_name.replace("\\", "").removeprefix("+")
                if marker_name.startswith("custom"):
                    # Remove the customType_ prefix
                    marker_name = "_".join(marker_name.split("_")[1:])
                custom_xml_node.set("style", marker_name)
            elif child.type.endswith("Attribute"):
                self.node_2_usx(child, custom_xml_node)
            elif child.type.startswith("zSpaceClose"):
                closed_marker_name = (
                    self.usfm[child.start_byte : child.end_byte].decode("utf-8").strip()
                )
                closed_marker_name = closed_marker_name.replace("\\", "").removeprefix("+")
                closed_marker_name = re.sub(r"\*$", "", closed_marker_name)
                if closed_marker_name.startswith("custom"):
                    closed_marker_name = "_".join(closed_marker_name.split("_")[1:])
                if closed_marker_name != custom_xml_node.get("style"):
                    self.warnings.append("Custom node closed with a different marker: "+\
                        f"{closed_marker_name} instead of {custom_xml_node.get('style')}")
            elif child.type == 'caller':
                custom_xml_node.set(
                    'caller',
                    self.usfm[child.start_byte : child.end_byte].decode("utf-8").strip(),
                )
            else:
                self.node_2_usx(child, custom_xml_node)
        self._set_verse_text_context(prev)


    def _node_2_usx_generic(self, node, parent_xml_node):
        """build nodes for para style markers in USX"""
        tag_node = node.children[0] if len(node.children) > 0 else node
        style = self.usfm[tag_node.start_byte : tag_node.end_byte].decode("utf-8")
        if style.startswith("\\"):
            style = style.replace("\\", "").strip()
        else:
            style = node.type
        children_range_start = 1
        if len(node.children) > 1 and node.children[1].type.startswith("numbered"):
            num_node = node.children[1]
            num = self.usfm[num_node.start_byte : num_node.end_byte].decode("utf-8")
            style += num
            children_range_start = 2
        para_xml_node = etree.SubElement(parent_xml_node, "para")
        para_xml_node.set("style", style)
        self._add_vid_attributes(para_xml_node)
        first_child = node.children[children_range_start] \
            if len(node.children) > children_range_start else None
        self._add_vid_attribute_second_attempt(para_xml_node, first_child)
        prev = self._set_verse_text_context(self._is_verse_text_para(style))
        for child in node.children[children_range_start:]:
            # self.node_2_usx(child, para_xml_node)
            if any(
                child.type in marker_set
                for marker_set in [
                    self.CHAR_STYLE_MARKERS,
                    self.NESTED_CHAR_STYLE_MARKERS,
                    self.OTHER_PARA_NESTABLES,
                ]
            ):
                self.node_2_usx(child, para_xml_node)
            else:
                self.node_2_usx(child, parent_xml_node)
        self._set_verse_text_context(prev)

    def _populate_dispatch_map(self):
        """Create a dispatch map for node type to handler functions"""
        dispatch_map = {}

        def add_handlers(markers, handler):
            for marker in markers:
                if isinstance(marker, (list, set)):
                    for mark in marker:
                        dispatch_map[mark] = getattr(self, handler.__name__)
                else:
                    dispatch_map[marker] = getattr(self, handler.__name__)

        # Add basic handlers
        dispatch_map["text"] = self._push_text_node
        dispatch_map["verseText"] = self._handle_verse_text
        dispatch_map["v"] = self._node_2_usx_verse
        dispatch_map["id"] = self._node_2_usx_id
        dispatch_map["chapter"] = self._node_2_usx_chapter
        dispatch_map["list"] = self._node_2_usx_list
        dispatch_map["vid"] = self._node_2_usx_vid
        dispatch_map["usfm"] = lambda *_: None  # noop

        # Add handlers for different marker types
        add_handlers(["paragraph", "q", "w"], self._node_2_usx_para)
        add_handlers(["cl", "cp", "vp"], self._node_2_usx_generic)
        add_handlers(["ca", "va"], self._node_2_usx_ca_va)
        add_handlers(["table", "tr"], self._node_2_usx_table)
        add_handlers(["milestone"], self._node_2_usx_milestone)
        add_handlers(["esb", "cat", "fig", "ref"], self._node_2_usx_special)
        add_handlers(self.NOTE_MARKERS, self._node_2_usx_notes)
        add_handlers(
            self.CHAR_STYLE_MARKERS
            + self.NESTED_CHAR_STYLE_MARKERS
            + ["xt_standalone"],
            self._node_2_usx_char,
        )
        add_handlers(self.TABLE_CELL_MARKERS, self._node_2_usx_table)
        add_handlers(["zNameSpacePara", "zNameSpaceChar", "zNameSpaceMS",
                      "zNameSpaceNote", "zNameSpaceUndefined", "zNameSpaceCharNested",
                      "zNameSpaceClosed", "zNameSpaceRegular"], self._node_2_usx_custom)

        # Add paragraph style markers
        for marker in self.PARA_STYLE_MARKERS:
            if marker != "usfm":
                dispatch_map[marker] = self._node_2_usx_generic

        return dispatch_map

    def _handle_verse_text(self, node, parent_xml_node):
        """Handle verse text content"""
        for child in node.children:
            self.node_2_usx(child, parent_xml_node)
        self.parse_state["prev_verse_parent"] = parent_xml_node

    def _push_text_node(self, node, parent_xml_node):
        """Add text node to parent's content"""
        text_val = (
            self.usfm[node.start_byte : node.end_byte].decode("utf-8").replace("~", " ")
        )
        if text_val:
            if self.parse_state["in_verse_text"] and not self.parse_state["in_sidebar"]\
                and text_val.strip():
                self._resolve_pending_vids(verse_continues=True)
            if len(parent_xml_node) > 0:
                # If there are already children, append text to the tail of the last child
                last_child = parent_xml_node[-1]
                if last_child.tail is None:
                    last_child.tail = text_val
                else:
                    last_child.tail += text_val
            else:
                # If no children, set the text of the parent directly
                if parent_xml_node.text is None:
                    parent_xml_node.text = text_val
                else:
                    parent_xml_node.text += text_val

    def get_usx(self, node, parent_xml_node=None):
        """Convert the syntax tree to USX format"""
        if parent_xml_node is None:
            parent_xml_node = self.xml_root_node

        self.node_2_usx(node, parent_xml_node)
        # The last verse ends with the document
        self._resolve_pending_vids(verse_continues=False)
        return parent_xml_node

    def node_2_usx(self, node, parent_xml_node):  # pylint: disable= too-many-branches
        """check each node and based on the type convert to corresponding xml element"""
        # print("working with node: ", node, "\n")
        if not hasattr(node, "type") or node.type == "ERROR":
            return
        node_type = node.type.replace("\\", "") if node.type else ""
        handler = self.dispatch_map.get(node_type)
        if handler:
            handler(node, parent_xml_node)
        elif node_type.endswith("Attribute"):
            self._node_2_usx_attrib(node, parent_xml_node)
        elif node_type.strip() in ["", "|"]:
            pass  # skip white space nodes
        elif hasattr(node, "children") and len(node.children) > 0:
            for child in node.children:
                self.node_2_usx(child, parent_xml_node)
        else:
        #     raise Exception("Encountered unknown element ", str(node))
            self.warnings.append(f"Encountered unknown element {node}")
