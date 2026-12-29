import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { optimizePptxBuffer } from "../app/lib/deck/optimize.js";

const dec = new TextDecoder();

function makeTestPptx() {
  const dupPayload = new Uint8Array(200_000);
  for (let i = 0; i < dupPayload.length; i++) dupPayload[i] = (i * 31) & 0xff;
  const dupCopy = new Uint8Array(dupPayload); // identical bytes
  const orphanMedia = new Uint8Array(120_000).fill(0xab);
  const orphanEmbed = new Uint8Array(40_000).fill(0xcd);
  const smallIcon = new Uint8Array(4_000).fill(0x11);

  const files = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/ppt/media/orphan.png" ContentType="image/png"/>' +
      "</Types>"
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      "</Relationships>"
    ),
    "ppt/presentation.xml": strToU8("<p:presentation>" + "<!-- padding -->".repeat(400) + "</p:presentation>"),
    "ppt/_rels/presentation.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>' +
      "</Relationships>"
    ),
    "ppt/slides/slide1.xml": strToU8("<p:sld/>"),
    "ppt/slides/_rels/slide1.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/icon.png"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com" TargetMode="External"/>' +
      "</Relationships>"
    ),
    "ppt/slides/slide2.xml": strToU8("<p:sld/>"),
    "ppt/slides/_rels/slide2.xml.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image2.png"/>' +
      "</Relationships>"
    ),
    "ppt/media/image1.png": dupPayload,
    "ppt/media/image2.png": dupCopy,
    "ppt/media/icon.png": smallIcon,
    "ppt/media/orphan.png": orphanMedia,
    "ppt/embeddings/unused.bin": orphanEmbed,
  };

  return zipSync(files, { level: 0 });
}

// Test 1: Orphan removal + SHA-256 deduplication + image re-encoding + Content_Types + rels rewrite
{
  const input = makeTestPptx();
  const mockReencode = async (bytes, ext) => {
    // Simulate converting large PNG -> much smaller JPEG
    if (ext === "png" && bytes.byteLength > 150_000) {
      return { bytes: new Uint8Array(25_000).fill(0xff), ext: "jpeg" };
    }
    return null;
  };

  const { bytes, stats } = await optimizePptxBuffer(input, { reencodeImage: mockReencode });
  const out = unzipSync(bytes);

  assert.equal(stats.orphansRemoved, 2, "Should remove orphan media and orphan embedding");
  assert.equal(stats.duplicatesMerged, 1, "Should merge duplicate image2.png into image1.png");
  assert.equal(stats.imagesReencoded, 1, "Should re-encode large image1.png");
  assert.ok(bytes.byteLength < input.byteLength * 0.25, "Optimized PPTX should be dramatically smaller");

  assert.equal(out["ppt/media/orphan.png"], undefined, "Orphan media must be deleted");
  assert.equal(out["ppt/embeddings/unused.bin"], undefined, "Orphan embedding must be deleted");
  assert.equal(out["ppt/media/image2.png"], undefined, "Duplicate image2.png must be deleted");
  assert.equal(out["ppt/media/image1.png"], undefined, "Old image1.png replaced by image1.jpeg");
  assert.ok(out["ppt/media/image1.jpeg"], "Re-encoded image1.jpeg must exist");
  assert.ok(out["ppt/media/icon.png"], "Small icon.png must remain untouched");

  const rels1 = dec.decode(out["ppt/slides/_rels/slide1.xml.rels"]);
  const rels2 = dec.decode(out["ppt/slides/_rels/slide2.xml.rels"]);
  assert.ok(rels1.includes('Target="../media/image1.jpeg"'), "slide1.rels must point to image1.jpeg");
  assert.ok(rels1.includes('Target="../media/icon.png"'), "slide1.rels must preserve icon.png");
  assert.ok(rels1.includes('Target="https://example.com"'), "External hyperlinks must remain intact");
  assert.ok(rels2.includes('Target="../media/image1.jpeg"'), "slide2.rels (deduped alias) must also point to image1.jpeg");

  const ct = dec.decode(out["[Content_Types].xml"]);
  assert.ok(ct.includes('Extension="jpeg"'), "[Content_Types].xml must register jpeg extension");
  assert.ok(!ct.includes("/ppt/media/orphan.png"), "[Content_Types].xml must remove orphan Override");
}

// Test 2: Strictly lossless mode (reencodeImage: null) keeps original PNG while still stripping orphans & deduping
{
  const input = makeTestPptx();
  const { bytes, stats } = await optimizePptxBuffer(input, { reencodeImage: null });
  const out = unzipSync(bytes);

  assert.equal(stats.orphansRemoved, 2);
  assert.equal(stats.duplicatesMerged, 1);
  assert.equal(stats.imagesReencoded, 0);
  assert.ok(out["ppt/media/image1.png"], "Original image1.png kept in lossless mode");
  assert.equal(out["ppt/media/image2.png"], undefined, "Duplicate still removed");
  assert.ok(dec.decode(out["ppt/slides/_rels/slide2.xml.rels"]).includes('Target="../media/image1.png"'));
}

console.log("All PPTX optimizer tests passed.");
