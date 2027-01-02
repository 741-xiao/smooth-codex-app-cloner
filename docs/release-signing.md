# Release Signing

## macOS signed release

Production macOS builds require a Developer ID signed app and Apple notarization.

Before running the package command, provide:

- Apple Developer Program membership.
- A `Developer ID Application` certificate installed in the macOS Keychain.
- App Store Connect API key path in `APPLE_API_KEY`.
- App Store Connect API key ID in `APPLE_API_KEY_ID`.
- App Store Connect issuer ID in `APPLE_API_ISSUER`.
- Optional `CSC_NAME` when more than one Developer ID certificate is installed.

Example:

```sh
export APPLE_API_KEY="/absolute/path/to/AuthKey_XXXXXXXXXX.p8"
export APPLE_API_KEY_ID="XXXXXXXXXX"
export APPLE_API_ISSUER="00000000-0000-0000-0000-000000000000"
export CSC_NAME="Your Name (ABCDE12345)"
npm run package:mac:arm64
```

`electron-builder` adds the `Developer ID Application:` certificate type
automatically. Keep that prefix out of `CSC_NAME`; otherwise current builder
versions reject the identity name before signing starts.

The App Store Connect API key is enough for notarization, but it does not replace the `Developer ID Application` signing certificate. If no `Developer ID Application` identity appears in `security find-identity -v -p codesigning`, create one from the Apple Developer Certificates page with the Account Holder account and install it into the macOS Keychain.

The release upload needs the generated macOS zip and `latest-mac.yml` from `dist-app/`.

## Windows unsigned release

This project currently publishes Windows builds without a code-signing certificate.

The builder config disables Windows executable signing for this release. Expect Windows to show an unknown publisher warning and possibly Microsoft Defender SmartScreen prompts.

Build:

```sh
npm run package:win:x64
```

For a single Windows architecture, upload the NSIS installer, its blockmap, the portable executable, `latest.yml` and the generated SHA-256 manifest.

For a combined x64 and ARM64 release, package each architecture in a separate directory. Use a fresh staging directory under `dist-app` and keep the unpacked builds until verification finishes. The following PowerShell commands produce the GitHub assets without publishing them.

```powershell
$stage = Join-Path 'dist-app' ('staging-' + [guid]::NewGuid().ToString('N'))
npm run build:release
if ($LASTEXITCODE) { throw 'Build failed' }
foreach ($arch in @('x64', 'arm64')) {
  $dir = Join-Path $stage $arch
  & .\node_modules\.bin\electron-builder.cmd --win nsis portable "--$arch" --config electron-builder.yml "--config.directories.output=$dir" --publish never
  if ($LASTEXITCODE) { throw "Packaging failed for $arch" }
}
$env:RELEASE_DIST_DIR = $stage
node scripts/verify-release-candidate.mjs --combine-windows
if ($LASTEXITCODE) { throw 'Release verification failed' }
```

Upload only the eight files in `$stage/combined`. The combined `latest.yml` contains one installer entry for each architecture. Its legacy `path` and `sha512` fields point to the x64 installer. The verifier checks size, SHA-512 and version, then creates one SHA-256 manifest for the seven other files. It refuses to reuse a previous `combined` folder.
