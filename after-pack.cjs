// Setzt Icon und Dateiinfos ohne Windows-Werkzeuge.
const fs = require('fs'), path = require('path');
exports.default = async (ctx) => {
  const { NtExecutable, NtExecutableResource, Data, Resource } = await import('resedit');
  const exe = path.join(ctx.appOutDir, 'Reach Over.exe');
  const pe = NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true }), res = NtExecutableResource.from(pe);
  const ico = Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'app/icon.ico')));
  const g = Resource.IconGroupEntry.fromEntries(res.entries)[0];
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((i) => i.data));
  const v = Resource.VersionInfo.fromEntries(res.entries)[0], l = v.getAllLanguagesForStringValues()[0];
  v.setFileVersion(1, 0, 0, 0, l.lang); v.setProductVersion(1, 0, 0, 0, l.lang);
  v.setStringValues(l, { ProductName: 'Reach Over', FileDescription: 'Reach Over', CompanyName: 'Reach Over', OriginalFilename: 'Reach Over.exe', InternalName: 'Reach Over', LegalCopyright: '' });
  v.outputToResourceEntries(res.entries); res.outputResource(pe); fs.writeFileSync(exe, Buffer.from(pe.generate()));
};
