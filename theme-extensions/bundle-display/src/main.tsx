import { render } from "preact";
import type { BundleData } from "./types";
import { isActiveBundle } from "./utils";
import { BundleBlock } from "./BundleBlock";
import "./style.css";

declare global {
  interface Window {
    bundleData?: {
      bundles: BundleData[];
      accentColor: string;
      maxBundles: number;
    };
  }
}

function App() {
  const data = window.bundleData; // đọc data từ Liquid inject
  if (!data?.bundles?.length) return null;

  const activeBundles = data.bundles // lọc ra các bundle active
    .filter(isActiveBundle)
    .slice(0, data.maxBundles);

  if (!activeBundles.length) return null;

  return (
    <>
      {activeBundles.map((bundle) => (
        <BundleBlock
          key={bundle.bundleId}
          bundle={bundle}
          accentColor={data.accentColor}
        />
      ))}
    </>
  );
}

const root = document.getElementById("bundle-root");
if (root) {
  render(<App />, root);
}
