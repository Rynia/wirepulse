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

test("CSP hazard checks ignore inert text but still reject real hazards", () => {
  // False positives: plain text content inside <text>, <tspan>, <title>.
  const inert = svgWith(
    "<title>javascript: sandbox onload=1 @import bundler</title>" +
      '<text x="1" y="10">Retry onError=true</text>' +
      '<text x="1" y="20"><tspan>javascript: sandbox</tspan> and <tspan>CSS @import bundler</tspan></text>' +
      '<text x="1" y="30">handle onload=1</text>',
  );
  assert.deepEqual(codes(inert), [], "inert text must not produce CSP issues");
  assert.equal(validateSvg(inert).githubSafe, true);

  // Real <script> nested inside <text> or <title> still fails.
  assert.ok(codes(svgWith('<text x="1" y="10"><script>alert(1)</script></text>')).includes("script-tag"));
  assert.ok(codes(svgWith("<title><script>alert(1)</script></title>")).includes("script-tag"));

  // Real on* attributes on any element still fail.
  const handlers = [
    '<text x="1" y="10" onclick="alert(1)">label</text>',
    '<rect width="10" height="10" onload="x()"/>',
    '<svg onerror="x"></svg>',
    '<text x="1" y="10" a="x>" onload="y()">label</text>',
    '<text x="1" y="10"><tspan onclick="alert(1)">label</tspan></text>',
  ];
  for (const body of handlers) {
    const svg = body.startsWith("<svg") ? body.replace("<svg", `<svg ${NS}`) : svgWith(body);
    assert.ok(codes(svg).includes("inline-event-handler"), `expected inline-event-handler for ${body}`);
  }

  // Real javascript: URIs in attributes still fail.
  const uris = [
    '<a href="javascript:alert(1)"><rect width="10" height="10"/></a>',
    '<use xlink:href="javascript:alert(1)"/>',
    '<rect width="10" height="10" style="background:url(javascript:alert(1))"/>',
    '<text x="1" y="10" href="javascript:alert(1)">label</text>',
  ];
  for (const body of uris) {
    assert.ok(codes(svgWith(body)).includes("javascript-uri"), `expected javascript-uri for ${body}`);
  }

  // Real @import rules inside <style> still fail.
  const style = svgWith('<style>@import url(evil.css);</style><text x="1" y="10">hi</text>');
  assert.ok(codes(style).includes("external-css-import"));
  assert.equal(validateSvg(style).githubSafe, false);

  // Real @import rules inside <style> nested in <text> or <title> still fail.
  assert.ok(codes(svgWith('<text x="1" y="10"><style>@import url(evil.css);</style></text>')).includes("external-css-import"));
  assert.ok(codes(svgWith("<title><style>@import url(evil.css);</style></title>")).includes("external-css-import"));
});

test("real @import rules in <style> are rejected even with comments, CDATA or prefixes", () => {
  const cases = [
    // CDATA inside <style> containing "> <text>" must not hide the CSS that follows.
    "<style><![CDATA[ > <text> ]]>@import url(https://evil.test/a.css);</style>",
    // Comment inside <style> containing "> <text>" must not hide the CSS that follows.
    "<style><!-- > <text> -->@import url(https://evil.test/a.css);</style>",
    // Quote inside a comment must not confuse tag matching around a nested <style>.
    '<title><!-- " --><style><!-- " -->@import url(https://evil.test/a.css);</style></title>',
    '<text><!-- " --><style><!-- " -->@import url(https://evil.test/a.css);</style></text>',
    // Namespace-prefixed <style> nested in <text> is still a style element.
    '<text><s:style xmlns:s="http://www.w3.org/2000/svg">@import url(https://evil.test/a.css);</s:style></text>',
  ];
  for (const body of cases) {
    const svg = svgWith(body);
    assert.ok(codes(svg).includes("external-css-import"), `expected external-css-import for ${body}`);
    assert.equal(validateSvg(svg).githubSafe, false, `expected githubSafe false for ${body}`);
  }
});
