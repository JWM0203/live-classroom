import { constants, copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const destination = join("recordings", "sample-ip-address");
mkdirSync(destination, { recursive: true });
for (const name of ["scene-01.mp4", "scene-01.json"]) {
  try {
    copyFileSync(join("examples", "ip-address", name), join(destination, name), constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
console.log("Sample installed. Open /replay to play it.");
