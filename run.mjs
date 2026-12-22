// Fastest Phone Normalizer: one pass over the input bytes, no strings per line.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((s) => s.endsWith('.in'));
const buf = readFileSync(inDir + '/' + name);
const len = buf.length;

// Grows on demand, so even a file of empty lines (8 output bytes each) fits.
let out = Buffer.allocUnsafe(len + 65536);
let o = 0;

const digits = new Uint8Array(80); // digit bytes of the current number part
let n = 0;        // how many digits collected
let plus = 0;     // a '+' was seen (before any digit, at most one)
let bad = 0;      // line already known INVALID; skip to its end
let tail = 0;     // 0 = number part; 1..8 = inside an extension marker;
                  // 10 = marker done, blanks; 11 = extension digits;
                  // 12 = blanks after extension digits
let extDigits = 0;
let cr = 0;       // previous byte was CR (only legal right before LF)

function invalid() {
  out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
  out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
  o += 8;
}

// Settle one line: prefix, calling-code table, trunk and length rules.
function finish() {
  if (o + 24 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  if (bad || n === 0 || (tail !== 0 && tail !== 11 && tail !== 12)) {
    invalid();
  } else {
    let start = 0;
    let ok = 1;
    if (!plus) {
      if (digits[0] === 48) {                    // leading 0: 00 or 011 only
        if (n > 1 && digits[1] === 48) start = 2;
        else if (n > 2 && digits[1] === 49 && digits[2] === 49) start = 3;
        else ok = 0;
      } else if (n === 10 && digits[0] > 49) {   // NANP national number
        out[o++] = 43;
        out[o++] = 49;
        for (let i = 0; i < 10; i++) out[o++] = digits[i];
        out[o++] = 10;
        ok = 2;
      }
    }
    if (ok === 1) {
      const rem = n - start;
      let codeLen = 0;
      let trunk = 0;
      let mask = 0; // bit L set when a national number of L digits is allowed
      let v = 0;    // first two digits as a number (39 is Italy)
      if (rem >= 7 && rem <= 14) {
        if (digits[start] === 49) {              // +1
          codeLen = 1;
          mask = 1024;                           // 10
        } else if (rem >= 2) {
          v = (digits[start] - 48) * 10 + digits[start + 1] - 48;
          switch (v) {
            case 20: case 60: case 64: case 82: mask = 1792; trunk = 1; break;
            case 27: case 31: case 33: case 40: case 41: case 61: case 94:
              mask = 512; trunk = 1; break;
            case 30: case 52: mask = 1024; break;
            case 32: case 51: case 66: mask = 768; trunk = 1; break;
            case 34: case 48: case 56: mask = 512; break;
            case 39: mask = 4032; break;         // Italy keeps a leading 0
            case 44: case 81: case 84: case 92: mask = 1536; trunk = 1; break;
            case 45: case 47: case 65: mask = 256; break;
            case 46: mask = 896; trunk = 1; break;
            case 49: mask = 4032; trunk = 1; break;
            case 55: case 86: mask = 3072; trunk = 1; break;
            case 90: case 91: mask = 1024; trunk = 1; break;
            default: {
              if (rem >= 3) {
                const w = v * 10 + digits[start + 2] - 48;
                switch (w) {
                  case 212: case 254: case 380: case 966:
                    mask = 512; trunk = 1; codeLen = 3; break;
                  case 234: mask = 1280; trunk = 1; codeLen = 3; break;
                  case 351: case 420: mask = 512; codeLen = 3; break;
                  case 353: mask = 896; trunk = 1; codeLen = 3; break;
                  case 852: mask = 256; codeLen = 3; break;
                  case 886: case 971: case 972:
                    mask = 768; trunk = 1; codeLen = 3; break;
                }
              }
            }
          }
          if (mask !== 0 && codeLen === 0) codeLen = 2;
        }
      }
      if (mask === 0) {
        invalid();
      } else {
        let nat = start + codeLen;
        if (trunk && nat < n && digits[nat] === 48) nat++; // drop one trunk 0
        const natLen = n - nat;
        const first = nat < n ? digits[nat] : 48;
        if (natLen < 6 || natLen > 11 || ((mask >> natLen) & 1) === 0 ||
            (first === 48 && v !== 39) || (codeLen === 1 && first < 50)) {
          invalid();
        } else {
          out[o++] = 43; // '+'
          for (let i = start; i < start + codeLen; i++) out[o++] = digits[i];
          for (let i = nat; i < n; i++) out[o++] = digits[i];
          out[o++] = 10;
        }
      }
    } else if (ok === 0) {
      invalid();
    }
  }
  n = 0;
  plus = 0;
  bad = 0;
  tail = 0;
  extDigits = 0;
  cr = 0;
}

// Extension tail: marker (x, ext, ext., extension, #), blanks, 1-6 digits,
// blanks. Anything else makes the line INVALID.
function tailByte(c) {
  const lc = c | 32; // fold letter case (only called for letters and blanks etc.)
  switch (tail) {
    case 1: tail = lc === 120 ? 2 : -1; break;          // e -> x
    case 2: tail = lc === 116 ? 3 : -1; break;          // ex -> t
    case 3:                                             // ext ...
      if (c === 46) tail = 10;                          // ext.
      else if (lc === 101) tail = 4;                    // exte...
      else if (c === 32 || c === 9) tail = 10;
      else if (c >= 48 && c <= 57) { tail = 11; extDigits = 1; }
      else tail = -1;
      break;
    case 4: tail = lc === 110 ? 5 : -1; break;          // exte -> n
    case 5: tail = lc === 115 ? 6 : -1; break;          // exten -> s
    case 6: tail = lc === 105 ? 7 : -1; break;          // extens -> i
    case 7: tail = lc === 111 ? 8 : -1; break;          // extensi -> o
    case 8: tail = lc === 110 ? 10 : -1; break;         // extensio -> n
    case 10:                                            // blanks, then digits
      if (c === 32 || c === 9) { /* stay */ }
      else if (c >= 48 && c <= 57) { tail = 11; extDigits = 1; }
      else tail = -1;
      break;
    case 11:                                            // extension digits
      if (c >= 48 && c <= 57) { if (++extDigits > 6) tail = -1; }
      else if (c === 32 || c === 9) tail = 12;
      else tail = -1;
      break;
    case 12:                                            // trailing blanks
      if (c !== 32 && c !== 9) tail = -1;
      break;
  }
  if (tail === -1) bad = 1;
}

for (let i = 0; i < len; i++) {
  const c = buf[i];
  if (c === 10) { finish(); continue; }
  if (bad) continue;
  if (cr) { bad = 1; continue; }       // CR not before LF is not noise
  if (c === 13) { cr = 1; continue; }
  if (tail !== 0) { tailByte(c); continue; }
  if (c >= 48 && c <= 57) { digits[n++] = c; continue; }
  if (c === 32 || c === 45 || c === 46 || c === 47 ||
      c === 40 || c === 41 || c === 9) continue;        // noise
  if (c === 43) {                                      // '+'
    if (plus || n > 0) bad = 1;
    else plus = 1;
    continue;
  }
  if (c === 35) { tail = 10; continue; }               // '#'
  if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
    const lc = c | 32;
    if (lc === 120) tail = 10;                         // x
    else if (lc === 101) tail = 1;                     // e...
    else bad = 1;
    continue;
  }
  bad = 1;
}
if (len > 0 && buf[len - 1] !== 10) finish(); // last line without its LF

writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out.subarray(0, o));
