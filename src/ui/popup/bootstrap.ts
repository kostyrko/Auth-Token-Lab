import { version } from "../../../package.json";

const versionLabel = document.getElementById("version");
if (versionLabel) {
  versionLabel.textContent = `v${version}`;
}
