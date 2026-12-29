const { mkdtemp, writeFile, unlink, rmdir } = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const targets = new Set(['canvas', 'toolbar', 'review', 'history', 'properties']);
const expiry = 10 * 60 * 1000;

function captureRegion(box, rect, zoom) {
  if (!box || ![box.x,box.y,box.width,box.height].every(Number.isSafeInteger) ||
      box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0) return;
  const local = rect ?? {x:0,y:0,width:box.width,height:box.height};
  const {x,y,width,height} = local;
  if (![x,y,width,height].every(Number.isSafeInteger) || x < 0 || y < 0 || width <= 0 || height <= 0 ||
      x+width > box.width || y+height > box.height) return;

  // capturePage takes device-independent pixels, not native image pixels.
  const left = Math.ceil((box.x+x)*zoom);
  const top = Math.ceil((box.y+y)*zoom);
  const w = Math.floor((box.x+x+width)*zoom)-left;
  const h = Math.floor((box.y+y+height)*zoom)-top;
  if (w <= 0 || h <= 0) return;
  return {x:left,y:top,width:w,height:h};
}

function temporaryImages(profile) {
  const pending = new Map();
  let root, closed = false;
  async function remove(file) {
    const timer = pending.get(file);
    if (!timer) return;
    clearTimeout(timer);
    pending.delete(file);
    await unlink(file).catch(() => {});
  }
  return {
    async save(png) {
      if (closed) return;
      root ??= await mkdtemp(path.join(profile, 'AgentCaptures-'));
      if (closed) {await rmdir(root).catch(() => {}); return;}
      const file = path.join(root, randomUUID() + '.png');
      try {
        await writeFile(file, png, {flag:'wx',mode:0o600});
      } catch(error) {
        await unlink(file).catch(() => {});
        throw error;
      }
      if (closed) {
        await unlink(file).catch(() => {});
        await rmdir(root).catch(() => {});
        return;
      }
      pending.set(file, setTimeout(() => void remove(file), expiry).unref());
      if (pending.size > 8) await remove(pending.keys().next().value);
      return file;
    },
    async close() {
      closed = true;
      await Promise.all([...pending.keys()].map(remove));
      if (root) await rmdir(root).catch(() => {});
    },
  };
}

module.exports = { captureRegion, temporaryImages, targets };
