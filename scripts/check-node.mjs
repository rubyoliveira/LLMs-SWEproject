const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`\nRocketRewards needs Node 22.13 or newer. You have ${process.versions.node}.\nInstall the LTS version from https://nodejs.org, open a new terminal, then run: npm install\n`);
  process.exit(1);
}
