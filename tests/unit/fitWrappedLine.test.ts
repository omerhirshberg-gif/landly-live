import { describe, expect, it } from 'vitest'
import { danglingSeparators } from '@/lib/layout/fitWrappedLine'

describe('danglingSeparators', () => {
  it('finds none on one line', () => {
    expect(danglingSeparators(['Kosher Mehadrin (13) · Kosher (12) · of 42 branches'])).toEqual([])
  })
  it('finds the separator that ends a wrapped line', () => {
    expect(danglingSeparators(['Kosher Mehadrin (13) · Kosher (12) · ', 'of 42 branches'])).toEqual([1])
    expect(danglingSeparators(['Valid here and at ⁦230+⁩ chains · ', 'Issued by Raayonit Ltd.'])).toEqual([0])
  })
  it('finds a separator that opens the next line', () => {
    expect(danglingSeparators(['Kosher Mehadrin (13) · Kosher (12)', '· of 42 branches'])).toEqual([1])
  })
  it('counts separators across three lines', () => {
    expect(danglingSeparators(['A ·', 'B · C ·', 'D'])).toEqual([0, 2])
  })
})
