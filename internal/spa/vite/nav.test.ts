import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPlainLeftClick, wantsNewTab } from '../src/lib/nav-click.ts'
import { encodeRecordParam, parseRecordParam, withRecordParam } from '../src/lib/open-record.ts'

test('wantsNewTab follows browser modified-click rules', () => {
  assert.equal(wantsNewTab(undefined), false)
  assert.equal(wantsNewTab({ button: 0 }), false)
  assert.equal(wantsNewTab({ button: 0, ctrlKey: true }), true)
  assert.equal(wantsNewTab({ button: 0, metaKey: true }), true)
  assert.equal(wantsNewTab({ button: 0, shiftKey: true }), true)
  assert.equal(wantsNewTab({ button: 1 }), true)
  assert.equal(wantsNewTab({ button: 0, altKey: true }), false)
  assert.equal(wantsNewTab({ button: 0, ctrlKey: true, altKey: true }), false)
})

test('isPlainLeftClick is unmodified primary button', () => {
  assert.equal(isPlainLeftClick({ button: 0 }), true)
  assert.equal(isPlainLeftClick({}), true)
  assert.equal(isPlainLeftClick({ button: 0, ctrlKey: true }), false)
  assert.equal(isPlainLeftClick({ button: 1 }), false)
})

test('record open param round-trips model and id', () => {
  assert.equal(encodeRecordParam('core.mail', 'abc'), 'core.mail:abc')
  assert.deepEqual(parseRecordParam('core.mail:abc'), { modelRef: 'core.mail', id: 'abc' })
  assert.deepEqual(parseRecordParam('core.mail:id:with:colons'), { modelRef: 'core.mail', id: 'id:with:colons' })
  assert.equal(parseRecordParam('nocolon'), null)
  assert.equal(parseRecordParam(':id'), null)
  assert.equal(
    withRecordParam('/app/core/mail', 'core.mail', 'abc'),
    '/app/core/mail?kgRecord=core.mail%3Aabc',
  )
  assert.equal(
    withRecordParam('/app/core/mail?db=main', 'core.mail', 'abc'),
    '/app/core/mail?db=main&kgRecord=core.mail%3Aabc',
  )
})
