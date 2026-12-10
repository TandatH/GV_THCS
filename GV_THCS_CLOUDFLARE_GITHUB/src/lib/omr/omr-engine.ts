import jsQR from "jsqr";

import { decodeOmrQrPayload, type OmrQrPayload } from "./sheet-generator";
import { getSheetLayoutGeometry } from "./templates";
import {
  ANSWER_CHOICES,
  type AnswerChoice,
  type DigitBubbleGeometry,
  type OmrTemplateId,
  type QuestionScanDetail,
} from "./types";

export type Point2D = { x: number; y: number };

export type QuadCorners = {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
  ml?: Point2D;
  mr?: Point2D;
};

export type AlignmentStatus =
  | "searching"
  | "too_small"
  | "clipped"
  | "tilted"
  | "ready";

export type FiducialDetectionResult = {
  found: boolean;
  isStraight: boolean;
  alignmentStatus: AlignmentStatus;
  alignmentMessage: string;
  anchorCount: 0 | 4 | 6;
  corners: QuadCorners | null;
  candidateCount: number;
  width: number;
  height: number;
};

export type OmrScanOutput = {
  success: boolean;
  error?: string;
  usedFallbackFrame?: boolean;
  anchorCount: 0 | 4 | 6;
  detectedQr: OmrQrPayload | null;
  detectedSbd: string; // e.g., "0125" (empty if blank)
  detectedExamCode: string; // e.g., "101" (empty if blank)
  corners: QuadCorners | null;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  multipleCount: number;
  totalQuestions: number;
  details: QuestionScanDetail[];
  annotatedImageDataUrl: string;
};

/**
 * Fast 4-corner black square fiducial detector.
 * Works on live video frames (for real-time alignment overlay) and still images.
 */
export function detectFiducialCorners(
  source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
): FiducialDetectionResult {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "searching",
      alignmentMessage: "Chưa thấy đủ 4 góc định vị phiếu",
      anchorCount: 0,
      corners: null,
      candidateCount: 0,
      width: 0,
      height: 0,
    };
  }

  // Downscale to max 720px on longest side for fast, consistent detection
  const maxDim = 720;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "searching",
      alignmentMessage: "Chưa thấy đủ 4 góc định vị phiếu",
      anchorCount: 0,
      corners: null,
      candidateCount: 0,
      width: srcW,
      height: srcH,
    };
  }
  ctx.drawImage(source, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // 1. Grayscale + Integral Image
  const gray = new Uint8Array(w * h);
  const integral = new Float64Array((w + 1) * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const intOff = (y + 1) * (w + 1);
    const prevIntOff = y * (w + 1);
    for (let x = 0; x < w; x++) {
      const idx = (rowOff + x) * 4;
      const g = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
      gray[rowOff + x] = g;
      rowSum += g;
      integral[intOff + x + 1] = integral[prevIntOff + x + 1] + rowSum;
    }
  }

  // 2. Adaptive binarization (Bradley-Roth local mean)
  const binary = new Uint8Array(w * h);
  const halfWin = Math.max(12, Math.round(Math.min(w, h) * 0.055));

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - halfWin);
    const y2 = Math.min(h - 1, y + halfWin);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - halfWin);
      const x2 = Math.min(w - 1, x + halfWin);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);
      const sum =
        integral[(y2 + 1) * (w + 1) + (x2 + 1)] -
        integral[y1 * (w + 1) + (x2 + 1)] -
        integral[(y2 + 1) * (w + 1) + x1] +
        integral[y1 * (w + 1) + x1];
      const localMean = sum / area;
      const g = gray[rowOff + x];
      if (g < localMean * 0.72 && g < 155) {
        binary[rowOff + x] = 1;
      }
    }
  }

  // 3. Connected-component analysis (BFS flood-fill) to find solid black square markers
  const visited = new Uint8Array(w * h);
  const minSide = Math.max(7, Math.round(Math.min(w, h) * 0.016));
  const maxSide = Math.round(Math.min(w, h) * 0.13);

  type Candidate = {
    cx: number;
    cy: number;
    bw: number;
    bh: number;
    area: number;
    fillRatio: number;
    score: number;
  };

  const candidates: Candidate[] = [];
  const queue = new Int32Array(w * h);

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const startIdx = y * w + x;
      if (binary[startIdx] !== 1 || visited[startIdx] !== 0) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;
      let count = 0;

      while (head < tail) {
        const curr = queue[head++];
        const cx = curr % w;
        const cy = (curr - cx) / w;
        count++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-neighbors
        if (cx > 0 && binary[curr - 1] === 1 && visited[curr - 1] === 0) {
          visited[curr - 1] = 1;
          queue[tail++] = curr - 1;
        }
        if (cx < w - 1 && binary[curr + 1] === 1 && visited[curr + 1] === 0) {
          visited[curr + 1] = 1;
          queue[tail++] = curr + 1;
        }
        if (cy > 0 && binary[curr - w] === 1 && visited[curr - w] === 0) {
          visited[curr - w] = 1;
          queue[tail++] = curr - w;
        }
        if (cy < h - 1 && binary[curr + w] === 1 && visited[curr + w] === 0) {
          visited[curr + w] = 1;
          queue[tail++] = curr + w;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minSide || bh < minSide || bw > maxSide || bh > maxSide) continue;

      const aspect = bw / bh;
      if (aspect < 0.62 || aspect > 1.62) continue;

      const fillRatio = count / (bw * bh);
      // Solid squares have fillRatio ~0.78..1.0 (circles are ~0.785, letters are <0.55)
      if (fillRatio < 0.68) continue;

      // Check bright quiet zone around the marker (distinguishes fiducials from dark desk edges)
      const pad = Math.max(3, Math.round(Math.min(bw, bh) * 0.35));
      const rx1 = Math.max(0, minX - pad);
      const rx2 = Math.min(w - 1, maxX + pad);
      const ry1 = Math.max(0, minY - pad);
      const ry2 = Math.min(h - 1, maxY + pad);

      let ringBright = 0;
      let ringTotal = 0;
      for (let rx = rx1; rx <= rx2; rx += 2) {
        if (gray[ry1 * w + rx] > 135) ringBright++;
        if (gray[ry2 * w + rx] > 135) ringBright++;
        ringTotal += 2;
      }
      for (let ry = ry1; ry <= ry2; ry += 2) {
        if (gray[ry * w + rx1] > 135) ringBright++;
        if (gray[ry * w + rx2] > 135) ringBright++;
        ringTotal += 2;
      }
      const ringRatio = ringTotal > 0 ? ringBright / ringTotal : 0;
      if (ringRatio < 0.55) continue;

      // Prefer squareness (fillRatio close to 1.0, aspect close to 1.0)
      // Filled answer bubbles are circles (fillRatio ~0.76) and smaller than fiducials
      const squareScore = fillRatio * (1 - Math.abs(1 - aspect) * 0.5) * ringRatio;

      candidates.push({
        cx: sumX / count,
        cy: sumY / count,
        bw,
        bh,
        area: count,
        fillRatio,
        score: squareScore,
      });
    }
  }

  if (candidates.length < 4) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "searching",
      alignmentMessage: "Đưa đầy đủ 4 góc ô vuông đen của phiếu vào khung hình",
      anchorCount: 0,
      corners: null,
      candidateCount: candidates.length,
      width: srcW,
      height: srcH,
    };
  }

  // Filter out candidates that are much smaller than the largest solid squares
  const sortedByArea = [...candidates].sort((a, b) => b.area - a.area);
  const topCandidates = sortedByArea.slice(0, Math.min(20, sortedByArea.length));

  // Pick extremes in 4 corner directions (TL, TR, BR, BL)
  let tl = topCandidates[0];
  let tr = topCandidates[0];
  let br = topCandidates[0];
  let bl = topCandidates[0];

  for (const c of topCandidates) {
    if (c.cx + c.cy < tl.cx + tl.cy) tl = c;
    if (c.cx - c.cy > tr.cx - tr.cy) tr = c;
    if (c.cx + c.cy > br.cx + br.cy) br = c;
    if (c.cy - c.cx > bl.cy - bl.cx) bl = c;
  }

  const uniqueIds = new Set([
    `${tl.cx.toFixed(1)},${tl.cy.toFixed(1)}`,
    `${tr.cx.toFixed(1)},${tr.cy.toFixed(1)}`,
    `${br.cx.toFixed(1)},${br.cy.toFixed(1)}`,
    `${bl.cx.toFixed(1)},${bl.cy.toFixed(1)}`,
  ]);
  if (uniqueIds.size < 4) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "searching",
      alignmentMessage: "Chưa thấy đủ 4 góc định vị phiếu",
      anchorCount: 0,
      corners: null,
      candidateCount: candidates.length,
      width: srcW,
      height: srcH,
    };
  }

  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);

  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;

  if (avgW < w * 0.25 || avgH < h * 0.25) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "too_small",
      alignmentMessage: "Đưa camera lại gần phiếu hơn để đọc rõ các ô tô",
      anchorCount: 0,
      corners: null,
      candidateCount: candidates.length,
      width: srcW,
      height: srcH,
    };
  }

  const wRatio = Math.min(topW, botW) / Math.max(topW, botW);
  const hRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  if (wRatio < 0.65 || hRatio < 0.65) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "tilted",
      alignmentMessage: "Phiếu đang bị nghiêng nhiều — giữ máy thẳng song song mặt bàn",
      anchorCount: 0,
      corners: null,
      candidateCount: candidates.length,
      width: srcW,
      height: srcH,
    };
  }

  const quadAspect = avgW / avgH;
  if (quadAspect < 0.45 || quadAspect > 1.45) {
    return {
      found: false,
      isStraight: false,
      alignmentStatus: "tilted",
      alignmentMessage: "Khung phiếu chưa vuông góc — căn lại 4 góc cho thẳng",
      anchorCount: 0,
      corners: null,
      candidateCount: candidates.length,
      width: srcW,
      height: srcH,
    };
  }

  // Strict straightness & completeness verification (for auto-capture gating)
  const marginX = w * 0.015;
  const marginY = h * 0.015;
  const isClipped = [tl, tr, br, bl].some(
    (pt) => pt.cx < marginX || pt.cx > w - marginX || pt.cy < marginY || pt.cy > h - marginY,
  );
  const isTooSmall = avgW < w * 0.36 || avgH < h * 0.42;

  // Check horizontal & vertical edge straightness (<= 8.5% slope ≈ 4.8 degrees)
  const topSlope = Math.abs(tr.cy - tl.cy) / Math.max(topW, 1);
  const botSlope = Math.abs(br.cy - bl.cy) / Math.max(botW, 1);
  const leftSlope = Math.abs(bl.cx - tl.cx) / Math.max(leftH, 1);
  const rightSlope = Math.abs(br.cx - tr.cx) / Math.max(rightH, 1);

  const isRectangular =
    wRatio >= 0.87 &&
    hRatio >= 0.87 &&
    topSlope <= 0.09 &&
    botSlope <= 0.09 &&
    leftSlope <= 0.09 &&
    rightSlope <= 0.09 &&
    quadAspect >= 0.64 &&
    quadAspect <= 0.98;

  let alignmentStatus: AlignmentStatus = "ready";
  let alignmentMessage = "4 góc đã thẳng & rõ — đang kiểm tra đủ thông tin...";

  if (isClipped) {
    alignmentStatus = "clipped";
    alignmentMessage = "Góc phiếu sát mép màn hình — lùi nhẹ camera để lấy trọn 4 góc";
  } else if (isTooSmall) {
    alignmentStatus = "too_small";
    alignmentMessage = "Phiếu hơi xa — đưa camera lại gần để đọc rõ SBD & đáp án";
  } else if (!isRectangular) {
    alignmentStatus = "tilted";
    alignmentMessage = "Căn thẳng 4 góc song song với khung hình (đang hơi nghiêng/lệch)";
  }

  // Try to locate the 2 middle anchors (ML & MR) near dividerY = 0.375 along the left & right edges
  const expectedMl = {
    cx: tl.cx + (bl.cx - tl.cx) * 0.375,
    cy: tl.cy + (bl.cy - tl.cy) * 0.375,
  };
  const expectedMr = {
    cx: tr.cx + (br.cx - tr.cx) * 0.375,
    cy: tr.cy + (br.cy - tr.cy) * 0.375,
  };
  const midTolerance = Math.max(20, avgH * 0.14);

  const remaining = topCandidates.filter(
    (c) => c !== tl && c !== tr && c !== br && c !== bl,
  );

  let ml: Candidate | null = null;
  let bestMlDist = midTolerance;
  let mr: Candidate | null = null;
  let bestMrDist = midTolerance;

  for (const c of remaining) {
    const dMl = dist(c, expectedMl);
    if (dMl < bestMlDist) {
      bestMlDist = dMl;
      ml = c;
    }
    const dMr = dist(c, expectedMr);
    if (dMr < bestMrDist) {
      bestMrDist = dMr;
      mr = c;
    }
  }

  const hasMiddleAnchors = Boolean(ml && mr && ml !== mr);

  // Map back to original source image coordinates
  const invScale = 1 / scale;
  return {
    found: true,
    isStraight: alignmentStatus === "ready",
    alignmentStatus,
    alignmentMessage,
    anchorCount: hasMiddleAnchors ? 6 : 4,
    corners: {
      tl: { x: tl.cx * invScale, y: tl.cy * invScale },
      tr: { x: tr.cx * invScale, y: tr.cy * invScale },
      br: { x: br.cx * invScale, y: br.cy * invScale },
      bl: { x: bl.cx * invScale, y: bl.cy * invScale },
      ...(hasMiddleAnchors && ml && mr
        ? {
            ml: { x: ml.cx * invScale, y: ml.cy * invScale },
            mr: { x: mr.cx * invScale, y: mr.cy * invScale },
          }
        : {}),
    },
    candidateCount: candidates.length,
    width: srcW,
    height: srcH,
  };
}

function dist(a: { cx: number; cy: number }, b: { cx: number; cy: number }): number {
  return Math.hypot(a.cx - b.cx, a.cy - b.cy);
}

/**
 * Computes a 3x3 homography matrix mapping dst points -> src points
 * so we can inverse-warp every destination pixel cleanly.
 */
function computeHomography(dst: [Point2D, Point2D, Point2D, Point2D], src: [Point2D, Point2D, Point2D, Point2D]): number[] {
  const A: number[][] = [];
  const B: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;

    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    B.push(u);

    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    B.push(v);
  }

  const h = solveLinearSystem(A, B);
  return [...h, 1];
}

function solveLinearSystem(A: number[][], B: number[]): number[] {
  const n = B.length;
  const M = A.map((row, i) => [...row, B[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) {
        maxRow = row;
      }
    }
    const tmp = M[col];
    M[col] = M[maxRow];
    M[maxRow] = tmp;

    const pivot = M[col][col] || 1e-12;
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Warps the region defined by `corners` in `srcCanvas` into a flat canonical canvas.
 * When 6 anchors (TL, TR, MR, BR, BL, ML) are present, computes TWO independent homographies
 * (top zone for SBD/Mã đề, bottom zone for Answer Grid) to eliminate mid-sheet bend/fold drift.
 */
function warpPerspective(
  srcCanvas: HTMLCanvasElement,
  corners: QuadCorners,
  outW: number,
  outH: number,
  dividerY = 0.375,
): HTMLCanvasElement {
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx) throw new Error("Không đọc được dữ liệu ảnh nguồn.");

  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!outCtx) throw new Error("Không khởi tạo được canvas chuẩn hóa.");

  const outImg = outCtx.createImageData(outW, outH);
  const outData = outImg.data;

  const useDualZone = Boolean(corners.ml && corners.mr);
  const splitY = Math.round(outH * dividerY);

  const HTop = useDualZone && corners.ml && corners.mr
    ? computeHomography(
        [
          { x: 0, y: 0 },
          { x: outW - 1, y: 0 },
          { x: outW - 1, y: splitY },
          { x: 0, y: splitY },
        ],
        [corners.tl, corners.tr, corners.mr, corners.ml],
      )
    : computeHomography(
        [
          { x: 0, y: 0 },
          { x: outW - 1, y: 0 },
          { x: outW - 1, y: outH - 1 },
          { x: 0, y: outH - 1 },
        ],
        [corners.tl, corners.tr, corners.br, corners.bl],
      );

  const HBot = useDualZone && corners.ml && corners.mr
    ? computeHomography(
        [
          { x: 0, y: splitY },
          { x: outW - 1, y: splitY },
          { x: outW - 1, y: outH - 1 },
          { x: 0, y: outH - 1 },
        ],
        [corners.ml, corners.mr, corners.br, corners.bl],
      )
    : HTop;

  for (let y = 0; y < outH; y++) {
    const H = useDualZone && y >= splitY ? HBot : HTop;
    for (let x = 0; x < outW; x++) {
      const denom = H[6] * x + H[7] * y + H[8];
      const sx = (H[0] * x + H[1] * y + H[2]) / denom;
      const sy = (H[3] * x + H[4] * y + H[5]) / denom;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const outIdx = (y * outW + x) * 4;

      if (x0 >= 0 && x0 < srcW - 1 && y0 >= 0 && y0 < srcH - 1) {
        const dx = sx - x0;
        const dy = sy - y0;
        const w00 = (1 - dx) * (1 - dy);
        const w10 = dx * (1 - dy);
        const w01 = (1 - dx) * dy;
        const w11 = dx * dy;

        const i00 = (y0 * srcW + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + srcW * 4;
        const i11 = i01 + 4;

        outData[outIdx] =
          srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
        outData[outIdx + 1] =
          srcData[i00 + 1] * w00 +
          srcData[i10 + 1] * w10 +
          srcData[i01 + 1] * w01 +
          srcData[i11 + 1] * w11;
        outData[outIdx + 2] =
          srcData[i00 + 2] * w00 +
          srcData[i10 + 2] * w10 +
          srcData[i01 + 2] * w01 +
          srcData[i11 + 2] * w11;
        outData[outIdx + 3] = 255;
      } else {
        outData[outIdx] = 255;
        outData[outIdx + 1] = 255;
        outData[outIdx + 2] = 255;
        outData[outIdx + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Tries to detect our OMR QR code on the full source image (usually top-right corner).
 */
export function detectSheetQrCode(canvas: HTMLCanvasElement): OmrQrPayload | null {
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    // Downscale if huge so jsQR runs fast
    const maxW = 1000;
    const scale = Math.min(1, maxW / Math.max(canvas.width, canvas.height));
    const w = Math.round(canvas.width * scale);
    const h = Math.round(canvas.height * scale);

    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const tCtx = tmp.getContext("2d", { willReadFrequently: true });
    if (!tCtx) return null;
    tCtx.drawImage(canvas, 0, 0, w, h);
    const img = tCtx.getImageData(0, 0, w, h);
    const qr = jsQR(img.data, w, h, { inversionAttempts: "dontInvert" });
    if (qr?.data) {
      return decodeOmrQrPayload(qr.data);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Full OMR scanning & grading pipeline for a captured camera frame or uploaded image.
 */
export function scanAndGradeSheet(params: {
  source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement;
  templateId: OmrTemplateId;
  answerKey: Record<number, AnswerChoice>;
  maxScore?: number;
  sensitivity?: number; // 0.1 (strict) .. 0.9 (sensitive), default 0.5
  manualCorners?: QuadCorners | null;
}): OmrScanOutput {
  const {
    source,
    templateId,
    answerKey,
    maxScore = 10,
    sensitivity = 0.5,
    manualCorners = null,
  } = params;

  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  if (!srcW || !srcH) {
    return {
      success: false,
      error: "Không có dữ liệu hình ảnh từ camera hoặc tệp tải lên.",
      anchorCount: 0,
      detectedQr: null,
      detectedSbd: "",
      detectedExamCode: "",
      corners: null,
      score: 0,
      maxScore,
      correctCount: 0,
      wrongCount: 0,
      blankCount: 0,
      multipleCount: 0,
      totalQuestions: 0,
      details: [],
      annotatedImageDataUrl: "",
    };
  }

  // Copy source onto a working canvas
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!srcCtx) {
    return {
      success: false,
      error: "Không thể xử lý ảnh trên trình duyệt này.",
      anchorCount: 0,
      detectedQr: null,
      detectedSbd: "",
      detectedExamCode: "",
      corners: null,
      score: 0,
      maxScore,
      correctCount: 0,
      wrongCount: 0,
      blankCount: 0,
      multipleCount: 0,
      totalQuestions: 0,
      details: [],
      annotatedImageDataUrl: "",
    };
  }
  srcCtx.drawImage(source, 0, 0, srcW, srcH);

  // 1. Optional QR code detection (auto-detect exam code)
  const detectedQr = detectSheetQrCode(srcCanvas);

  // 2. Detect 6 anchors (4 corners + 2 middle anchors) or fallback to 4 corners
  const geom = getSheetLayoutGeometry(templateId);
  let corners: QuadCorners | null = manualCorners;
  let usedFallbackFrame = false;
  let anchorCount: 0 | 4 | 6 = manualCorners ? (manualCorners.ml && manualCorners.mr ? 6 : 4) : 0;

  if (!corners) {
    const det = detectFiducialCorners(srcCanvas);
    if (det.found && det.corners) {
      corners = det.corners;
      anchorCount = det.anchorCount;
    } else {
      usedFallbackFrame = true;
      anchorCount = 0;
      const aspect = geom.frameWidth / geom.frameHeight;
      const frameH = srcH * 0.78;
      const frameW = Math.min(srcW * 0.86, frameH * aspect);
      const actualH = frameW / aspect;
      const left = (srcW - frameW) / 2;
      const top = (srcH - actualH) / 2;
      corners = {
        tl: { x: left, y: top },
        tr: { x: left + frameW, y: top },
        br: { x: left + frameW, y: top + actualH },
        bl: { x: left, y: top + actualH },
      };
    }
  }

  // 3. Perspective warp (dual-zone when 6 anchors found, single-zone for 4 corners)
  const warpW = 860;
  const warpH = Math.round((warpW * geom.frameHeight) / geom.frameWidth);
  const warpedCanvas = warpPerspective(srcCanvas, corners, warpW, warpH, geom.dividerY);
  const warpedCtx = warpedCanvas.getContext("2d", { willReadFrequently: true });
  if (!warpedCtx) {
    return {
      success: false,
      error: "Không thể chuẩn hóa khung ảnh phiếu trắc nghiệm.",
      anchorCount,
      detectedQr,
      detectedSbd: "",
      detectedExamCode: "",
      corners,
      score: 0,
      maxScore,
      correctCount: 0,
      wrongCount: 0,
      blankCount: 0,
      multipleCount: 0,
      totalQuestions: geom.template.questionCount,
      details: [],
      annotatedImageDataUrl: "",
    };
  }

  const warpedImg = warpedCtx.getImageData(0, 0, warpW, warpH);
  const pixels = warpedImg.data;

  // Build grayscale lookup for fast bubble sampling
  const gray = new Uint8Array(warpW * warpH);
  for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
    gray[p] = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
  }

  // 4. Sample SBD (4 digits) and Exam Code (3 digits) bubble grids
  const baseThreshold = Math.max(0.14, Math.min(0.45, 0.37 - sensitivity * 0.24));

  const detectedSbd = readDigitGrid(
    gray,
    warpW,
    warpH,
    geom.sbdDigits,
    geom.sbdBubbles,
    baseThreshold,
    warpedCtx,
    "#0891b2",
    "rgba(8, 145, 178, 0.22)",
  );

  const detectedExamCode = readDigitGrid(
    gray,
    warpW,
    warpH,
    geom.examCodeDigits,
    geom.examCodeBubbles,
    baseThreshold,
    warpedCtx,
    "#4f46e5",
    "rgba(79, 70, 229, 0.22)",
  );

  // 5. Sample every answer bubble (1..N, A..D)

  const details: QuestionScanDetail[] = [];
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let multipleCount = 0;

  for (let q = 1; q <= geom.template.questionCount; q++) {
    const qBubbles = geom.bubbles.filter((b) => b.question === q);
    const scores: Record<AnswerChoice, number> = { A: 0, B: 0, C: 0, D: 0 };

    // First estimate local paper brightness around this question's row
    const firstB = qBubbles[0];
    const rowY = Math.round(firstB.cy * warpH);
    const rPx = firstB.r * warpW;

    let paperSum = 0;
    let paperCount = 0;
    // Sample white margin slightly above and below the row between bubbles
    for (const b of qBubbles) {
      const bx = Math.round(b.cx * warpW);
      const sampleYs = [
        Math.max(2, Math.round(rowY - rPx * 1.45)),
        Math.min(warpH - 3, Math.round(rowY + rPx * 1.45)),
      ];
      for (const sy of sampleYs) {
        for (let dx = -3; dx <= 3; dx += 2) {
          const sx = Math.max(0, Math.min(warpW - 1, bx + dx));
          const val = gray[sy * warpW + sx];
          if (val > 110) {
            paperSum += val;
            paperCount++;
          }
        }
      }
    }
    const localPaper = paperCount > 0 ? paperSum / paperCount : 235;

    // Sample inside each bubble (inner radius = 0.68 * r to skip the printed ring border)
    const innerR = Math.max(4, rPx * 0.68);
    const innerR2 = innerR * innerR;

    for (const b of qBubbles) {
      const cx = b.cx * warpW;
      const cy = b.cy * warpH;
      const xMin = Math.max(0, Math.floor(cx - innerR));
      const xMax = Math.min(warpW - 1, Math.ceil(cx + innerR));
      const yMin = Math.max(0, Math.floor(cy - innerR));
      const yMax = Math.min(warpH - 1, Math.ceil(cy + innerR));

      let sumLuma = 0;
      let darkCount = 0;
      let total = 0;
      const darkCutoff = localPaper * 0.72;

      for (let py = yMin; py <= yMax; py++) {
        const dy = py - cy;
        for (let px = xMin; px <= xMax; px++) {
          const dx = px - cx;
          if (dx * dx + dy * dy <= innerR2) {
            const val = gray[py * warpW + px];
            sumLuma += val;
            if (val < darkCutoff) darkCount++;
            total++;
          }
        }
      }

      if (total > 0) {
        const meanLuma = sumLuma / total;
        const contrastScore = Math.max(0, Math.min(1, (localPaper - meanLuma) / Math.max(localPaper, 80)));
        const darkRatio = darkCount / total;
        // Blend contrast and dark-pixel ratio for high resilience to lighting
        scores[b.choice] = Number((contrastScore * 0.55 + darkRatio * 0.45).toFixed(3));
      }
    }

    // Determine marked choices
    const vals = ANSWER_CHOICES.map((c) => scores[c]);
    const minScore = Math.min(...vals);
    const maxChoiceScore = Math.max(...vals);

    const marked: AnswerChoice[] = [];
    for (const choice of ANSWER_CHOICES) {
      const s = scores[choice];
      // Must exceed both absolute threshold and rise noticeably above the lightest bubble in the row
      if (s >= baseThreshold && s - minScore >= 0.11) {
        marked.push(choice);
      }
    }

    // If 2 choices triggered but one is overwhelmingly darker (e.g. student erased one imperfectly)
    let finalMarked = marked;
    if (marked.length > 1) {
      const sorted = [...marked].sort((a, b) => scores[b] - scores[a]);
      if (scores[sorted[0]] > scores[sorted[1]] * 1.65 && scores[sorted[1]] < baseThreshold + 0.12) {
        finalMarked = [sorted[0]];
      }
    }

    const correctAnswer = answerKey[q] ?? null;
    let detected: AnswerChoice | null = null;
    let status: QuestionScanDetail["status"] = "blank";

    if (finalMarked.length === 0) {
      status = "blank";
      blankCount++;
    } else if (finalMarked.length > 1) {
      status = "multiple";
      multipleCount++;
    } else {
      detected = finalMarked[0];
      if (!correctAnswer) {
        status = "no_key";
      } else if (detected === correctAnswer) {
        status = "correct";
        correctCount++;
      } else {
        status = "wrong";
        wrongCount++;
      }
    }

    details.push({
      question: q,
      detected,
      detectedChoices: finalMarked,
      status,
      correctAnswer,
      scores,
    });

    // 5. Draw Visual Verification Overlay directly onto the warped image
    for (const b of qBubbles) {
      const cx = b.cx * warpW;
      const cy = b.cy * warpH;
      const drawR = rPx * 1.15;

      const isDetected = finalMarked.includes(b.choice);
      const isCorrectChoice = correctAnswer === b.choice;

      if (status === "correct" && isDetected) {
        drawBubbleRing(warpedCtx, cx, cy, drawR, "#10b981", "rgba(16, 185, 129, 0.22)", 3.5);
      } else if (status === "wrong") {
        if (isDetected) {
          drawBubbleRing(warpedCtx, cx, cy, drawR, "#ef4444", "rgba(239, 68, 68, 0.24)", 3.5);
        } else if (isCorrectChoice) {
          drawBubbleRing(warpedCtx, cx, cy, drawR, "#2563eb", "rgba(37, 99, 235, 0.14)", 3);
        }
      } else if (status === "blank" || status === "multiple") {
        if (isDetected) {
          drawBubbleRing(warpedCtx, cx, cy, drawR, "#f59e0b", "rgba(245, 158, 11, 0.25)", 3);
        }
        if (isCorrectChoice) {
          drawBubbleRing(warpedCtx, cx, cy, drawR, "#2563eb", "rgba(37, 99, 235, 0.14)", 3);
        }
      } else if (status === "no_key" && isDetected) {
        drawBubbleRing(warpedCtx, cx, cy, drawR, "#6366f1", "rgba(99, 102, 241, 0.2)", 3);
      }
    }

    // Small diagnostic dot next to row if fallback or low confidence
    if (maxChoiceScore < 0.05 && status === "blank") {
      // untouched
    }
  }

  const totalQuestions = geom.template.questionCount;
  const rawScore = totalQuestions > 0 ? (correctCount / totalQuestions) * maxScore : 0;
  const score = Math.round(rawScore * 100) / 100;

  // Compress annotated image as JPEG for fast preview & localStorage persistence
  const annotatedImageDataUrl = warpedCanvas.toDataURL("image/jpeg", 0.78);

  return {
    success: true,
    usedFallbackFrame,
    anchorCount,
    detectedQr,
    detectedSbd,
    detectedExamCode,
    corners,
    score,
    maxScore,
    correctCount,
    wrongCount,
    blankCount,
    multipleCount,
    totalQuestions,
    details,
    annotatedImageDataUrl,
  };
}

function readDigitGrid(
  gray: Uint8Array,
  warpW: number,
  warpH: number,
  digitsCount: number,
  bubbles: DigitBubbleGeometry[],
  baseThreshold: number,
  ctx: CanvasRenderingContext2D,
  strokeColor: string,
  fillColor: string,
): string {
  const chars: string[] = [];
  let anyDetected = false;

  for (let col = 0; col < digitsCount; col++) {
    const colBubbles = bubbles.filter((b) => b.column === col);
    if (colBubbles.length === 0) continue;

    // Estimate local paper brightness around this digit column
    let paperSum = 0;
    let paperCount = 0;
    const rPx = colBubbles[0].r * warpW;
    for (const b of colBubbles) {
      const bx = Math.round(b.cx * warpW);
      const by = Math.round(b.cy * warpH);
      const sampleXs = [
        Math.max(2, Math.round(bx - rPx * 1.5)),
        Math.min(warpW - 3, Math.round(bx + rPx * 1.5)),
      ];
      for (const sx of sampleXs) {
        const val = gray[by * warpW + sx];
        if (val > 110) {
          paperSum += val;
          paperCount++;
        }
      }
    }
    const localPaper = paperCount > 0 ? paperSum / paperCount : 235;
    const innerR = Math.max(3, rPx * 0.68);
    const innerR2 = innerR * innerR;
    const darkCutoff = localPaper * 0.72;

    const scores: { digit: number; score: number; bubble: DigitBubbleGeometry }[] = [];

    for (const b of colBubbles) {
      const cx = b.cx * warpW;
      const cy = b.cy * warpH;
      const xMin = Math.max(0, Math.floor(cx - innerR));
      const xMax = Math.min(warpW - 1, Math.ceil(cx + innerR));
      const yMin = Math.max(0, Math.floor(cy - innerR));
      const yMax = Math.min(warpH - 1, Math.ceil(cy + innerR));

      let sumLuma = 0;
      let darkCount = 0;
      let total = 0;

      for (let py = yMin; py <= yMax; py++) {
        const dy = py - cy;
        for (let px = xMin; px <= xMax; px++) {
          const dx = px - cx;
          if (dx * dx + dy * dy <= innerR2) {
            const val = gray[py * warpW + px];
            sumLuma += val;
            if (val < darkCutoff) darkCount++;
            total++;
          }
        }
      }

      let score = 0;
      if (total > 0) {
        const meanLuma = sumLuma / total;
        const contrastScore = Math.max(
          0,
          Math.min(1, (localPaper - meanLuma) / Math.max(localPaper, 80)),
        );
        const darkRatio = darkCount / total;
        score = contrastScore * 0.55 + darkRatio * 0.45;
      }
      scores.push({ digit: b.digit, score, bubble: b });
    }

    const minScore = Math.min(...scores.map((s) => s.score));
    scores.sort((a, b) => b.score - a.score);
    const best = scores[0];

    if (best && best.score >= baseThreshold && best.score - minScore >= 0.11) {
      anyDetected = true;
      chars.push(String(best.digit));
      drawBubbleRing(
        ctx,
        best.bubble.cx * warpW,
        best.bubble.cy * warpH,
        rPx * 1.2,
        strokeColor,
        fillColor,
        2.8,
      );
    } else {
      chars.push("?");
    }
  }

  return anyDetected ? chars.join("") : "";
}

function drawBubbleRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  stroke: string,
  fill: string,
  lineWidth: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

/**
 * Re-calculates score & summary counts when the teacher manually overrides a student's answer
 * on the review screen.
 */
export function recalculateGradingDetails(
  details: QuestionScanDetail[],
  answerKey: Record<number, AnswerChoice>,
  maxScore: number,
): {
  details: QuestionScanDetail[];
  score: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  multipleCount: number;
} {
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let multipleCount = 0;

  const updated = details.map((d) => {
    const correctAnswer = answerKey[d.question] ?? null;
    if (d.status === "multiple" && !d.detected) {
      multipleCount++;
      return { ...d, correctAnswer };
    }
    if (!d.detected) {
      blankCount++;
      return { ...d, status: "blank" as const, correctAnswer };
    }
    if (!correctAnswer) {
      return { ...d, status: "no_key" as const, correctAnswer };
    }
    if (d.detected === correctAnswer) {
      correctCount++;
      return { ...d, status: "correct" as const, correctAnswer };
    }
    wrongCount++;
    return { ...d, status: "wrong" as const, correctAnswer };
  });

  const total = updated.length;
  const score = total > 0 ? Math.round(((correctCount / total) * maxScore) * 100) / 100 : 0;

  return {
    details: updated,
    score,
    correctCount,
    wrongCount,
    blankCount,
    multipleCount,
  };
}
