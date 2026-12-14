/** Resolve the update channel sealed into the installed application manifest. */
/** Installer-owned channel, independent of release version and upload environment. */
export type DesktopUpdateChannel = 'nightly' | 'latest';
/**
 * Read the packaged channel; older manifests retain their existing nightly behavior.
 * @param manifest Parsed application manifest.
 * @returns Validated channel. Invalid explicit values reject instead of changing feeds.
 */
export declare function desktopUpdateChannel(manifest: unknown): DesktopUpdateChannel;
//# sourceMappingURL=update-channel.d.ts.map