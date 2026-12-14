/**
 * CashCall v2.0 — Expo Config Plugin for Android CameraX + Google ML Kit Document Scanner
 *
 * Ensures every EAS `.aab` / `.apk` prebuild (`minSdkVersion: 26`, `targetSdkVersion: 35`)
 * includes:
 *   - Jetpack CameraX (`camera-camera2`, `camera-lifecycle`, `camera-view`)
 *   - Google Play Services ML Kit Document Scanner (`play-services-mlkit-document-scanner`)
 *
 * Idempotent: safe to run repeatedly across `expo prebuild --clean` and EAS Build.
 */

const { withAppBuildGradle } = require("expo/config-plugins");

const CAMERAX_VERSION = "1.4.0";
const MLKIT_DOC_SCANNER_VERSION = "16.0.0-beta1";

const GRADLE_MARKER = "// [CashCall v2] CameraX + ML Kit Document Scanner";

const DEPENDENCY_BLOCK = `
    ${GRADLE_MARKER}
    implementation("androidx.camera:camera-camera2:${CAMERAX_VERSION}")
    implementation("androidx.camera:camera-lifecycle:${CAMERAX_VERSION}")
    implementation("androidx.camera:camera-view:${CAMERAX_VERSION}")
    implementation("com.google.android.gms:play-services-mlkit-document-scanner:${MLKIT_DOC_SCANNER_VERSION}")
`;

/**
 * Pure helper exposed for unit tests to verify Gradle injection is idempotent.
 * @param {string} gradleContents
 * @returns {string}
 */
function injectCameraXAndMlKitDependencies(gradleContents) {
  if (gradleContents.includes(GRADLE_MARKER)) {
    return gradleContents;
  }
  const depsAnchor = /dependencies\s*\{/;
  if (!depsAnchor.test(gradleContents)) {
    return `${gradleContents}\ndependencies {${DEPENDENCY_BLOCK}}\n`;
  }
  return gradleContents.replace(depsAnchor, (match) => `${match}${DEPENDENCY_BLOCK}`);
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withCameraXAndMlKit = (config) => {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language === "groovy" || mod.modResults.language === "kt") {
      mod.modResults.contents = injectCameraXAndMlKitDependencies(mod.modResults.contents);
    }
    return mod;
  });
};

module.exports = withCameraXAndMlKit;
module.exports.injectCameraXAndMlKitDependencies = injectCameraXAndMlKitDependencies;
module.exports.CAMERAX_VERSION = CAMERAX_VERSION;
module.exports.MLKIT_DOC_SCANNER_VERSION = MLKIT_DOC_SCANNER_VERSION;
