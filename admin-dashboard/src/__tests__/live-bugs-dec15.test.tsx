import { describe, expect, it } from 'vitest'
// @ts-expect-error no @types/node
import { readFileSync } from 'node:fs'
const css = readFileSync('src/index.css','utf8')
const org = readFileSync('src/pages/Organizations.tsx','utf8')
const ui = readFileSync('src/components/ui.tsx','utf8')
describe('live bugs dec15',()=>{
 it('v7 visible mobile',()=>{expect(css).toContain('v7 completion Dec15');expect(css).toContain('.bb-datatable table{min-width:0');expect(ui).not.toContain('shrink-0 flex-wrap')})
 it('shared error per section',()=>{expect(org).toContain("formError?.section === 'member'");expect(org).not.toContain('{formError &&')})
 it('inactive reset hidden + assistant job',()=>{expect(org).toContain('m.is_active !== false');expect(org).toContain('assistant_job')})
})
