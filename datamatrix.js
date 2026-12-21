/*
 * Data Matrix ECC200 encoder (ASCII encodation, square symbols 10x10 .. 104x104).
 * No dependencies, works offline. Usage:
 *   const sym = DataMatrix.encode("P6667212;D27326;VAEROIND");
 *   sym.size      -> modules per side (e.g. 20)
 *   sym.modules   -> array[row][col] of booleans (true = dark)
 */
(function (root) {
  "use strict";

  // GF(256) arithmetic, primitive polynomial x^8 + x^5 + x^3 + x^2 + 1 (0x12D)
  const EXP = new Array(512);
  const LOG = new Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x12d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  // [symbolRows, symbolCols, regionDataRows, regionDataCols, dataCW, eccCW, interleavedBlocks]
  const SIZES = [
    [10, 10, 8, 8, 3, 5, 1],
    [12, 12, 10, 10, 5, 7, 1],
    [14, 14, 12, 12, 8, 10, 1],
    [16, 16, 14, 14, 12, 12, 1],
    [18, 18, 16, 16, 18, 14, 1],
    [20, 20, 18, 18, 22, 18, 1],
    [22, 22, 20, 20, 30, 20, 1],
    [24, 24, 22, 22, 36, 24, 1],
    [26, 26, 24, 24, 44, 28, 1],
    [32, 32, 14, 14, 62, 36, 1],
    [36, 36, 16, 16, 86, 42, 1],
    [40, 40, 18, 18, 114, 48, 1],
    [44, 44, 20, 20, 144, 56, 1],
    [48, 48, 22, 22, 174, 68, 1],
    [52, 52, 24, 24, 204, 84, 2],
    [64, 64, 14, 14, 280, 112, 2],
    [72, 72, 16, 16, 368, 144, 4],
    [80, 80, 18, 18, 456, 192, 4],
    [88, 88, 20, 20, 576, 224, 4],
    [96, 96, 22, 22, 696, 272, 4],
    [104, 104, 24, 24, 816, 336, 6],
  ];

  function encodeAscii(text) {
    const out = [];
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      const n = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
      if (c >= 48 && c <= 57 && n >= 48 && n <= 57) {
        out.push(130 + (c - 48) * 10 + (n - 48)); // digit pair
        i++;
      } else if (c < 128) {
        out.push(c + 1);
      } else if (c < 256) {
        out.push(235, c - 127); // upper shift
      } else {
        throw new Error('Character "' + text[i] + '" cannot be encoded');
      }
    }
    return out;
  }

  const genCache = {};
  function generator(k) {
    if (genCache[k]) return genCache[k];
    let g = [1];
    for (let i = 1; i <= k; i++) {
      const next = new Array(g.length + 1).fill(0);
      for (let j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= gmul(g[j], EXP[i]);
      }
      g = next;
    }
    return (genCache[k] = g);
  }

  function reedSolomon(data, k) {
    const g = generator(k);
    const ecc = new Array(k).fill(0);
    for (const d of data) {
      const m = d ^ ecc[0];
      ecc.shift();
      ecc.push(0);
      if (m) for (let j = 0; j < k; j++) ecc[j] ^= gmul(g[j + 1], m);
    }
    return ecc;
  }

  // ECC200 module placement (ISO/IEC 16022 Annex F)
  function placement(nrow, ncol) {
    const a = new Array(nrow * ncol).fill(0);
    function module(row, col, chr, bit) {
      if (row < 0) {
        row += nrow;
        col += 4 - ((nrow + 4) % 8);
      }
      if (col < 0) {
        col += ncol;
        row += 4 - ((ncol + 4) % 8);
      }
      a[row * ncol + col] = 10 * chr + bit;
    }
    function utah(row, col, chr) {
      module(row - 2, col - 2, chr, 1);
      module(row - 2, col - 1, chr, 2);
      module(row - 1, col - 2, chr, 3);
      module(row - 1, col - 1, chr, 4);
      module(row - 1, col, chr, 5);
      module(row, col - 2, chr, 6);
      module(row, col - 1, chr, 7);
      module(row, col, chr, 8);
    }
    function corner1(chr) {
      module(nrow - 1, 0, chr, 1);
      module(nrow - 1, 1, chr, 2);
      module(nrow - 1, 2, chr, 3);
      module(0, ncol - 2, chr, 4);
      module(0, ncol - 1, chr, 5);
      module(1, ncol - 1, chr, 6);
      module(2, ncol - 1, chr, 7);
      module(3, ncol - 1, chr, 8);
    }
    function corner2(chr) {
      module(nrow - 3, 0, chr, 1);
      module(nrow - 2, 0, chr, 2);
      module(nrow - 1, 0, chr, 3);
      module(0, ncol - 4, chr, 4);
      module(0, ncol - 3, chr, 5);
      module(0, ncol - 2, chr, 6);
      module(0, ncol - 1, chr, 7);
      module(1, ncol - 1, chr, 8);
    }
    function corner3(chr) {
      module(nrow - 3, 0, chr, 1);
      module(nrow - 2, 0, chr, 2);
      module(nrow - 1, 0, chr, 3);
      module(0, ncol - 2, chr, 4);
      module(0, ncol - 1, chr, 5);
      module(1, ncol - 1, chr, 6);
      module(2, ncol - 1, chr, 7);
      module(3, ncol - 1, chr, 8);
    }
    function corner4(chr) {
      module(nrow - 1, 0, chr, 1);
      module(nrow - 1, ncol - 1, chr, 2);
      module(0, ncol - 3, chr, 3);
      module(0, ncol - 2, chr, 4);
      module(0, ncol - 1, chr, 5);
      module(1, ncol - 3, chr, 6);
      module(1, ncol - 2, chr, 7);
      module(1, ncol - 1, chr, 8);
    }

    let chr = 1,
      row = 4,
      col = 0;
    do {
      if (row === nrow && col === 0) corner1(chr++);
      if (row === nrow - 2 && col === 0 && ncol % 4) corner2(chr++);
      if (row === nrow - 2 && col === 0 && ncol % 8 === 4) corner3(chr++);
      if (row === nrow + 4 && col === 2 && !(ncol % 8)) corner4(chr++);
      do {
        if (row < nrow && col >= 0 && !a[row * ncol + col]) utah(row, col, chr++);
        row -= 2;
        col += 2;
      } while (row >= 0 && col < ncol);
      row += 1;
      col += 3;
      do {
        if (row >= 0 && col < ncol && !a[row * ncol + col]) utah(row, col, chr++);
        row += 2;
        col -= 2;
      } while (row < nrow && col >= 0);
      row += 3;
      col += 1;
    } while (row < nrow || col < ncol);
    if (!a[nrow * ncol - 1]) {
      a[nrow * ncol - 1] = a[nrow * ncol - ncol - 2] = 1; // fixed dark corner modules
    }
    return a;
  }

  function encode(text) {
    const data = encodeAscii(text);
    const spec = SIZES.find((s) => s[4] >= data.length);
    if (!spec) throw new Error("Text too long for a Data Matrix symbol");
    const [rows, cols, rh, rw, dataCW, eccCW, blocks] = spec;

    // pad
    const cw = data.slice();
    if (cw.length < dataCW) {
      cw.push(129);
      while (cw.length < dataCW) {
        const pos = cw.length + 1;
        let v = 129 + ((149 * pos) % 253) + 1;
        if (v > 254) v -= 254;
        cw.push(v);
      }
    }

    // error correction, interleaved
    const all = cw.slice();
    const eccPer = eccCW / blocks;
    for (let b = 0; b < blocks; b++) {
      const blockData = cw.filter((_, i) => i % blocks === b);
      const ecc = reedSolomon(blockData, eccPer);
      for (let j = 0; j < eccPer; j++) all[dataCW + j * blocks + b] = ecc[j];
    }

    // place into mapping matrix
    const regRows = rows / (rh + 2);
    const regCols = cols / (rw + 2);
    const nrow = regRows * rh;
    const ncol = regCols * rw;
    const map = placement(nrow, ncol);
    const bitAt = (r, c) => {
      const v = map[r * ncol + c];
      if (v === 0) return false;
      if (v === 1) return true;
      const ch = Math.floor(v / 10);
      const bit = v % 10;
      return ((all[ch - 1] >> (8 - bit)) & 1) === 1;
    };

    // assemble symbol with finder / timing patterns
    const m = [];
    for (let r = 0; r < rows; r++) m.push(new Array(cols).fill(false));
    for (let br = 0; br < regRows; br++) {
      for (let bc = 0; bc < regCols; bc++) {
        const r0 = br * (rh + 2);
        const c0 = bc * (rw + 2);
        for (let i = 0; i < rh + 2; i++) {
          for (let j = 0; j < rw + 2; j++) {
            let dark;
            if (j === 0 || i === rh + 1) dark = true; // solid L
            else if (i === 0) dark = j % 2 === 0; // top timing
            else if (j === rw + 1) dark = i % 2 === 1; // right timing
            else dark = bitAt(br * rh + i - 1, bc * rw + j - 1);
            m[r0 + i][c0 + j] = dark;
          }
        }
      }
    }
    return { size: rows, modules: m, codewords: all };
  }

  /*
   * Read a symbol back: checks the finder/timing pattern, extracts the
   * codewords, verifies every Reed-Solomon block and decodes the ASCII data.
   * Returns the decoded text, or throws if anything is wrong.
   */
  function decode(modules) {
    const n = modules.length;
    const spec = SIZES.find((s) => s[0] === n);
    if (!spec || modules.some((row) => row.length !== n)) throw new Error("Unknown symbol size " + n);
    const [rows, cols, rh, rw, dataCW, eccCW, blocks] = spec;
    const regRows = rows / (rh + 2);
    const regCols = cols / (rw + 2);
    const nrow = regRows * rh;
    const ncol = regCols * rw;

    // finder + timing patterns, and collect the data area
    const bits = [];
    for (let r = 0; r < nrow; r++) bits.push(new Array(ncol).fill(false));
    for (let br = 0; br < regRows; br++) {
      for (let bc = 0; bc < regCols; bc++) {
        const r0 = br * (rh + 2);
        const c0 = bc * (rw + 2);
        for (let i = 0; i < rh + 2; i++) {
          for (let j = 0; j < rw + 2; j++) {
            const v = modules[r0 + i][c0 + j];
            let expect = null;
            if (j === 0 || i === rh + 1) expect = true;
            else if (i === 0) expect = j % 2 === 0;
            else if (j === rw + 1) expect = i % 2 === 1;
            if (expect === null) bits[br * rh + i - 1][bc * rw + j - 1] = v;
            else if (v !== expect) throw new Error("Finder pattern damaged");
          }
        }
      }
    }

    // codewords
    const map = placement(nrow, ncol);
    const cw = new Array(dataCW + eccCW).fill(0);
    for (let r = 0; r < nrow; r++) {
      for (let c = 0; c < ncol; c++) {
        const v = map[r * ncol + c];
        if (v >= 10 && bits[r][c]) cw[Math.floor(v / 10) - 1] |= 1 << (8 - (v % 10));
      }
    }

    // error correction check per block
    const eccPer = eccCW / blocks;
    for (let b = 0; b < blocks; b++) {
      const blockData = cw.slice(0, dataCW).filter((_, i) => i % blocks === b);
      const expected = reedSolomon(blockData, eccPer);
      for (let j = 0; j < eccPer; j++) {
        if (cw[dataCW + j * blocks + b] !== expected[j]) throw new Error("Error correction check failed");
      }
    }

    // ASCII decode
    let text = "";
    for (let i = 0; i < dataCW; i++) {
      const c = cw[i];
      if (c === 129) break; // padding starts
      if (c >= 1 && c <= 128) text += String.fromCharCode(c - 1);
      else if (c >= 130 && c <= 229) text += String(c - 130).padStart(2, "0");
      else if (c === 235 && i + 1 < dataCW) text += String.fromCharCode(cw[++i] + 127);
      else throw new Error("Unexpected codeword " + c);
    }
    return text;
  }

  root.DataMatrix = { encode, decode };
  if (typeof module !== "undefined" && module.exports) module.exports = root.DataMatrix;
})(typeof window !== "undefined" ? window : globalThis);
