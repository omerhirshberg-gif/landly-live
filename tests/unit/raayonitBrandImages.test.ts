import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bundledCatalog } from '@/lib/inventory/raayonitCatalogSync'
import { finalizeCatalog } from '@/lib/inventory/raayonitSanitize'

describe('Avazi Tel Aviv has its own picture', () => {
  const avazi = () => finalizeCatalog(bundledCatalog()).find((b) => b.nameHe === 'אווזי תל אביב')!
  it('the catalogue resolves the brand to its dedicated local file, not the Raayonit mark', () => {
    expect(avazi().key).toBe('l-2829')
    expect((avazi() as { logoFile?: string }).logoFile).toBe('l-2829.jpg')
    expect((avazi() as { logoKind?: string }).logoKind).toBe('photo')
  })
  it('the file is bundled for the web and for the app, and is the same picture', () => {
    expect(existsSync('public/images/raayonit-brands/l-2829.jpg')).toBe(true)
    expect(existsSync('landly-mobile/assets/raayonit-brands/l-2829.jpg')).toBe(true)
    expect(readFileSync('public/images/raayonit-brands/l-2829.jpg').equals(readFileSync('landly-mobile/assets/raayonit-brands/l-2829.jpg'))).toBe(true)
  })
  it('the app map requires it, and the sync builds the card link from the snapshot (never from Raayonit)', () => {
    expect(readFileSync('landly-mobile/src/lib/raayonitBrandImages.ts', 'utf8')).toContain("'l-2829.jpg': require('../../assets/raayonit-brands/l-2829.jpg')")
    const sync = readFileSync('lib/inventory/raayonitCatalogSync.ts', 'utf8')
    expect(sync).toContain('/images/raayonit-brands/${bundled}')
    expect(sync).toContain('bundledCatalog().find((b) => b.key === brand.key)?.logoFile')
    expect(readFileSync('docs/IMAGE_LICENSES.md', 'utf8')).toContain('`l-2829`')
  })
  it('the helper script only accepts a Raayonit image link and refuses any project but landly-dev', () => {
    const s = readFileSync('scripts/raayonit-brand-image.mts', 'utf8')
    expect(s).toContain('raayonit\\.blob\\.core\\.windows\\.net')
    expect(s).toContain("projectId !== 'landly-dev'")
  })
})
