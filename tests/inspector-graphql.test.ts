import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGraphql, tokenizeLine } from '../lib/inspector/graphql-format'
import { describeNodeDetail } from '../lib/inspector/summary'

const DOC =
  'fragment Meta on ItemMetadata { changeset displayOption } query GetContent($path: [String!]) { _Content(where: {key: {eq: $path}}, limit: 1) { item { _id ...Meta ...on Hero { title @include(if: true) } } } }'

test('parseGraphql splits fragments from the operation and indents them', () => {
  const defs = parseGraphql(DOC)
  assert.deepEqual(defs.map((d) => [d.kind, d.name, d.on]), [['fragment', 'Meta', 'ItemMetadata'], ['operation', 'GetContent', null]])
  assert.equal(defs[0].text, 'fragment Meta on ItemMetadata {\n  changeset\n  displayOption\n}')
  assert.match(defs[1].text, /\n {6}\.\.\.on Hero \{\n {8}title @include\(if: true\)\n {6}\}/)
  assert.ok(defs.every((d) => !d.cut))
})

test('parseGraphql keeps arguments with braces on the field line', () => {
  const op = parseGraphql(DOC)[1].text
  assert.match(op, /_Content\(where: \{key: \{eq: \$path\}\}, limit: 1\) \{/)
})

test('parseGraphql marks a document that was cut off, and survives empty or odd input', () => {
  const cut = parseGraphql('query Q { a { b ' + '\n…')
  assert.equal(cut.length, 1)
  assert.equal(cut[0].cut, true)
  assert.deepEqual(parseGraphql('   '), [])
  assert.doesNotThrow(() => parseGraphql('}}}{{{ "unterminated'))
})

test('tokenizeLine labels keywords, variables, spreads, directives and types, and loses no text', () => {
  const line = '...on Hero { title @include(if: $x) }'
  const toks = tokenizeLine(line)
  assert.equal(toks.map((t) => t.text).join(''), line)
  assert.equal(toks.find((t) => t.text === '$x')?.kind, 'var')
  assert.equal(toks.find((t) => t.text === '@include')?.kind, 'dir')
  assert.equal(toks[0].kind, 'spread')
  assert.equal(tokenizeLine('fragment A on B {').find((t) => t.text === 'B')?.kind, 'type')
})

test('describeNodeDetail reads template, style settings, content facts and nested blocks', () => {
  const d = describeNodeDetail(
    {
      key: 's1',
      type: 'BlankSection',
      nodeType: 'section',
      layoutType: 'outline',
      displayName: 'One Platform',
      displayTemplateKey: 'OT_Section',
      displaySettings: [{ key: 'background', value: 'dark' }, { key: 'spacing', value: null }, { nope: 1 }],
      nodes: [
        { key: 'r1', nodes: [{ key: 'c1', nodes: [{ __typename: 'CompositionComponentNode', key: 'b1', displayName: 'Intro', displayTemplateKey: 'OT_Text', displaySettings: [{ key: 'align', value: 'center' }], component: { __typename: 'OT_PrimaryTextBlock' } }] }] },
      ],
    },
    0,
  )
  assert.equal(d.kind, 'section')
  assert.equal(d.template, 'OT_Section')
  assert.equal(d.layout, 'outline')
  assert.deepEqual(d.settings, [{ key: 'background', value: 'dark' }])
  assert.equal(d.content, null)
  assert.deepEqual(d.inside?.map((i) => [i.name, i.type, i.kind, i.template, i.depth]), [['Intro', 'OT_PrimaryTextBlock', 'block', 'OT_Text', 1]])
  assert.deepEqual(d.inside?.[0].settings, [{ key: 'align', value: 'center' }])
})

test('describeNodeDetail on a plain block carries its content item and tolerates junk', () => {
  const b = describeNodeDetail({ __typename: 'CompositionComponentNode', key: 'h', component: { __typename: 'OT_HeroBlock', _metadata: { key: 'abc', version: 7, lastModified: '2026-05-01T10:00:00Z', status: 'Published' } } }, 2)
  assert.equal(b.kind, 'block')
  assert.deepEqual(b.content, { key: 'abc', version: '7', modified: '2026-05-01T10:00:00Z', status: 'Published' })
  assert.deepEqual(b.settings, [])
  assert.doesNotThrow(() => describeNodeDetail(null, 0))
})

test('parseGraphql drops comments and breaks long variable lists and arguments onto lines', () => {
  const defs = parseGraphql(
    'query Q($host: String, $path: String, $pathNoSlash: String, $locale: [Locale], $withForms: Boolean = false) { _Content(where: { _and: [{ _or: [{ _metadata: { url: { base: { eq: $host } } } }] }] }, limit: 1) { item { id } } }\n# Check if "x" exists\nfragment A on B { x }',
  )
  assert.equal(defs.length, 2)
  assert.doesNotMatch(defs[0].text + defs[1].text, /Check|exists/)
  assert.match(defs[0].text, /^query Q\(\n {2}\$host: String\n {2}\$path: String/)
  assert.match(defs[0].text, /\n {2}_Content\(\n {4}where: \{\n/)
  assert.match(defs[0].text, /\n {4}limit: 1\n {2}\) \{/)
})
