// Replaces symlinks in the OpenNext server bundles with real copies. Run from the site folder after
// `@opennextjs/aws build`, on Windows only (see sst.admin.config.ts).
//
// Turbopack externalises some packages under a hashed alias (.next/node_modules/firebase-admin-<hash>) that is a
// symlink to the real package. A bundle built on Windows loses those links in the Lambda zip, so the module fails to
// load at runtime (ERR_MODULE_NOT_FOUND). Linux builds keep them and do not need this.
import fs from 'node:fs'
import path from 'node:path'

const root = path.join('.open-next', 'server-functions')
let replaced = 0
// Scoped packages (@aws-sdk/client-s3-<hash>) sit one folder deeper.
function derefIn(dir) {
  for (const name of fs.readdirSync(dir)) {
    const entry = path.join(dir, name)
    const stat = fs.lstatSync(entry)
    if (name.startsWith('@') && stat.isDirectory()) { derefIn(entry); continue }
    if (!stat.isSymbolicLink()) continue
    const target = fs.realpathSync(entry)
    fs.rmSync(entry, { recursive: true, force: true })
    fs.cpSync(target, entry, { recursive: true, dereference: true })
    replaced++
  }
}
for (const fn of fs.existsSync(root) ? fs.readdirSync(root) : []) {
  const dir = path.join(root, fn, '.next', 'node_modules')
  if (fs.existsSync(dir)) derefIn(dir)
}
console.log(`deref-bundle-symlinks: replaced ${replaced} symlink(s)`)
