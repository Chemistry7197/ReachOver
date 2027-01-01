// Setzt Icon und Dateiinfos ohne Windows-Werkzeuge.
const fs = require('fs'), path = require('path');
exports.default = async (ctx) => {
  // Nur für WebGPU nötig, das die App nicht benutzt: spart rund 30 MB
  for (const f of ['dxcompiler.dll', 'dxil.dll']) fs.rmSync(path.join(ctx.appOutDir, f), { force: true });
  const { NtExecutable, NtExecutableResource, Data, Resource } = await import('resedit');
  const exe = path.join(ctx.appOutDir, 'Reach Over.exe');
  const pe = NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true }), res = NtExecutableResource.from(pe);
  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'app/icon.ico')));
  const g = Resource.IconGroupEntry.fromEntries(res.entries)[0];
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((i) => i.data));
  const v = Resource.VersionInfo.fromEntries(res.entries)[0], l = v.getAllLanguagesForStringValues()[0];
  v.setFileVersion(...ctx.packager.appInfo.version.split('.').map(Number), 0, l.lang); v.setProductVersion(...ctx.packager.appInfo.version.split('.').map(Number), 0, l.lang);
  v.setStringValues(l, { ProductName: 'Reach Over', FileDescription: 'Reach Over', CompanyName: 'Reach Over', OriginalFilename: 'Reach Over.exe', InternalName: 'Reach Over', LegalCopyright: '' });
  v.outputToResourceEntries(res.entries); res.outputResource(pe); fs.writeFileSync(exe, Buffer.from(pe.generate()));
};
