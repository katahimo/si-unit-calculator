import QRCode from "qrcode";
import { describe, expect, it } from "vitest";

import { PLAY_STORE_QR_PATH, PLAY_STORE_QR_SIZE, PLAY_STORE_URL } from "../lib/play-store";

// 横に続く黒いマスを1つの長方形にまとめる。
const qrPath = (text: string) => {
  const { data, size } = QRCode.create(text, { errorCorrectionLevel: "M" }).modules;
  let path = "";
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!data[y * size + x]) continue;
      const start = x;
      while (x < size && data[y * size + x]) x += 1;
      path += `M${start} ${y}h${x - start}v1h-${x - start}z`;
    }
  }
  return { path, size };
};

describe("Google Play の QR コード", () => {
  it("リンク先の URL を表している", () => {
    expect({ path: PLAY_STORE_QR_PATH, size: PLAY_STORE_QR_SIZE }).toEqual(qrPath(PLAY_STORE_URL));
  });
});
