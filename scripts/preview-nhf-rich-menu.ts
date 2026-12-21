import { copyFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { buildNhfRichMenuDefinition, getNhfRichMenuImagePath } from "../lib/line/rich-menu";

const EVIDENCE_DIRECTORY = "docs/verification/rich-menu-signature-blue";
const PREVIEW_WIDTHS = [430, 390, 360, 320] as const;

function evidenceFile(file: string): string {
    return path.join(EVIDENCE_DIRECTORY, file);
}

async function main(): Promise<void> {
    const outputPath = getNhfRichMenuImagePath();
    const { size, areas } = buildNhfRichMenuDefinition();
    await copyFile(outputPath, evidenceFile("after-2500.png"));

    const previews = await Promise.all(PREVIEW_WIDTHS.map(async (width) => {
        const image = await sharp(outputPath).resize({ width }).png().toBuffer();
        await sharp(image).toFile(evidenceFile(`preview-${width}.png`));
        return image;
    }));

    const overlay = areas.map(({ action, bounds: { x, y, width, height } }) => {
        const [, , destination] = new URL(action.uri).pathname.split("/");
        return `
            <rect x="${x + 4}" y="${y + 4}" width="${width - 8}" height="${height - 8}" fill="none" stroke="#075985" stroke-width="8"/>
            <rect x="${x + 8}" y="${y + height - 99}" width="${width - 16}" height="91" fill="#0f172a"/>
            <text x="${x + 26}" y="${y + height - 63}" fill="#ffffff">${destination?.toUpperCase()}  /${destination}</text>
            <text x="${x + 26}" y="${y + height - 28}" fill="#bae6fd">x=${x}  y=${y}  w=${width}  h=${height}</text>`;
    }).join("");
    await sharp(outputPath).composite([{
        input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" font-family="sans-serif" font-size="28">${overlay}</svg>`),
    }]).png().toFile(evidenceFile("tap-area-overlay.png"));

    const [before, after, alignment] = await Promise.all([
        sharp(evidenceFile("before.png")).resize({ width: 1000 }).png().toBuffer(),
        sharp(outputPath).resize({ width: 1000 }).png().toBuffer(),
        sharp(evidenceFile("tap-area-overlay.png")).resize(1000).png().toBuffer(),
    ]);
    const captions = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1630" font-family="sans-serif" fill="#0f172a">
        <text x="40" y="54" font-size="30" font-weight="bold">NHFapp · Signature Blue</text>
        <text x="40" y="107" font-size="18">Before · committed baseline</text>
        <text x="40" y="486" font-size="18">After · generated PNG</text>
        <text x="40" y="866" font-size="18">Full-height URI actions</text>
        ${PREVIEW_WIDTHS.map((width, index) =>
            `<text x="${index % 2 === 0 ? 40 : 565}" y="${index < 2 ? 1260 : 1450}" font-size="16">${width}px</text>`,
        ).join("")}
    </svg>`);
    await sharp({
        create: { width: 1080, height: 1630, channels: 3, background: "#ffffff" },
    }).composite([
        { input: captions, left: 0, top: 0 },
        { input: before, left: 40, top: 120 },
        { input: after, left: 40, top: 500 },
        { input: alignment, left: 40, top: 880 },
        ...previews.map((input, index) => ({
            input,
            left: index % 2 === 0 ? 40 : 565,
            top: index < 2 ? 1274 : 1464,
        })),
    ]).png().toFile(evidenceFile("contact-sheet.png"));
}

void main();
