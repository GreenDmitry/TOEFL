// Generates PWA icons from an inline SVG. Run: node scripts/make-icons.mjs
import sharp from "sharp";
import { mkdirSync } from "node:fs";

const svg = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#2f5d8a"/>
  <g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 512})">
    <text x="256" y="300" font-family="Helvetica, Arial, sans-serif" font-size="150" font-weight="700"
          fill="#ffffff" text-anchor="middle" letter-spacing="-4">TOEFL</text>
    <rect x="136" y="340" width="240" height="14" rx="7" fill="#9cc3e8"/>
    <text x="256" y="160" font-family="Helvetica, Arial, sans-serif" font-size="64" font-weight="600"
          fill="#9cc3e8" text-anchor="middle">5.5</text>
  </g>
</svg>`;

mkdirSync("public/icons", { recursive: true });
const out = [
  ["public/icons/icon-192.png", 192, 48],
  ["public/icons/icon-512.png", 512, 48],
  ["public/icons/maskable-512.png", 512, 100], // safe zone padding
  ["public/apple-touch-icon.png", 180, 56],
];
for (const [file, size, pad] of out) {
  await sharp(Buffer.from(svg(pad))).resize(size, size).png().toFile(file);
  console.log("wrote", file);
}
