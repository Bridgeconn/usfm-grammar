//Logics for syntax-tree to dict(USJ) conversions
import {
  PARA_STYLE_MARKERS,
  NOTE_MARKERS,
  CHAR_STYLE_MARKERS,
  NESTED_CHAR_STYLE_MARKERS,
  DEFAULT_ATTRIB_MAP,
  TABLE_CELL_MARKERS,
  MARKER_SETS,
  REF_PATTERN,
  USFM_VERSION,
} from './utils/markers.js';
import { createQueriesAsNeeded } from './queries.js';
class USJGenerator {
  constructor(treeSitterLanguageObj, usfmString, usjRootObj = null) {
    this.usfmLanguage = treeSitterLanguageObj;
    this.usfm = usfmString;
    this.warnings = []; // Initialize warnings array to store any warnings during processing
    this.errors = [];

    this.jsonRootObj = usjRootObj || {
      type: 'USJ',
      version: USFM_VERSION,
      content: [],
    };
    // Cache for the query objects
    this.queries = {};
    // this would be nicer with TS types and not stringly typed, but this pattern creates queries as needed. And creating tree-sitter queries is nearly all the overhead (not single time travee traversal, and not node gerneration and allocation).  So only create queries if they are actually neeeded.
    this.getQuery = (name) => {
      if (!this.queries[name]) {
        this.queries[name] = this.createQuery(name);
      }
      return this.queries[name];
    };
    this.createQuery = (name) => createQueriesAsNeeded(name, this.usfmLanguage);
    // Make o(1) sets for marker lookups
    this.markerSets = MARKER_SETS;
    this.parseState = {
      bookSlug: null,
      currentChapter: null,
      prevVerseSid: null,
      vidH: null,
      vidRef: null,
      // vids added on paras, pending till we know if the verse continues
      pendingVids: [],
      inVerseText: false,
      inSidebar: false,
    };
    // maps and id to a fn;
    this.dispatchMap = this.populateDispatchMap();
  }

  nodeToUSJId(node, parentJsonObj) {
    const idCaptures = this.getQuery('id').captures(node);
    // const idCaptures = this.queries.id.captures(node);
    let code = null;
    let desc = null;
    idCaptures.forEach((capture) => {
      if (capture.name === 'book-code') {
        code = this.usfm.slice(capture.node.startIndex, capture.node.endIndex);
      } else if (capture.name === 'desc') {
        desc = this.usfm.slice(capture.node.startIndex, capture.node.endIndex);
      }
    });
    const bookJsonObj = {
      type: 'book',
      marker: 'id',
      code: code,
      content: [],
    };
    this.parseState.bookSlug = code;
    if (desc && desc.trim() !== '') {
      bookJsonObj.content.push(desc.trim());
    }
    parentJsonObj.content.push(bookJsonObj);
  }

  // Similar conversion methods for other node types
  nodeToUSJC(node, parentJsonObj) {
    // Build c, the chapter milestone node in usj
    const chapCap = this.getQuery('chapter').captures(node);
    // const chapCap = this.queries.chapter.captures(node);
    const chapNum = this.usfm.slice(
      chapCap[0].node.startIndex,
      chapCap[0].node.endIndex,
    );
    const chapRef = `${this.parseState.bookSlug} ${chapNum}`;

    const chapJsonObj = {
      type: 'chapter',
      marker: 'c',
      number: chapNum,
      sid: chapRef,
    };
    this.parseState.currentChapter = chapNum;
    this.resolvePendingVids(false);
    this.parseState.prevVerseSid = null; // Reset prevVerseSid when a new chapter starts
    chapCap.forEach((cap) => {
      if (cap.name === 'alt-num') {
        chapJsonObj.altnumber = this.usfm
          .substring(cap.node.startIndex, cap.node.endIndex)
          .trim();
      }
      if (cap.name === 'pub-num') {
        chapJsonObj.pubnumber = this.usfm
          .substring(cap.node.startIndex, cap.node.endIndex)
          .trim();
      }
    });

    parentJsonObj.content.push(chapJsonObj);

    node.children.forEach((child) => {
      if (['cl', 'cd'].includes(child.type)) {
        this.nodeToUSJ(child, parentJsonObj);
      }
    });
  }

  nodeToUSJChapter(node, parentJsonObj) {
    // Build chapter node in USJ
    node.children.forEach((child) => {
      if (child.type === 'c') {
        this.nodeToUSJC(child, parentJsonObj);
      } else {
        this.nodeToUSJ(child, parentJsonObj);
      }
    });
  }

  nodeToUSJVerse(node, parentJsonObj) {
    // Build verse node in USJ
    this.resolvePendingVids(false);
    const verseNumCap = this.getQuery('verseNumCap').captures(node);
    // const verseNumCap = this.queries.verseNumCap.captures(node);

    const verseNum = this.usfm.substring(
      verseNumCap[0].node.startIndex,
      verseNumCap[0].node.endIndex,
    );

    const vJsonObj = {
      type: 'verse',
      marker: 'v',
      number: verseNum.trim(),
    };

    verseNumCap.forEach((capture) => {
      if (capture.name === 'alt') {
        const altNum = this.usfm.slice(
          capture.node.startIndex,
          capture.node.endIndex,
        );
        vJsonObj.altnumber = altNum;
      } else if (capture.name === 'vp') {
        const vpText = this.usfm.substring(
          capture.node.startIndex,
          capture.node.endIndex,
        );
        vJsonObj.pubnumber = vpText;
      }
    });

    const ref = `${this.parseState.bookSlug} ${this.parseState.currentChapter}:${verseNum}`;
    vJsonObj.sid = ref.trim();
    this.parseState.prevVerseSid = vJsonObj.sid; // Update prevVerseSid for vid attribute handling

    parentJsonObj.content.push(vJsonObj);
  }

  nodeToUSJCaVa(node, parentJsonObj) {
    // Build elements for independent ca and va away from c and v
    const style = node.type;
    const charJsonObj = {
      type: 'char',
      marker: style,
    };

    const altNumMatch = this.getQuery('usjCaVa').captures(node);
    // const altNumMatch = this.queries.usjCaVa.captures(node);

    const altNum = this.usfm
      .slice(altNumMatch[0].node.startIndex, altNumMatch[0].node.endIndex)
      .trim();

    charJsonObj.altnumber = altNum;
    parentJsonObj.content.push(charJsonObj);
  }

  node2UsxVid(node, _parentJsonObj) {
    // Build elements for vid and h attributes
    this.parseState.vidH = null;
    this.parseState.vidRef = null;
    for (const child of node.children) {
      let attribValue = null;
      for (const innerChild of child.children) {
        if (innerChild.type === 'attributeValue') {
          attribValue = this.usfm
            .slice(innerChild.startIndex, innerChild.endIndex)
            .trim();
          break;
        }
      }
      if (child.type === 'hAttribute') {
        this.parseState.vidH = attribValue;
      } else if (child.type === 'refAttribute') {
        this.parseState.vidRef = attribValue;
      } else if (child.type === 'defaultAttribute') {
        this.parseState.vidRef = attribValue;
      }
    }
    if (this.parseState.vidRef) {
      const refMatch = this.parseState.vidRef.match(REF_PATTERN);
      if (refMatch) {
        this.parseState.bookSlug = refMatch[1];
        this.parseState.currentChapter = refMatch[2];
      } else {
        this.warnings.push(
          `vid-ref attribute value does not match expected pattern: ${this.parseState.vidRef}`,
        );
        this.parseState.vidRef = null; // Reset vidRef if it doesn't match the expected pattern
      }
    }
  } 

  addVidAttributesToNode(parentJsonObj) {
    //Add vid attributes to the given xml node if they exist in parse state
    if (this.parseState.vidH) {
      parentJsonObj.h = this.parseState.vidH;
      this.parseState.vidH = null; // Reset after use
    }
    if (this.parseState.vidRef) {
      parentJsonObj.vid = this.parseState.vidRef;
      this.parseState.vidRef = null; // Reset after use
    }
  }

  addVidAttributeSecondAttempt(parentJsonObj, firstChild) {
    // Add vid attributes to the given json node if firstChild is not a verse tag.
    // It is provisional until we know whether the verse continues after this node
    if (!parentJsonObj.vid &&
        !this.parseState.inSidebar &&
        this.parseState.prevVerseSid &&
        firstChild &&
        firstChild.type !== 'v') {
      parentJsonObj.vid = this.parseState.prevVerseSid;
      this.parseState.pendingVids.push(parentJsonObj);
    }
  }

  resolvePendingVids(verseContinues) {
    // Keep the provisional vids if verse text follows them,
    // drop them if the verse ended (at a \v, \c or end of document)
    if (!verseContinues) {
      this.parseState.pendingVids.forEach((jsonObj) => { delete jsonObj.vid; });
    }
    this.parseState.pendingVids = [];
  }

  setVerseTextContext(isVerseText) {
    // Mark whether the text that follows is verse text. Returns the previous value
    const prev = this.parseState.inVerseText;
    this.parseState.inVerseText = isVerseText;
    return prev;
  }

  isVerseTextPara(marker) {
    // Check if the para marker has TextType VerseText
    return this.markerSets.VERSE_TEXT_PARA_MARKERS.has(marker.replace(/\d+$/, ''));
  }

  nodeToUSJPara(node, parentJsonObj) {
    // Build paragraph nodes in USJ
    if (node.children[0].type.endsWith('Block')) {
      node.children[0].children.forEach((child) => {
        this.nodeToUSJPara(child, parentJsonObj);
      });
    } else if (node.type === 'paragraph') {
      const paraTagCap = this.getQuery('para').captures(node)[0];
      // const paraTagCap = this.queries.para.captures(node)[0];
      const paraMarker = paraTagCap.node.type;
      if (paraMarker === 'b') {
        parentJsonObj.content.push({ type: 'para', marker: paraMarker });
        this.addVidAttributesToNode(parentJsonObj.content[parentJsonObj.content.length - 1]);
      } else if (!paraMarker.endsWith('Block')) {
        const paraJsonObj = { type: 'para', marker: paraMarker, content: [] };
        this.addVidAttributesToNode(paraJsonObj);
        this.addVidAttributeSecondAttempt(paraJsonObj, paraTagCap.node.children[1]);
        const prev = this.setVerseTextContext(this.isVerseTextPara(paraMarker));
        paraTagCap.node.children.forEach((child) => {
          this.nodeToUSJ(child, paraJsonObj);
        });
        this.setVerseTextContext(prev);
        parentJsonObj.content.push(paraJsonObj);
      }
    } else if (['pi', 'ph'].includes(node.type)) {
      const paraMarker = this.usfm
        .substring(node.children[0].startIndex, node.children[0].endIndex)
        .replace('\\', '')
        .trim();
      const paraJsonObj = { type: 'para', marker: paraMarker, content: [] };
      this.addVidAttributesToNode(paraJsonObj);
      this.addVidAttributeSecondAttempt(paraJsonObj, node.children[1]);
      const prev = this.setVerseTextContext(this.isVerseTextPara(paraMarker));
      node.children.slice(1).forEach((child) => {
        this.nodeToUSJ(child, paraJsonObj);
      });
      this.setVerseTextContext(prev);
      parentJsonObj.content.push(paraJsonObj);
    }
  }

  nodeToUSJNotes(node, parentJsonObj) {
    // Build USJ nodes for footnotes and cross-references
    const tagNode = node.children[0];
    const callerNode = node.children[1];
    const style = this.usfm
      .substring(tagNode.startIndex, tagNode.endIndex)
      .replace('\\', '')
      .trim();
    const noteJsonObj = {
      type: 'note',
      marker: style,
      content: [],
    };

    noteJsonObj.caller = this.usfm
      .substring(callerNode.startIndex, callerNode.endIndex)
      .trim();
    this.addVidAttributesToNode(noteJsonObj);

    // Note text doesn't count as continuing the verse
    const prev = this.setVerseTextContext(false);
    for (let i = 2; i < node.children.length - 1; i++) {
      this.nodeToUSJ(node.children[i], noteJsonObj);
    }
    this.setVerseTextContext(prev);
    parentJsonObj.content.push(noteJsonObj);
  }

  nodeToUSJChar(node, parentJsonObj) {
    // Build USJ nodes for character markups, both regular and nested
    const tagNode = node.children[0];
    let childrenRange = node.children.length;
    for (let i = node.children.length - 1; i > 0; i--) {
      if (
        node.children[i].type.startsWith('\\') ||
        node.children[i].type === '*' ||
        node.children[i].type.endsWith('Tag')
      ) {
        childrenRange -= 1;
      }
    }
    const style = this.usfm
      .substring(tagNode.startIndex, tagNode.endIndex)
      .replace('\\', '')
      .replace('+', '')
      .trim();
    const charJsonObj = {
      type: 'char',
      marker: style,
      content: [],
    };

    // Assume a flag for closed markup, toggle this if your conditions and data structure require
    // charJsonObj.closed = node.children[node.children.length - 1].type.startsWith('\\');

    for (let i = 1; i < childrenRange; i++) {
      this.nodeToUSJ(node.children[i], charJsonObj);
    }

    parentJsonObj.content.push(charJsonObj);
  }

  nodeToUSJTable(node, parentJsonObj) {
    // Handle table related components and convert to USJ
    if (node.type === 'table') {
      const tableJsonObj = { type: 'table', content: [] };
      node.children.forEach((child) => {
        this.nodeToUSJ(child, tableJsonObj);
      });
      parentJsonObj.content.push(tableJsonObj);
    } else if (node.type === 'tr') {
      const rowJsonObj = { type: 'table:row', marker: 'tr', content: [] };
      this.addVidAttributesToNode(rowJsonObj);
      this.addVidAttributeSecondAttempt(rowJsonObj, node.children[1]);
      const prev = this.setVerseTextContext(true);
      node.children.slice(1).forEach((child) => {
        this.nodeToUSJ(child, rowJsonObj);
      });
      this.setVerseTextContext(prev);
      parentJsonObj.content.push(rowJsonObj);
    } else if (this.markerSets.TABLE_CELL_MARKERS.has(node.type)) {
      const tagNode = node.children[0];
      const style = this.usfm
        .substring(tagNode.startIndex, tagNode.endIndex)
        .replace('\\', '')
        .trim();
      const cellJsonObj = {
        type: 'table:cell',
        marker: style,
        content: [],
        align: style.includes('tcc') || style.includes('thc')
          ? 'center'
          : style.includes('r')
            ? 'end'
            : 'start',
      };
      node.children.slice(1).forEach((child) => {
        this.nodeToUSJ(child, cellJsonObj);
      });
      parentJsonObj.content.push(cellJsonObj);
    }
  }

  nodeToUSJList(node, parentJsonObj) {
    const firstChild = (node.children.length > 0) ? node.children[0] : null;
    if (firstChild && firstChild.type === 'list_s') {
      const listJsonObj = { type: 'list', content: [] };
      this.addVidAttributesToNode(listJsonObj);
      for (let i = 1; i < node.children.length - 1; i++) {
        this.nodeToUSJ(node.children[i], listJsonObj);
      }
      parentJsonObj.content.push(listJsonObj);
    } else {
      node.children.forEach((child) => {
        this.nodeToUSJ(child, parentJsonObj);
      });
    }

  }

  nodeToUSJAttrib(node, parentJsonObj) {
    // Add attribute values to USJ elements
    const attribNameNode = node.children[0];
    let attribName = this.usfm
      .slice(attribNameNode.startIndex, attribNameNode.endIndex)
      .trim();

    // Handling special cases for attribute names
    if (attribName === '|') {
      let parentType = node.parent.type;
      if (parentType.includes('Nested')) {
        parentType = parentType.replace('Nested', '');
      }
      attribName = DEFAULT_ATTRIB_MAP[parentType];
    }
    if (attribName === 'src') {
      // for \fig
      attribName = 'file';
    }

    const attribValCap = this.getQuery('attribVal').captures(node);
    // const attribValCap = this.queries.attribVal.captures(node);
    let attribValue = '';
    if (attribValCap.length > 0) {
      attribValue = this.usfm
        .substring(
          attribValCap[0].node.startIndex,
          attribValCap[0].node.endIndex,
        )
        .trim();
    }

    parentJsonObj[attribName] = attribValue;
  }

  nodeToUSJMilestone(node, parentJsonObj) {
    // Create ms node in USJ

    const msNameCap = this.getQuery('milestone').captures(node)[0]; // this.queries.milestone.captures(node)[0];
    // const msNameCap = this.queries.milestone.captures(node)[0];

    // slice, not substring.  Hence not using util fxn extractAndCleanMarker
    const style = this.usfm
      .slice(msNameCap.node.startIndex, msNameCap.node.endIndex)
      .replace('\\', '')
      .trim();
    const msJsonObj = { type: 'ms', marker: style, content: [] };
    this.addVidAttributesToNode(msJsonObj);

    node.children.forEach((child) => {
      if (child.type.endsWith('Attribute')) {
        this.nodeToUSJ(child, msJsonObj);
      }
    });

    // Though normally milestones don't have contents, custom z-namespaces could have them
    if (!msJsonObj.content.length) {
      delete msJsonObj.content; // Remove empty content array if not used
    }
    parentJsonObj.content.push(msJsonObj);
  }

  nodeToUSJSpecial(node, parentJsonObj) {
    // Build nodes for esb, cat, fig, optbreak in USJ

    if (node.type === 'esb') {
      const sidebarJsonObj = { type: 'sidebar', marker: 'esb', content: [] };
      this.addVidAttributesToNode(sidebarJsonObj);
      this.parseState.inSidebar = true;
      node.children.slice(1, -1).forEach((child) => {
        this.nodeToUSJ(child, sidebarJsonObj);
      });
      this.parseState.inSidebar = false;
      parentJsonObj.content.push(sidebarJsonObj);
    } else if (node.type === 'cat') {
      const catCap = this.getQuery('category').captures(node)[0];
      // const catCap = this.queries.category.captures(node)[0];
      const category = this.usfm
        .substring(catCap.node.startIndex, catCap.node.endIndex)
        .trim();
      parentJsonObj.category = category;
    } else if (node.type === 'fig') {
      const figJsonObj = { type: 'figure', marker: 'fig', content: [] };
      this.addVidAttributesToNode(figJsonObj);
      const prev = this.setVerseTextContext(false);
      node.children.slice(1, -1).forEach((child) => {
        this.nodeToUSJ(child, figJsonObj);
      });
      this.setVerseTextContext(prev);
      parentJsonObj.content.push(figJsonObj);
    } else if (node.type === 'ref') {
      const refJsonObj = { type: 'ref', marker: 'ref', content: [] };
      node.children.slice(1, -1).forEach((child) => {
        this.nodeToUSJ(child, refJsonObj);
      });
      parentJsonObj.content.push(refJsonObj);
    }
  }

  nodeToUSJCustom(node, parentJsonObj) {
    const nodeTypeMap = {
      zNameSpacePara: 'para',
      zNameSpaceChar: 'char',
      zNameSpaceNote: 'note',
      zNameSpaceMS: 'ms',
      zNameSpaceRegular: 'para',
      zNameSpaceCharNested: 'char',
      zNameSpaceClosed: 'ms',
    };
    let currNode = node;
    let nodeType = null;
    if (node.type === 'zNameSpaceUndefined' && node.children.length > 0 ) {
      currNode = node.children[0];
    }
    if (node.type === 'zNameSpaceUndefined') {
      this.warnings.push(
        `Encountered Undefined z node: ${node.toString()}. ` +
        'Use markers.ext to define user extended marker types.',
      );
    }
    if (currNode.type === 'zNameSpaceClosed' && currNode.children.length > 0) {
      // Undefined marker: take the closing as the cue for the type.
      // Closed with \marker* implies char, closed with only \* implies ms.
      const lastChild = currNode.children[currNode.children.length - 1];
      if (lastChild.type.startsWith('zSpaceClose')) {
        nodeType = 'char';
      }
    }
    if (nodeType === null) { nodeType = nodeTypeMap[currNode.type]; }
    if (nodeType === undefined) {
      this.errors.push(`Unknown custom node type: ${currNode.type}`);
      return;
    }
    const customJsonObj = { type: nodeType, content: [] };
    // Consume any vid/h pending from a preceding \vid marker, as the other
    // node handlers do, so it is not left to attach to a later node
    this.addVidAttributesToNode(customJsonObj);
    // TextType of custom paras and notes is unknown, so their text is not counted
    const prev = this.parseState.inVerseText;
    if (['para', 'note'].includes(nodeType)) {
      this.setVerseTextContext(false);
    }
    for (const child of currNode.children) {
      if (child.type.startsWith('zSpaceTag')) {
        // A nested tag keeps its + between the backslash and the type prefix
        const marker = this.usfm
          .slice(child.startIndex, child.endIndex)
          .trim()
          .replace('\\', '')
          .replace(/^\+/, '');
        if (marker.startsWith('custom')) {
          customJsonObj.marker = marker.split('_').slice(1).join('_');
        } else { customJsonObj.marker = marker; }
      } else if (child.type.endsWith('Attribute')) {
        this.nodeToUSJ(child, customJsonObj);
      } else if (child.type.startsWith('zSpaceClose')) {
        const closeMarker = this.usfm
          .slice(child.startIndex, child.endIndex)
          .trim()
          .replace('\\', '')
          .replace(/^\+/, '');
        let closedMarker = closeMarker.replace(/\*$/, '');
        if (closedMarker.startsWith('custom')) {
          closedMarker = closedMarker.split('_').slice(1).join('_');
        }
        if (closedMarker !== customJsonObj.marker) {
          this.warnings.push(
            `Custom node closed with a different marker: ${closedMarker} ` +
            `instead of ${customJsonObj.marker}`,
          );
        }
      } else if (child.type === 'caller') { 
        customJsonObj.caller = this.usfm.slice(child.startIndex, child.endIndex).trim();
      } else {
        this.nodeToUSJ(child, customJsonObj);
      }
    }
    this.setVerseTextContext(prev);
    // As with standard milestones, keep content only if there is some.
    // A space before the attributes (\zaln-s |...) is not content
    if (nodeType === 'ms' && customJsonObj.content.every(
      (item) => typeof item === 'string' && !item.trim())) {
      delete customJsonObj.content;
    }
    parentJsonObj.content.push(customJsonObj);
  }

  nodeToUSJGeneric(node, parentJsonObj) {
    // Build nodes for para style markers in USJ
    const tagNode = node.children[0] ? node.children[0] : node;

    let style = this.usfm.substring(tagNode.startIndex, tagNode.endIndex);
    if (style.startsWith('\\')) {
      style = style.replace('\\', '').trim();
    } else {
      style = node.type;
    }

    let childrenRangeStart = 1;
    if (
      node.children.length > 1 &&
      node.children[1].type.startsWith('numbered')
    ) {
      const numNode = node.children[1];
      const num = this.usfm.substring(numNode.startIndex, numNode.endIndex);
      style += num;
      childrenRangeStart = 2;
    }
    const paraJsonObj = { type: 'para', marker: style, content: [] };
    this.addVidAttributesToNode(paraJsonObj);
    this.addVidAttributeSecondAttempt(paraJsonObj, node.children[childrenRangeStart]);
    parentJsonObj.content.push(paraJsonObj);

    const prev = this.setVerseTextContext(this.isVerseTextPara(style));
    for (let i = childrenRangeStart; i < node.children.length; i++) {
      const child = node.children[i];
      if (
        [
          this.markerSets.CHAR_STYLE_MARKERS,
          this.markerSets.NESTED_CHAR_STYLE_MARKERS,
          this.markerSets.OTHER_PARA_NESTABLES,
        ].some((markerSet) => markerSet.has(child.type))
      ) {
        // Only nest these types inside the upper para style node
        this.nodeToUSJ(child, paraJsonObj);
      } else {
        this.nodeToUSJ(child, parentJsonObj);
      }
    }
    this.setVerseTextContext(prev);
  }
  pushTextNode(node, parentJsonObj) {
    const textVal = this.usfm
      .substring(node.startIndex, node.endIndex)
      .replace('~', ' ');
    if (textVal !== '') {
      parentJsonObj.content.push(textVal);
      if (this.parseState.inVerseText && !this.parseState.inSidebar && textVal.trim()) {
        this.resolvePendingVids(true);
      }
    }
  }
  handleVerseText(node, parentJsonObj) {
    node.children.forEach((child) => this.nodeToUSJ(child, parentJsonObj));
  }

  populateDispatchMap() {
    const thisMap = new Map();
    const thisClass = this;
    const bindToClass = (method) => method.bind(thisClass);
    const addHandlers = (markers, handler) => {
      markers.forEach((marker) => thisMap.set(marker, handler.bind(thisClass)));
    };
    // Instead of at worst O(n) lookup time in switch statement, we can map marker to a handler and then at most O(1) lookup time with room for fallback on stuff like type ends with ATtributes: returned functions take the args of the handler
    thisMap.set('text', bindToClass(this.pushTextNode));
    thisMap.set('verseText', bindToClass(this.handleVerseText));
    thisMap.set('v', bindToClass(this.nodeToUSJVerse));
    thisMap.set('id', this.nodeToUSJId.bind(this));
    thisMap.set('chapter', this.nodeToUSJChapter.bind(this));
    thisMap.set('list', this.nodeToUSJList.bind(this));
    thisMap.set('vid', this.node2UsxVid.bind(this));
    // nooop
    thisMap.set('usfm', () => {});
    addHandlers(['paragraph', 'q', 'w'], this.nodeToUSJPara);
    addHandlers(['cl', 'cp', 'vp'], this.nodeToUSJGeneric);
    addHandlers(['ca', 'va'], this.nodeToUSJCaVa);
    addHandlers(['table', 'tr'], this.nodeToUSJTable);
    addHandlers(['milestone'], this.nodeToUSJMilestone);
    addHandlers(
      ['zNameSpacePara', 'zNameSpaceChar', 'zNameSpaceNote', 'zNameSpaceMS',
        'zNameSpaceUndefined', 'zNameSpaceClosed', 'zNameSpaceRegular',
        'zNameSpaceCharNested'], this.nodeToUSJCustom,
    );
    addHandlers(['esb', 'cat', 'fig', 'ref'], this.nodeToUSJSpecial);
    addHandlers(NOTE_MARKERS, this.nodeToUSJNotes);
    addHandlers(
      [CHAR_STYLE_MARKERS, NESTED_CHAR_STYLE_MARKERS, 'xt_standalone'].flat(),
      this.nodeToUSJChar,
    );
    // addHandlers(NESTED_CHAR_STYLE_MARKERS, this.nodeToUSJChar);
    // thisMap.set("xt_standalone", this.nodeToUSJChar.bind(this));

    addHandlers(TABLE_CELL_MARKERS, this.nodeToUSJTable);

    addHandlers(
      PARA_STYLE_MARKERS.filter((m) => m !== 'usfm'),
      this.nodeToUSJGeneric,
    );
    return thisMap;
  }

  getUSJ(node, parentJsonObj = this.jsonRootObj) {
    // Convert the syntax tree to USJ
    this.nodeToUSJ(node, parentJsonObj);
    // The last verse ends with the document
    this.resolvePendingVids(false);
    return parentJsonObj;
  }

  nodeToUSJ(node, parentJsonObj) {
    const nodeType = node.type?.replace('\\', '');
    const handler = this.dispatchMap.get(nodeType);
    if (handler) {
      handler(node, parentJsonObj);
      return;
    } else {
      if (!nodeType) { return; }
      // some edge cases where we can't cleanly map to a marker:
      if (nodeType.endsWith('Attribute')) {
        return this.nodeToUSJAttrib(node, parentJsonObj);
      }
      if (['', '|'].includes(node.type.trim())) {
        // known noop;
        return;
      }
      // Process children while discarding nodes that don't go into usj
      if (node.children.length > 0) {
        node.children.forEach((child) => this.nodeToUSJ(child, parentJsonObj));
      }
    }
  }
}

export default USJGenerator;
