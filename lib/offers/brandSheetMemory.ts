import { createTripMemory } from './findBusinessMemory'

// The brand strip's open "Search brands" sheet across a trip into one brand's page and back (see findBusinessMemory.ts). Native: landly-mobile/src/lib/brandSheetMemory.ts.
const brandSheet = createTripMemory('landly_brand_sheet')
export const clearBrandSheet = brandSheet.clear
export const rememberBrandSheet = brandSheet.remember
export const readBrandSheet = brandSheet.read
export const clearBrandSheetOnUnload = brandSheet.clearOnUnload
