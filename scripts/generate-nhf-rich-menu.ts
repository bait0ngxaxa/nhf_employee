/* eslint-disable no-console -- Development asset generation reports its output path. */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import sharp, { type OverlayOptions, type Sharp } from "sharp";
import { z } from "zod";

import {
    getNhfRichMenuImagePath,
    NHF_RICH_MENU_HEIGHT,
    NHF_RICH_MENU_MAX_BYTES,
    NHF_RICH_MENU_WIDTH,
} from "../lib/line/rich-menu";

const THAI_FONT_FAMILY = "Noto Sans Thai";
const FONT_UNAVAILABLE_MESSAGE =
    "Unable to generate NHFapp Rich Menu: required Thai-capable font is unavailable.";

const ARTWORK_SIZE = 442;
const ARTWORK_TOP = 171;
const LABEL_SIZE = 108;
const LABEL_CENTER_Y = 681;
const LABEL_SIDE_PADDING = 44;
const LABEL_COLOR = "#0f172a"; // --content-primary
// Pango crops to ink bounds. Compensate for marks above and below the common baseline.
const TILES = [
    { source: "stock.svg", label: "เบิกวัสดุ", opticalOffset: 7 },
    { source: "leave.svg", label: "ลางาน", opticalOffset: 14 },
    { source: "routine.svg", label: "งานของฉัน", opticalOffset: 0 },
    { source: "it-ticket.svg", label: "แจ้งปัญหา", opticalOffset: 6 },
] as const;

const TILE_WIDTH = NHF_RICH_MENU_WIDTH / TILES.length;
const FONT_SOURCE = "assets/fonts/NotoSansThai-Variable.ttf";
const artworkSource = (filename: string): string => `public/assets/modules/${filename}`;
const GENERATOR_SOURCE = "scripts/generate-nhf-rich-menu.ts";
const sourcePaths = [FONT_SOURCE, GENERATOR_SOURCE, ...TILES.map(({ source }) => artworkSource(source))].sort();
const manifestPath = (imagePath: string): string => imagePath.replace(/\.png$/, ".manifest.json");
const sha256 = (input: Buffer | string): string => createHash("sha256").update(input).digest("hex");
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const manifestSchema = z.strictObject({
    schemaVersion: z.literal(1),
    sourceFingerprint: digest,
    image: z.strictObject({
        sha256: digest,
        width: z.literal(NHF_RICH_MENU_WIDTH),
        height: z.literal(NHF_RICH_MENU_HEIGHT),
        bytes: z.number().int().positive().max(NHF_RICH_MENU_MAX_BYTES),
        format: z.literal("png"),
    }),
});
type RichMenuManifest = z.infer<typeof manifestSchema>;

function renderText(text: string, fontPath: string, fontSize: number, color = LABEL_COLOR): Sharp {
    return sharp({
        text: {
            text: `<span foreground="${color}" font_weight="700">${text}</span>`,
            font: `${THAI_FONT_FAMILY} ${fontSize}`,
            fontfile: fontPath,
            rgba: true,
        },
    });
}

async function assertThaiFontAvailable(fontPath: string): Promise<void> {
    try {
        await readFile(fontPath);
        await renderText("เลือกบริการ", fontPath, 16).png().toBuffer();
    } catch (cause) {
        throw new Error(FONT_UNAVAILABLE_MESSAGE, { cause });
    }
}

async function readArtwork(sourcePath: string): Promise<Buffer> {
    try {
        return await readFile(sourcePath);
    } catch (cause) {
        throw new Error(`Unable to read Rich Menu artwork: ${sourcePath}`, { cause });
    }
}

async function readInputs(workingDirectory: string): Promise<Map<string, Buffer>> {
    return new Map(await Promise.all(sourcePaths.map(async (source): Promise<[string, Buffer]> => {
        const filename = path.join(workingDirectory, source);
        if (source.startsWith("public/")) return [source, await readArtwork(filename)];
        try {
            return [source, await readFile(filename)];
        } catch (cause) {
            throw new Error(`Unable to read Rich Menu input: ${source}`, { cause });
        }
    })));
}

function fingerprint(inputs: ReadonlyMap<string, Buffer>): string {
    // Git may check out text with CRLF or LF. The font is hashed byte-for-byte.
    const files = [...inputs].map(([source, bytes]) => [
        source, sha256(source === FONT_SOURCE ? bytes : bytes.toString("utf8").replaceAll("\r\n", "\n")),
    ]);
    return sha256(JSON.stringify({
        files, width: NHF_RICH_MENU_WIDTH, height: NHF_RICH_MENU_HEIGHT,
        columns: TILES.length, maxBytes: NHF_RICH_MENU_MAX_BYTES,
    }));
}

function renderBackground(): Buffer {
    const decorations = [1, -1].map((direction) => `
        <g transform="translate(1250 90) scale(${direction} 1)" fill="white">
            <path d="M305 -4 L680 0 L305 4 Z" opacity=".85"/>
            <circle cx="1090" r="11" opacity=".4"/>
            <circle cx="1136" r="11" opacity=".65"/>
            <circle cx="1182" r="11" opacity=".4"/>
        </g>`).join("");
    const buttons = TILES.map((_, index) => `
        <g transform="translate(${index * TILE_WIDTH + 15} 182)">
            <rect y="14" width="${TILE_WIDTH - 30}" height="625" rx="70" fill="#142678" opacity=".32" filter="url(#shadow)"/>
            <rect width="${TILE_WIDTH - 30}" height="625" rx="70" fill="url(#surface)" stroke="white" stroke-width="4"/>
            <ellipse cx="300" cy="383" rx="212" ry="37" fill="url(#contact)"/>
        </g>`).join("");
    // Brand endpoints and content color mirror app/globals.css.
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${NHF_RICH_MENU_WIDTH}" height="${NHF_RICH_MENU_HEIGHT}">
        <defs>
            <linearGradient id="brand">
                <stop stop-color="#0ea5e9"/><stop offset=".52" stop-color="#126bea"/><stop offset="1" stop-color="#4f46e5"/>
            </linearGradient>
            <linearGradient id="surface" x2=".25" y2="1">
                <stop stop-color="white"/><stop offset="1" stop-color="#edf2ff"/>
            </linearGradient>
            <radialGradient id="contact">
                <stop stop-color="#183776" stop-opacity=".25"/><stop offset="1" stop-color="#183776" stop-opacity="0"/>
            </radialGradient>
            <filter id="shadow"><feGaussianBlur stdDeviation="11"/></filter>
        </defs>
        <rect width="100%" height="100%" fill="url(#brand)"/>
        ${decorations}${buttons}
    </svg>`);
}

async function renderTile(
    tile: (typeof TILES)[number],
    inputs: ReadonlyMap<string, Buffer>,
    fontPath: string,
    column: number,
): Promise<OverlayOptions[]> {
    const vector = inputs.get(artworkSource(tile.source));
    if (!vector) throw new Error(`Missing Rich Menu artwork input: ${tile.source}`);
    const artwork = await sharp(vector, { density: 288 })
        .resize(ARTWORK_SIZE, ARTWORK_SIZE, { fit: "contain", background: "#00000000" })
        .png()
        .toBuffer();
    const label = await renderText(tile.label, fontPath, LABEL_SIZE)
        .png()
        .toBuffer({ resolveWithObject: true });
    const labelTop = Math.round(LABEL_CENTER_Y + tile.opticalOffset - label.info.height / 2);

    if (
        ARTWORK_SIZE > TILE_WIDTH
        || label.info.width > TILE_WIDTH - 2 * LABEL_SIDE_PADDING
        || labelTop <= ARTWORK_TOP + ARTWORK_SIZE
        || labelTop + label.info.height > NHF_RICH_MENU_HEIGHT
    ) {
        throw new Error(`Rich Menu artwork or label exceeds its tile: ${tile.source}`);
    }

    const [artworkStats, labelStats] = await Promise.all([
        sharp(artwork).stats(),
        sharp(label.data).stats(),
    ]);
    if (!artworkStats.channels[3]?.max || !labelStats.channels[3]?.max) {
        throw new Error(`Rich Menu artwork or label is empty: ${tile.source}`);
    }

    const left = column + Math.floor((TILE_WIDTH - ARTWORK_SIZE) / 2);
    const shadow = await sharp(artwork)
        .linear([0, 0, 0, 0.22], [19, 43, 100, 0])
        .blur(13).png().toBuffer();
    // Clip the soft upper-left reflection to the original SVG silhouette.
    const light = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ARTWORK_SIZE}" height="${ARTWORK_SIZE}">
        <radialGradient id="light" cx=".25" cy=".05" r=".48">
            <stop stop-color="white" stop-opacity=".38"/><stop offset="1" stop-color="white" stop-opacity="0"/>
        </radialGradient>
        <rect width="100%" height="100%" fill="url(#light)"/>
    </svg>`)).composite([{ input: artwork, blend: "dest-in" }]).png().toBuffer();
    return [
        { input: shadow, left: left + 6, top: ARTWORK_TOP + 17 },
        { input: artwork, left, top: ARTWORK_TOP },
        { input: light, left, top: ARTWORK_TOP },
        { input: label.data, left: column + Math.round((TILE_WIDTH - label.info.width) / 2), top: labelTop },
    ];
}

async function inspectImage(image: Buffer): Promise<RichMenuManifest["image"]> {
    if (image.length > NHF_RICH_MENU_MAX_BYTES) throw new Error("Generated Rich Menu exceeds the 1 MB limit");
    const decoded = sharp(image, { failOn: "warning" });
    const { width, height, format } = await decoded.metadata();
    if (format !== "png") throw new Error("Generated Rich Menu must be a PNG");
    if (width !== NHF_RICH_MENU_WIDTH || height !== NHF_RICH_MENU_HEIGHT) {
        throw new Error(`Generated Rich Menu must be ${NHF_RICH_MENU_WIDTH}x${NHF_RICH_MENU_HEIGHT}px`);
    }
    if (!(await decoded.stats()).isOpaque) throw new Error("Generated Rich Menu must be an opaque PNG");
    return { sha256: sha256(image), width, height, bytes: image.length, format };
}

export async function publishNhfRichMenuImage(image: Buffer, outputPath: string, sourceFingerprint: string): Promise<void> {
    const manifest = manifestSchema.parse({ schemaVersion: 1, sourceFingerprint, image: await inspectImage(image) });
    const outputDirectory = path.dirname(outputPath);
    await mkdir(outputDirectory, { recursive: true });
    const stagingDirectory = await mkdtemp(path.join(outputDirectory, ".rich-menu-"));
    try {
        const stagedImage = path.join(stagingDirectory, "menu.png");
        const stagedManifest = path.join(stagingDirectory, "manifest.json");
        await writeFile(stagedImage, image);
        await writeFile(stagedManifest, JSON.stringify(manifest, null, 4) + "\n");
        // Each rename is atomic. If publication stops between them, verification rejects the pair.
        await rename(stagedImage, outputPath);
        await rename(stagedManifest, manifestPath(outputPath));
    } finally {
        await rm(stagingDirectory, { recursive: true, force: true });
    }
}

export async function verifyNhfRichMenuAsset(workingDirectory = process.cwd()): Promise<RichMenuManifest["image"]> {
    const outputPath = getNhfRichMenuImagePath(workingDirectory);
    const current = fingerprint(await readInputs(workingDirectory));
    const json: unknown = JSON.parse(await readFile(manifestPath(outputPath), "utf8"));
    const manifest = manifestSchema.safeParse(json);
    if (!manifest.success) throw new Error("Rich Menu manifest does not match its schema");
    if (current !== manifest.data.sourceFingerprint) throw new Error("Rich Menu generation inputs changed");
    const image = await inspectImage(await readFile(outputPath));
    if (image.sha256 !== manifest.data.image.sha256 || image.bytes !== manifest.data.image.bytes) {
        throw new Error("Rich Menu PNG does not match the generated manifest");
    }
    return image;
}

export async function generateNhfRichMenuAsset(workingDirectory = process.cwd()): Promise<void> {
    const outputPath = getNhfRichMenuImagePath(workingDirectory);
    const fontPath = path.join(workingDirectory, FONT_SOURCE);
    await assertThaiFontAvailable(fontPath);
    const inputs = await readInputs(workingDirectory);
    const sourceFingerprint = fingerprint(inputs);

    const title = await renderText("NHFapp", fontPath, 132, "#ffffff").png().toBuffer({ resolveWithObject: true });
    const tiles = await Promise.all(TILES.map((tile, index) =>
        renderTile(tile, inputs, fontPath, index * TILE_WIDTH),
    ));
    const image = await sharp(renderBackground()).composite([
        {
            input: title.data,
            left: Math.round((NHF_RICH_MENU_WIDTH - title.info.width) / 2),
            top: Math.round(90 - title.info.height / 2),
        },
        ...tiles.flat(),
    ]).png({ compressionLevel: 9 }).toBuffer();

    if (sourceFingerprint !== fingerprint(await readInputs(workingDirectory))) {
        throw new Error("Rich Menu generation inputs changed during rendering. Run generation again.");
    }
    await publishNhfRichMenuImage(image, outputPath, sourceFingerprint);
    console.log(`Generated ${outputPath} (${image.length} bytes)`);
}

const scriptPath = process.argv[1];
if (scriptPath && import.meta.url === pathToFileURL(path.resolve(scriptPath)).href) {
    const verify = process.argv.includes("--verify");
    const operation = verify
        ? verifyNhfRichMenuAsset().then(({ width, height, bytes }) => {
            console.log(`Verified Rich Menu PNG (${width}x${height}, ${bytes} bytes) and source freshness.`);
        })
        : generateNhfRichMenuAsset();
    void operation.catch((error: unknown) => {
        console.error(
            error instanceof Error ? error.message : "Rich Menu asset generation failed",
        );
        if (verify) console.error("Restore the missing inputs or run npm run line:richmenu:asset and review the generated PNG and manifest.");
        process.exitCode = 1;
    });
}
