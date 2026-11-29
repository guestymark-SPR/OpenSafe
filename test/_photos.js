'use strict';
// Some window tests use photos from /tmp/okshots/photos (made by test/shoot.js). If they aren't there, small real
// JPEGs are written, so those tests can run on their own instead of failing before the window opens.
const fs = require('fs');
const path = require('path');
const DIR = '/tmp/okshots/photos';
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
fs.mkdirSync(DIR, { recursive: true });
for (let i = 0; i < 8; i++) { const f = path.join(DIR, `p${i}.jpg`); if (!fs.existsSync(f)) fs.writeFileSync(f, TINY_JPEG); }
module.exports = DIR;
