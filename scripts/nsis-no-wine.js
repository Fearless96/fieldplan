// Build helper for Linux build machines only (not needed on Windows).
// electron-builder runs the intermediate NSIS installer in Wine to obtain the uninstaller. It also has a
// pure-JavaScript extractor (UninstallerReader) that it uses on macOS; this shim makes it use that one on Linux,
// so Windows installers can be built without Wine.
const Module = require('module');
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const m = origLoad.apply(this, arguments);
  if (/util[\\/]macosVersion(\.js)?$/.test(request) && m && typeof m.isMacOsCatalina === 'function' && !m.__fieldplanPatched) {
    m.isMacOsCatalina = () => true;
    m.__fieldplanPatched = true;
  }
  return m;
};
