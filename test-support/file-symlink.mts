import { symlink } from 'node:fs/promises'
import type { TestContext } from 'node:test'

/** Windows may allow directory junctions but require extra privileges for file symlinks. */
export async function createFileSymlink(t: TestContext, target: string, path: string): Promise<boolean> {
  try {
    await symlink(target, path, 'file')
    return true
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    t.skip('Windows denied file symlink creation (EPERM)')
    return false
  }
}
