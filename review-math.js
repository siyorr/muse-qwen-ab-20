"use strict";

(() => {
  const mathNamespace = "http://www.w3.org/1998/Math/MathML";
  const delimiters = /(\$\$[^\n]+?\$\$|\$[^$\n]+?\$|\\\[[^\n]+?\\\]|\\\([^\n]+?\\\))/g;
  const operators = {"\\times": "×", "\\div": "÷", "\\approx": "≈", "\\%": "%", "\\checkmark": "✓"};

  function mathNode(tag, value = "") {
    const node = document.createElementNS(mathNamespace, tag);
    if (value) node.textContent = value;
    return node;
  }

  function render(source, block) {
    const tokens = source.match(/\\(?:[a-z]+|[^a-z])|\d+(?:\.\d+)?|[a-z]+|[\s\S]/gi) || [];
    let index = 0;

    function group() {
      if (tokens[index++] !== "{") throw new Error("Expected formula group");
      return row(true);
    }

    function row(nested = false) {
      const result = mathNode("mrow");
      while (index < tokens.length) {
        const syntax = tokens[index++];
        if (syntax === "}") {
          if (nested) return result;
          throw new Error("Unexpected closing brace");
        }
        if (syntax === "{") {
          result.append(row(true));
        } else if (syntax === "\\frac" || syntax === "\\dfrac") {
          const fraction = mathNode("mfrac");
          fraction.append(group(), group());
          result.append(fraction);
        } else if (syntax === "\\text") {
          if (tokens[index++] !== "{") throw new Error("Expected formula text");
          const end = tokens.indexOf("}", index);
          if (end < 0) throw new Error("Unclosed formula text");
          result.append(mathNode("mtext", tokens.slice(index, end).join("").replace(/ /g, "\u00a0")));
          index = end + 1;
        } else if (syntax === "\\boxed") {
          const framed = group();
          framed.setAttribute("class", "math-box");
          result.append(framed);
        } else if (syntax === "\\,") {
          const space = mathNode("mspace");
          space.setAttribute("width", ".16em");
          result.append(space);
        } else if (Object.hasOwn(operators, syntax)) {
          result.append(mathNode("mo", operators[syntax]));
        } else if (syntax.startsWith("\\")) {
          throw new Error("Unsupported formula command");
        } else if (!/^\s+$/.test(syntax)) {
          const tag = /^\d/.test(syntax) ? "mn" : /^[a-z]/i.test(syntax) ? "mi" : "mo";
          result.append(mathNode(tag, syntax === "-" ? "−" : syntax));
        }
      }
      if (nested) throw new Error("Unclosed formula group");
      return result;
    }

    const math = mathNode("math");
    if (block) math.setAttribute("display", "block");
    math.append(row());
    return math;
  }

  window.appendMathText = (element, text) => {
    text.split(delimiters).forEach((part, index) => {
      if (index % 2 === 1) {
        const block = part.startsWith("$$") || part.startsWith("\\[");
        const skip = block || part.startsWith("\\(") ? 2 : 1;
        try {
          element.append(render(part.slice(skip, -skip), block));
          return;
        } catch {
          // Display the original formula if it uses an unsupported command.
        }
      }
      element.append(document.createTextNode(part));
    });
  };
})();
