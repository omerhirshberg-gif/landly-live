import { createTicketStore } from './findBusinessMemory'

// The brand strip's open "Search brands" sheet across a trip into one brand's screen and back (see findBusinessMemory.ts). Web: lib/offers/brandSheetMemory.ts.
const brandSheet = createTicketStore()
export const rememberBrandSheetTicket = brandSheet.remember
export const clearBrandSheetTicket = brandSheet.clear
export const peekBrandSheetTicket = brandSheet.peek
