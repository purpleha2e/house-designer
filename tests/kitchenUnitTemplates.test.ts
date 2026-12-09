import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, Vector3 } from 'three'
import { createKitchenUnitDesign, kitchenUnitDefinition, validateKitchenUnitDesign } from '../src/kitchenUnitDesign.ts'
import { createKitchenUnitGeometry } from '../src/kitchenUnitGeometry.ts'
import { createKitchenUnitFromTemplate, getKitchenAppearance, kitchenStylesFromUnits, kitchenUnitTemplates,
  readKitchenStyles, saveKitchenStyle, updateUnitsUsingKitchenStyle } from '../src/kitchenUnitTemplates.ts'

const style = { id: 'willow', name: 'Willow', appearance: { ...getKitchenAppearance(createKitchenUnitDesign()),
  frontColor: '#184e43', doorStyle: 'raised-panel' as const, handleFinish: 'brushed-bronze' as const, frontMaterialId: 'oak' } }

test('all template widths build editable units in the same style at the advertised sizes', () => {
  assert.equal(new Set(kitchenUnitTemplates.map(template => template.id)).size, kitchenUnitTemplates.length)
  for (const template of kitchenUnitTemplates) {
    assert.ok(template.widths.includes(template.defaultWidth))
    for (const width of template.widths) {
      const design = createKitchenUnitFromTemplate(template, width, style)
      assert.equal(validateKitchenUnitDesign(design), null)
      assert.equal(design.styleId, style.id)
      assert.equal(design.width, width / 1000)
      assert.equal(design.depth, template.depth / 1000)
      assert.equal(design.height, template.height / 1000)
      assert.equal(design.layout, template.layout)
      assert.deepEqual(getKitchenAppearance(design), style.appearance)
      const definition = kitchenUnitDefinition(template.id, template.label, design)
      assert.equal(definition.placement, template.unitType === 'wall' ? 'wall-mounted' : 'floor')
      if (template.group === 'tall') assert.ok(!definition.materialRegions?.some(region => region.id === 'hd_worktop'))
    }
  }
  assert.throws(() => createKitchenUnitFromTemplate(kitchenUnitTemplates[0], 550, style), /supported width/)
})

test('tall units and left and right blind corners generate the required fronts', () => {
  const tall = kitchenUnitTemplates.find(template => template.id === 'tall-pantry')!
  const tallGroup = createKitchenUnitGeometry(createKitchenUnitFromTemplate(tall, 500, style))
  assert.equal(tallGroup.getObjectByName('worktop'), undefined)
  assert.ok(tallGroup.getObjectByName('plinth'))
  assert.ok(Math.abs(new Box3().setFromObject(tallGroup).getSize(new Vector3()).y - 2.1) < 1e-6)
  assert.ok(Math.abs(tallGroup.getObjectByName('handle-bar')!.position.y - 1.125) < .001)

  const corners = kitchenUnitTemplates.filter(template => template.group === 'corner')
  assert.equal(corners.length, 2)
  for (const template of corners) {
    const group = createKitchenUnitGeometry(createKitchenUnitFromTemplate(template, 900, style))
    assert.ok(group.getObjectByName('worktop'))
    const blank = group.getObjectByName('corner-blank')!
    const handles = group.getObjectsByProperty('name', 'handle-bar')
    assert.equal(handles.length, 1)
    assert.equal(Math.sign(blank.position.x), template.layout === 'blind-left' ? -1 : 1)
    assert.equal(Math.sign(handles[0].position.x), -Math.sign(blank.position.x))
  }
})

test('style storage keeps one recipe and a style update preserves the dimensions and layout of placed units', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value) } as Storage
  assert.deepEqual(readKitchenStyles(storage), [])
  saveKitchenStyle(style, storage)
  const original = kitchenUnitDefinition('unit-1', 'Willow cabinet', createKitchenUnitFromTemplate(kitchenUnitTemplates[0], 500, style))
  const other = kitchenUnitDefinition('unit-2', 'Independent cabinet', createKitchenUnitDesign())
  const updatedStyle = saveKitchenStyle({ ...style, appearance: { ...style.appearance, frontMaterialId: undefined, frontColor: '#828282' } }, storage)
  assert.equal([...values.keys()].length, 1)
  assert.deepEqual(readKitchenStyles(storage).map(item => item.id), [style.id])
  assert.deepEqual(kitchenStylesFromUnits([original, other]), [style])
  const [updated, unexpected] = updateUnitsUsingKitchenStyle([original, other], updatedStyle)
  assert.equal(unexpected, undefined)
  assert.equal(updated.id, original.id)
  assert.equal(updated.width, .5)
  assert.equal(updated.kitchenUnitDesign?.layout, original.kitchenUnitDesign?.layout)
  assert.equal(updated.kitchenUnitDesign?.frontColor, '#828282')
  assert.equal(updated.kitchenUnitDesign?.frontMaterialId, undefined)
  assert.deepEqual(updateUnitsUsingKitchenStyle([updated], updatedStyle), [])
})
