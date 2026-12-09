import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildConflictTree,
  conflictGroup,
  conflictSegments,
  conflictSummary,
  diffLines,
  isCompactConflict,
  isCompactText,
} from '../src/components/k/conflict-diff.ts'

test('groups domain paths', () => {
  assert.equal(conflictGroup('workflows.approve'), 'workflows')
  assert.equal(conflictGroup('models.lead'), 'models')
  assert.equal(conflictGroup('models.lead.fields.amount'), 'fields')
  assert.equal(conflictGroup('models.lead.search'), 'models')
  assert.equal(conflictGroup('menus.main'), 'menus')
  assert.equal(conflictGroup('nav'), 'menus')
  assert.equal(conflictGroup('security.roles.manager'), 'security')
  assert.equal(conflictGroup('title'), 'other')
  assert.equal(conflictGroup('views.GreetingList'), 'other')
})

test('nests field paths under the model', () => {
  assert.deepEqual(conflictSegments('models.lead.fields.amount', 'fields'), ['lead', 'amount'])
  const tree = buildConflictTree(['models.lead.fields.amount', 'models.lead.fields.status'], 'fields')
  assert.equal(tree.length, 1)
  assert.equal(tree[0].label, 'lead')
  assert.equal(tree[0].path, undefined)
  assert.deepEqual(
    tree[0].children.map((node) => node.path),
    ['models.lead.fields.amount', 'models.lead.fields.status'],
  )
})

test('highlights only lines that differ', () => {
  const ours = 'name: mood\nrequired: true\ntype: string'
  const theirs = 'name: mood\nindexed: true\ntype: string'
  assert.deepEqual(
    diffLines(ours, theirs, 'ours').map((line) => line.kind),
    ['same', 'change', 'same'],
  )
  assert.equal(diffLines(ours, theirs, 'theirs')[1].text, 'indexed: true')
  assert.equal(conflictSummary(ours, theirs), 'required: true → indexed: true')
})

test('treats an inserted line as a change on that side only', () => {
  const ours = diffLines('a\nc', 'a\nb\nc', 'ours')
  const theirs = diffLines('a\nc', 'a\nb\nc', 'theirs')
  assert.deepEqual(ours.map((line) => line.kind), ['same', 'same'])
  assert.deepEqual(theirs.map((line) => [line.text, line.kind]), [
    ['a', 'same'],
    ['b', 'change'],
    ['c', 'same'],
  ])
})

test('summarizes a removed side', () => {
  assert.equal(conflictSummary('name: mood\ntype: string', '(removed)'), 'name: mood → (removed)')
  assert.equal(isCompactText('(removed)'), true)
  assert.equal(isCompactText('name: mood'), true)
  assert.equal(isCompactText('name: mood\ntype: string'), false)
  assert.equal(
    isCompactConflict({ ancestor: 'Hello', ours: 'Hello tip', theirs: '(removed)' }),
    true,
  )
})
