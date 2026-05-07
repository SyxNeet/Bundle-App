import path from "path";

export function getOutputDir(
  _mode: string,
  baseDir: string,
  defaultOutDir: string = "../../extensions/bundle-block/assets",
): string {
  return path.resolve(baseDir, defaultOutDir);
}
