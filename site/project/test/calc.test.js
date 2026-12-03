import test from 'node:test'
import assert from 'node:assert/strict'
import { heatLoadKw, pumpSelect, boilerSelect, radiatorSelect } from '../src/utils/calc.js'
import { partnerPrice } from '../src/utils/partner.js'
import { partnerPrice as serverPartnerPrice } from '../../backend/src/pricing.js'

test('heat load', () => {
  assert.equal(heatLoadKw({ area: 100, insulation: 'medium', climate: 'moderate' }), 10)
  assert.equal(heatLoadKw({ area: 100, insulation: 'medium', climate: 'cold' }), 12)
  assert.equal(heatLoadKw({ area: 0 }), 0)
  assert.equal(heatLoadKw({ area: '۱۰۰', insulation: 'nope' }), 0)
})
test('pump circulation and booster', () => {
  const p = pumpSelect({ mode: 'circulation', kw: 24, deltaT: 20, pipeLength: 50 })
  assert.ok(Math.abs(p.flow - 1.1) < 0.1); assert.ok(p.head > 1.5 && p.head < 5)
  assert.equal(pumpSelect({ mode: 'circulation', kw: 0, pipeLength: 5 }), null)
  const b = pumpSelect({ mode: 'booster', units: 8, floors: 5 })
  assert.equal(b.head, 44); assert.equal(b.twin, true)
  assert.equal(pumpSelect({ mode: 'booster', units: 0, floors: 5 }), null)
})
test('boiler sizing', () => {
  assert.equal(boilerSelect({ area: 100, insulation: 'medium', climate: 'moderate', bathrooms: 1 }).recommendedKw, 24)
  assert.equal(boilerSelect({ area: 300, insulation: 'poor', climate: 'cold', bathrooms: 3 }).wall, false)
  assert.equal(boilerSelect({ area: 0 }), null)
})
test('radiator sections', () => {
  const r = radiatorSelect({ area: 20, insulation: 'medium', climate: 'moderate', externalWalls: 1, windows: 1, wattPerSection: 150 })
  assert.equal(r.watts, 2180); assert.equal(r.sections, 15)
  assert.equal(radiatorSelect({ area: 20, wattPerSection: 0 }), null)
})
test('partner price formula matches the server', () => {
  for (const price of [1, 999, 9999, 10000, 123456, 5_550_000, 99_999_999]) for (const pct of [0, 5, 7, 10, 50]) assert.equal(partnerPrice(price, pct), serverPartnerPrice(price, pct))
})
