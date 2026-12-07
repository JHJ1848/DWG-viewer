import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CATEGORY_LABELS,
  detectFileFormat,
  extractNormalizedExtension,
  getFileInputAcceptAttribute,
  getFormatCapabilities,
  getMimeType,
  isDwgCacheFileName,
  isSupportedFileName,
  replaceFileExtension,
  sniffFormatFromMagicBytes,
  SUPPORTED_EXTENSIONS,
} from '../shared/fileFormats.ts';

test('[01_dwg_render Stage1] detectFileFormat classifies all supported office, text, 3D and CAD formats', () => {
  assert.equal(detectFileFormat('总平面图.DWG')?.category, 'cad');
  assert.equal(detectFileFormat('canteen.dwg.cache.gz')?.isCacheArchive, true);
  assert.equal(detectFileFormat('report.pdf')?.category, 'pdf');
  assert.equal(detectFileFormat('spec.docx')?.category, 'word');
  assert.equal(detectFileFormat('bom.xlsx')?.category, 'excel');
  assert.equal(detectFileFormat('bom.csv')?.category, 'excel');
  assert.equal(detectFileFormat('README.md')?.category, 'markdown');
  assert.equal(detectFileFormat('notes.txt')?.category, 'text');
  assert.equal(detectFileFormat('config.json')?.category, 'text');
  assert.equal(detectFileFormat('site.glb')?.category, 'model3d');
  assert.equal(detectFileFormat('building.FBX')?.category, 'model3d');
  assert.equal(detectFileFormat('part.obj')?.category, 'model3d');
  assert.equal(detectFileFormat('mesh.stl')?.category, 'model3d');

  assert.equal(detectFileFormat('archive.exe'), null);
  assert.equal(detectFileFormat('no_extension'), null);
  assert.equal(isSupportedFileName('https://host.local/files/spec.docx?token=1'), true);
  assert.equal(isSupportedFileName('malware.bat'), false);
  assert.equal(isDwgCacheFileName('sample.dwg.cache.gz'), true);
  assert.equal(isDwgCacheFileName('sample.dwg'), false);
});

test('[01_dwg_render Stage1] extractNormalizedExtension prioritizes compound extensions and strips query strings', () => {
  assert.equal(extractNormalizedExtension('C:\\drawings\\a.dwg.cache.gz'), '.dwg.cache.gz');
  assert.equal(extractNormalizedExtension('/api/workspace/file?name=a.dwg'), '.dwg');
  assert.equal(extractNormalizedExtension('docs/sheet.XLSX?v=2#top'), '.xlsx');
  assert.equal(extractNormalizedExtension('plainfile'), '');
});

test('[01_dwg_render Stage1] sniffFormatFromMagicBytes detects PDF, GLB, DWG, GZIP and FBX headers', () => {
  assert.equal(sniffFormatFromMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))?.ext, '.pdf');
  assert.equal(sniffFormatFromMagicBytes(new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00]))?.ext, '.glb');
  assert.equal(sniffFormatFromMagicBytes(new Uint8Array([0x41, 0x43, 0x31, 0x30, 0x33, 0x32]))?.ext, '.dwg');
  assert.equal(sniffFormatFromMagicBytes(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]))?.isCacheArchive, true);

  const fbxHeader = new TextEncoder().encode('Kaydara FBX Binary  ');
  assert.equal(sniffFormatFromMagicBytes(fbxHeader)?.ext, '.fbx');
  assert.equal(detectFileFormat('blob_without_ext', fbxHeader)?.category, 'model3d');
});

test('[01_dwg_render Stage1] capabilities, MIME types and extension helpers stay consistent', () => {
  assert.equal(getMimeType('drawing.dwg'), 'application/acad');
  assert.equal(getMimeType('doc.pdf'), 'application/pdf');
  assert.equal(getMimeType('model.glb'), 'model/gltf-binary');
  assert.equal(getMimeType('unknown.bin'), 'application/octet-stream');

  // FBX is editable in memory but must save/export as open formats instead of overwriting binary FBX
  assert.equal(detectFileFormat('model.fbx')?.canEdit, true);
  assert.equal(detectFileFormat('model.fbx')?.canOverwriteSave, false);
  assert.deepEqual(detectFileFormat('model.fbx')?.exportExtensions, ['.glb', '.gltf', '.obj', '.stl']);

  assert.equal(getFormatCapabilities('cad').canEdit, false);
  assert.equal(getFormatCapabilities('pdf').canOverwriteSave, true);
  assert.equal(getFormatCapabilities('excel').exportExtensions.includes('.xlsx'), true);

  assert.equal(replaceFileExtension('model.fbx', '.glb'), 'model.glb');
  assert.equal(replaceFileExtension('map.dwg.cache.gz', '.dwg'), 'map.dwg');
  assert.ok(SUPPORTED_EXTENSIONS.includes('.docx'));
  assert.ok(getFileInputAcceptAttribute().includes('.pdf'));
  assert.equal(CATEGORY_LABELS.model3d, '3D 模型');
});
