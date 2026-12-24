import { mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const assetsDir = path.resolve(process.cwd(), 'test/fixtures/assets');
mkdirSync(assetsDir, { recursive: true });

async function generateAssets(): Promise<void> {
  // 1. hero-split.png (1200x500): left half bright sky (#e8f4ff + white cloud),
  //    right half deep midnight slate (#0f172a + subtle navy accents).
  //    Used to test rendered-contrast over a busy hero image.
  const heroSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="500">
    <rect x="0" y="0" width="600" height="500" fill="#e8f4ff"/>
    <ellipse cx="220" cy="180" rx="180" ry="70" fill="#ffffff"/>
    <ellipse cx="380" cy="260" rx="190" ry="80" fill="#f8fafc"/>
    <ellipse cx="140" cy="340" rx="140" ry="60" fill="#dbeafe"/>
    <rect x="600" y="0" width="600" height="500" fill="#0f172a"/>
    <circle cx="900" cy="140" r="90" fill="#1e293b"/>
    <circle cx="760" cy="340" r="120" fill="#172554"/>
    <rect x="0" y="420" width="600" height="80" fill="#bfdbfe"/>
    <rect x="600" y="420" width="600" height="80" fill="#020617"/>
  </svg>`;
  await sharp(Buffer.from(heroSvg))
    .png()
    .toFile(path.join(assetsDir, 'hero-split.png'));

  // 2. avatar.png (200x200): 1:1 square avatar graphic
  const avatarSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
    <rect width="200" height="200" fill="#2563eb"/>
    <circle cx="100" cy="76" r="38" fill="#e0f2fe"/>
    <path d="M36 184 C36 138 164 138 164 184 Z" fill="#bfdbfe"/>
  </svg>`;
  await sharp(Buffer.from(avatarSvg))
    .png()
    .toFile(path.join(assetsDir, 'avatar.png'));

  // 3. portrait.png (300x400): 3:4 portrait graphic
  const portraitSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400">
    <rect width="300" height="400" fill="#1e293b"/>
    <rect x="30" y="30" width="240" height="340" rx="16" fill="#334155"/>
    <circle cx="150" cy="150" r="56" fill="#38bdf8"/>
    <rect x="65" y="240" width="170" height="22" rx="11" fill="#94a3b8"/>
    <rect x="95" y="280" width="110" height="18" rx="9" fill="#64748b"/>
  </svg>`;
  await sharp(Buffer.from(portraitSvg))
    .png()
    .toFile(path.join(assetsDir, 'portrait.png'));

  // 4. banner.png (800x200): 4:1 wide banner graphic
  const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="200">
    <rect width="800" height="200" fill="#0f172a"/>
    <rect x="40" y="40" width="120" height="120" rx="16" fill="#22c55e"/>
    <rect x="200" y="65" width="420" height="28" rx="8" fill="#f8fafc"/>
    <rect x="200" y="110" width="280" height="20" rx="6" fill="#94a3b8"/>
  </svg>`;
  await sharp(Buffer.from(bannerSvg))
    .png()
    .toFile(path.join(assetsDir, 'banner.png'));

  // 5. tracker.png (1x1): transparent pixel
  await sharp({
    create: {
      width: 1,
      height: 1,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .png()
    .toFile(path.join(assetsDir, 'tracker.png'));

  console.log(`Generated deterministic PNG fixture assets in ${assetsDir}`);
}

await generateAssets();
