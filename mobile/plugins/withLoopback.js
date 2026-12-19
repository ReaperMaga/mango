// Dev-server previews use HTTP only on the phone's loopback interface.
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins')
const fs = require('node:fs/promises')
const path = require('node:path')
module.exports = config => {
  config = withAndroidManifest(config, result => {
    result.modResults.manifest.application[0].$['android:networkSecurityConfig'] = '@xml/mango_network'
    return result
  })
  return withDangerousMod(config, ['android', async result => {
    const dir = path.join(result.modRequest.platformProjectRoot, 'app/src/main/res/xml')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, 'mango_network.xml'), `<network-security-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">localhost</domain>
  </domain-config>
</network-security-config>`)
    return result
  }])
}
