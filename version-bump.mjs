import { readFileSync, writeFileSync } from "fs";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const versions = JSON.parse(readFileSync("versions.json", "utf8"));

const newVersion = process.argv[2];
if (!newVersion) {
	console.error("Usage: node version-bump.mjs <new-version>");
	process.exit(1);
}

const minAppVersion = manifest.minAppVersion;
versions[newVersion] = minAppVersion;
manifest.version = newVersion;

writeFileSync("manifest.json", JSON.stringify(manifest, null, "\t") + "\n");
writeFileSync("versions.json", JSON.stringify(versions, null, "\t") + "\n");

console.log(`bumped to ${newVersion} (minAppVersion=${minAppVersion})`);