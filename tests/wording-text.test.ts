import assert from "node:assert/strict"
import test from "node:test"

import { wordingHtml, wordingText } from "../lib/data/clauses"

test("decodes the ampersand the clause editor saves as &amp;", () => {
  assert.equal(
    wordingText("<p>1ST &amp; 2ND POLICY PERIOD</p>"),
    "1ST & 2ND POLICY PERIOD"
  )
  // Wording lama berupa plain text dibungkus wordingHtml, lalu ringkasannya kembali ke teks semula.
  assert.equal(
    wordingText(wordingHtml("Riot, Strike & Malicious Damage")),
    "Riot, Strike & Malicious Damage"
  )
})

test("decodes quotes, brackets, and numeric entities", () => {
  assert.equal(
    wordingText(
      "<p>&quot;Limit&quot; &lt; IDR 1 bn &gt; deductible, Insured&#39;s and Insurer&#x27;s &apos;own&apos;</p>"
    ),
    `"Limit" < IDR 1 bn > deductible, Insured's and Insurer's 'own'`
  )
  assert.equal(
    wordingText("<p>2026&#8211;2027 &#x2014; &#X20AC; 5 &#0039;A&#39;</p>"),
    "2026–2027 — € 5 'A'"
  )
})

test("non-breaking spaces collapse like ordinary whitespace", () => {
  assert.equal(
    wordingText("<p>1.&nbsp;&nbsp;The&#160;Insured</p>"),
    "1. The Insured"
  )
  assert.equal(wordingText("<p>A</p>\n<p>  B<br>C&nbsp;</p>"), "A B C")
})

test("decodes once and only after tags are stripped", () => {
  assert.equal(wordingText("<p>Use &lt;b&gt; for bold</p>"), "Use <b> for bold")
  assert.equal(
    wordingText("<p>&amp;lt;b&amp;gt; &amp;amp;</p>"),
    "&lt;b&gt; &amp;"
  )
})

test("leaves unknown or invalid entities and bare ampersands as they are", () => {
  assert.equal(
    wordingText("<p>Witherby & Co. R&D AT&T</p>"),
    "Witherby & Co. R&D AT&T"
  )
  assert.equal(
    wordingText("<p>&rsquo; &constructor; &#0; &#xD800; &#1114112; &amp</p>"),
    "&rsquo; &constructor; &#0; &#xD800; &#1114112; &amp"
  )
})

test("empty check used by print and save: blank paragraphs count as no wording", () => {
  assert.equal(wordingText(""), "")
  assert.equal(wordingText("<p></p><p><br></p>"), "")
  assert.equal(wordingText("<p>&nbsp;</p>"), "")
  assert.equal(wordingText("<p>&amp;</p>"), "&")
})
