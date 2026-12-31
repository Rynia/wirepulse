import test from "node:test";
import assert from "node:assert/strict";
import { validateSvg } from "../src/validator.js";

const NS = 'xmlns="http://www.w3.org/2000/svg"';

function svgWith(body: string): string {
  return `<svg ${NS} viewBox="0 0 100 100">${body}</svg>`;
}

function codes(svg: string): string[] {
  return validateSvg(svg).issues.map((i) => i.code);
}

test("attribute values that are plain text do not trigger event-handler or javascript checks", () => {
  // The diagram title is copied into aria-label, so ordinary title text must stay safe.
  const harmless = svgWith(
    '<g role="img" aria-label="Run once = true"><rect x="1" y="1" width="10" height="10"/></g>' +
      '<g aria-label="JavaScript: the good parts"><rect x="1" y="1" width="10" height="10"/></g>',
  );
  assert.deepEqual(codes(harmless), [], "plain attribute text must not produce CSP issues");
  assert.equal(validateSvg(harmless).githubSafe, true);
});

test("real event-handler attributes and javascript: URLs are still rejected", () => {
  assert.ok(codes(svgWith('<rect x="1" y="1" width="10" height="10" onclick="alert(1)"/>')).includes("inline-event-handler"));
  assert.ok(codes(svgWith("<rect x=\"1\" y=\"1\" width=\"10\" height=\"10\" onload=alert(1)/>")).includes("inline-event-handler"));
  assert.ok(codes(svgWith('<rect x="1"onclick="alert(1)" y="1" width="10" height="10"/>')).includes("inline-event-handler"));
  assert.ok(codes(svgWith('<a href="javascript:alert(1)"><rect x="1" y="1" width="10" height="10"/></a>')).includes("javascript-uri"));
  assert.ok(codes(svgWith("<a href=javascript:alert(1)><rect x=\"1\" y=\"1\" width=\"10\" height=\"10\"/></a>")).includes("javascript-uri"));
});

test("a quote pair in a comment or attribute value cannot hide a real event handler", () => {
  assert.ok(
    codes(svgWith('<!-- =" --><rect onclick="alert(1)" width="9" height="9"/>')).includes("inline-event-handler"),
  );
  assert.ok(
    codes(svgWith('<rect id= "x=" onclick="alert(1)" width="9" height="9"/>')).includes("inline-event-handler"),
  );
  assert.ok(
    codes(svgWith('<g title="x aria-label=" onclick="alert(1)"><rect width="9" height="9"/></g>')).includes(
      "inline-event-handler",
    ),
  );
});

test("javascript: URIs are caught when encoded, in SMIL attributes, or in any attribute", () => {
  assert.ok(
    codes(svgWith('<a href="&#32;javascript:alert(1)"><rect width="9" height="9"/></a>')).includes("javascript-uri"),
  );
  assert.ok(
    codes(svgWith('<a><set attributeName="href" to="javascript:alert(1)"/><rect width="9" height="9"/></a>')).includes(
      "javascript-uri",
    ),
  );
});

test("an aria-label that contains a javascript: or on* pattern is still plain text", () => {
  const harmless = svgWith(
    '<g role="img" aria-label="Run once = true; JavaScript: ok"><rect x="1" y="1" width="10" height="10"/></g>',
  );
  assert.deepEqual(codes(harmless), []);
});
