// Builds the app icons from build/super-logo.jpg (Super's grainy blue cog).
// Windows/Linux get a rounded tile; macOS (icon.png → .icns) uses the same rounded tile.
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import { writeFileSync } from 'node:fs';

const SIZE = 1024;
const R = Math.round(SIZE * 0.225);
const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect x="0" y="0" width="${SIZE}" height="${SIZE}" rx="${R}" fill="#fff"/></svg>`);
const art = await sharp('build/super-logo.jpg').resize(SIZE, SIZE).png().toBuffer();
const icon = await sharp(art).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
writeFileSync('build/icon.png', icon);
writeFileSync('public/icon.png', await sharp(icon).resize(256, 256).png().toBuffer());
writeFileSync('public/logo.png', await sharp(icon).resize(512, 512).png().toBuffer());

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map((s) => sharp(icon).resize(s, s, { kernel: s <= 32 ? 'lanczos3' : 'lanczos3' }).png().toBuffer()));
writeFileSync('build/icon.ico', await pngToIco(pngs));
console.log('icons written: build/icon.png, build/icon.ico, public/icon.png, public/logo.png');
