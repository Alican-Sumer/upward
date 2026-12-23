/**
 * Adds Upward's iOS Notification Service Extension on prebuild, so person-sent pushes show the
 * sender's real profile photo (a communication notification, falling back to an image
 * attachment). The Swift lives in ./notification-service/NotificationService.swift; the push side
 * is functions/src/notifications.ts (mutableContent + senderUid/senderName/avatarUrl) and
 * functions/src/avatar.ts (the signed photo link).
 *
 * It also gives the main app what communication notifications need:
 * - entitlement `com.apple.developer.usernotifications.communication` = true
 * - Info.plist `NSUserActivityTypes` containing `INSendMessageIntent`
 * and registers the extension in `extra.eas.build.experimental.ios.appExtensions` so EAS
 * provisions `<bundle id>.NotificationService`.
 *
 * ios/ is generated: never edit the extension there, change this plugin and prebuild again.
 */
const fs = require('fs');
const path = require('path');
const {
  createRunOncePlugin,
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require('expo/config-plugins');

const TARGET = 'NotificationService';
const SWIFT_FILE = 'NotificationService.swift';
const PLIST_FILE = 'NotificationService-Info.plist';
// The same copy phase expo-widgets embeds its extension with; whichever plugin runs first makes it.
const EMBED_PHASE = 'Embed Foundation Extensions';
const COMMUNICATION = 'com.apple.developer.usernotifications.communication';

function bundleIdOf(config) {
  const app = config.ios && config.ios.bundleIdentifier;
  if (!app) throw new Error('withNotificationService: set ios.bundleIdentifier.');
  return `${app}.${TARGET}`;
}

function infoPlist(config) {
  const version = (config.ios && config.ios.version) || config.version || '1.0.0';
  const build = (config.ios && config.ios.buildNumber) || '1';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key>
	<string>$(DEVELOPMENT_LANGUAGE)</string>
	<key>CFBundleDisplayName</key>
	<string>${TARGET}</string>
	<key>CFBundleExecutable</key>
	<string>$(EXECUTABLE_NAME)</string>
	<key>CFBundleIdentifier</key>
	<string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>$(PRODUCT_NAME)</string>
	<key>CFBundlePackageType</key>
	<string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
	<key>CFBundleShortVersionString</key>
	<string>${version}</string>
	<key>CFBundleVersion</key>
	<string>${build}</string>
	<key>NSAppTransportSecurity</key>
	<dict>
		<!-- Dev builds fetch avatars from the Functions emulator over http on the local network. -->
		<key>NSAllowsLocalNetworking</key>
		<true/>
	</dict>
	<key>NSExtension</key>
	<dict>
		<key>NSExtensionPointIdentifier</key>
		<string>com.apple.usernotifications.service</string>
		<key>NSExtensionPrincipalClass</key>
		<string>$(PRODUCT_MODULE_NAME).NotificationService</string>
	</dict>
</dict>
</plist>
`;
}

/** Writes ios/NotificationService/{NotificationService.swift, NotificationService-Info.plist}. */
const withExtensionFiles = (config) =>
  withDangerousMod(config, [
    'ios',
    (config) => {
      const folder = path.join(config.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(folder, { recursive: true });
      fs.copyFileSync(path.join(__dirname, 'notification-service', SWIFT_FILE), path.join(folder, SWIFT_FILE));
      fs.writeFileSync(path.join(folder, PLIST_FILE), infoPlist(config));
      return config;
    },
  ]);

const withCommunicationEntitlement = (config) =>
  withEntitlementsPlist(config, (config) => {
    config.modResults[COMMUNICATION] = true;
    return config;
  });

const withMessageIntentActivity = (config) =>
  withInfoPlist(config, (config) => {
    const types = Array.isArray(config.modResults.NSUserActivityTypes) ? config.modResults.NSUserActivityTypes : [];
    if (!types.includes('INSendMessageIntent')) types.push('INSendMessageIntent');
    config.modResults.NSUserActivityTypes = types;
    return config;
  });

/** Lets EAS create and sign the extension's bundle id (same mechanism expo-widgets uses). */
const withEasAppExtension = (config) => {
  const bundleIdentifier = bundleIdOf(config);
  const eas = (config.extra && config.extra.eas) || {};
  const build = eas.build || {};
  const experimental = build.experimental || {};
  const ios = experimental.ios || {};
  const extensions = (ios.appExtensions || []).filter((ext) => ext.targetName !== TARGET);
  config.extra = {
    ...config.extra,
    eas: {
      ...eas,
      build: {
        ...build,
        experimental: {
          ...experimental,
          ios: { ...ios, appExtensions: [...extensions, { targetName: TARGET, bundleIdentifier, entitlements: {} }] },
        },
      },
    },
  };
  return config;
};

function buildPhaseOf(project, type, targetUuid, comment) {
  const section = project.hash.project.objects[type];
  const target = project.pbxNativeTargetSection()[targetUuid];
  if (!section || !target || !target.buildPhases) return null;
  const phase = target.buildPhases.find((p) => (!comment || p.comment === comment) && section[p.value]);
  return phase ? section[phase.value] : null;
}

/** The main app target's deployment target, so the extension matches it. */
function appDeploymentTarget(project, config) {
  const main = project.getFirstTarget().firstTarget;
  const list = project.pbxXCConfigurationList()[main.buildConfigurationList];
  const configs = project.pbxXCBuildConfigurationSection();
  for (const ref of (list && list.buildConfigurations) || []) {
    const value = configs[ref.value] && configs[ref.value].buildSettings.IPHONEOS_DEPLOYMENT_TARGET;
    if (value) return String(value).replace(/"/g, '');
  }
  return (config.ios && config.ios.deploymentTarget) || '16.4';
}

const withExtensionTarget = (config) =>
  withXcodeProject(config, (config) => {
    const project = config.modResults;
    if (project.pbxTargetByName(TARGET) || project.pbxTargetByName(`"${TARGET}"`)) return config;

    const bundleIdentifier = bundleIdOf(config);
    const deploymentTarget = appDeploymentTarget(project, config);
    const teamId = config.ios && config.ios.appleTeamId;
    const common = {
      PRODUCT_NAME: '"$(TARGET_NAME)"',
      PRODUCT_BUNDLE_IDENTIFIER: `"${bundleIdentifier}"`,
      INFOPLIST_FILE: `"${TARGET}/${PLIST_FILE}"`,
      GENERATE_INFOPLIST_FILE: 'NO',
      IPHONEOS_DEPLOYMENT_TARGET: `"${deploymentTarget}"`,
      TARGETED_DEVICE_FAMILY: '"1,2"',
      SWIFT_VERSION: '5.0',
      CLANG_ENABLE_MODULES: 'YES',
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      SKIP_INSTALL: 'YES',
      CODE_SIGN_STYLE: 'Automatic',
      LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
      ...(teamId ? { DEVELOPMENT_TEAM: teamId } : {}),
    };
    const configurationList = project.addXCConfigurationList(
      [
        { name: 'Debug', isa: 'XCBuildConfiguration', buildSettings: { ...common, SWIFT_OPTIMIZATION_LEVEL: '"-Onone"', DEBUG_INFORMATION_FORMAT: 'dwarf' } },
        { name: 'Release', isa: 'XCBuildConfiguration', buildSettings: { ...common, SWIFT_OPTIMIZATION_LEVEL: '"-O"', DEBUG_INFORMATION_FORMAT: '"dwarf-with-dsym"' } },
      ],
      'Release',
      `Build configuration list for PBXNativeTarget "${TARGET}"`,
    );

    const productFile = project.addProductFile(`${TARGET}.appex`, {
      basename: `${TARGET}.appex`,
      group: EMBED_PHASE,
      explicitFileType: 'wrapper.app-extension',
      settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] },
      includeInIndex: 0,
      path: `${TARGET}.appex`,
      sourceTree: 'BUILT_PRODUCTS_DIR',
    });

    const targetUuid = project.generateUuid();
    project.addToPbxNativeTargetSection({
      uuid: targetUuid,
      pbxNativeTarget: {
        isa: 'PBXNativeTarget',
        name: TARGET,
        productName: TARGET,
        productReference: productFile.fileRef,
        productType: '"com.apple.product-type.app-extension"',
        buildConfigurationList: configurationList.uuid,
        buildPhases: [],
        buildRules: [],
        dependencies: [],
      },
    });
    project.addToPbxProjectSection({ uuid: targetUuid, pbxNativeTarget: { name: TARGET } });
    const projectSection = project.pbxProjectSection()[project.getFirstProject().uuid];
    projectSection.attributes.TargetAttributes = projectSection.attributes.TargetAttributes || {};
    projectSection.attributes.TargetAttributes[targetUuid] = { CreatedOnToolsVersion: '15.0' };

    // The app builds (and embeds) the extension.
    const objects = project.hash.project.objects;
    objects.PBXTargetDependency = objects.PBXTargetDependency || {};
    objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};
    const mainUuid = project.getFirstTarget().uuid;
    project.addTargetDependency(mainUuid, [targetUuid]);

    project.addBuildPhase([SWIFT_FILE], 'PBXSourcesBuildPhase', 'Sources', targetUuid, 'app_extension', '""');
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetUuid, 'app_extension', '""');
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', targetUuid, 'app_extension', '""');

    if (!buildPhaseOf(project, 'PBXCopyFilesBuildPhase', mainUuid, EMBED_PHASE)) {
      project.addBuildPhase([], 'PBXCopyFilesBuildPhase', EMBED_PHASE, mainUuid, 'app_extension', '""');
    }
    const embed = buildPhaseOf(project, 'PBXCopyFilesBuildPhase', mainUuid, EMBED_PHASE);
    if (!project.pbxBuildFileSection()[productFile.uuid]) project.addToPbxBuildFileSection(productFile);
    if (embed && !embed.files.some((file) => file.value === productFile.uuid)) {
      embed.files.push({ value: productFile.uuid, comment: `${productFile.basename} in ${EMBED_PHASE}` });
    }

    // A group in the navigator for the extension's files.
    const { uuid: groupUuid } = project.addPbxGroup([SWIFT_FILE, PLIST_FILE], TARGET, TARGET);
    const mainGroup = project.getFirstProject().firstProject.mainGroup;
    project.addToPbxGroup(groupUuid, mainGroup);
    return config;
  });

const withNotificationService = (config) => {
  config = withEasAppExtension(config);
  config = withCommunicationEntitlement(config);
  config = withMessageIntentActivity(config);
  config = withExtensionFiles(config);
  config = withExtensionTarget(config);
  return config;
};

module.exports = createRunOncePlugin(withNotificationService, 'upward-notification-service', '1.0.0');
