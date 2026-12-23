# Tesla Model 3 Highland｜52 部件互動展示

以 Tesla 公開毫米尺寸為基準製作的手機優先 3D 展示。52 個獨立部件可點選、搜尋、聚焦及隔離，並提供車門與前後廂開闔、爆炸分解、透視、車色、快速視角及尺寸線。

## 直接觀看

**[開啟 GitHub Pages 互動展示](https://sulapon.github.io/tesla-model-3-highland-showcase/)**

展示頁是單檔 `index.html`，已內嵌 GLB、three.js、CSS 與部件資料，不需要後端或 CDN。也可以下載 `index.html` 後直接用 Chrome 離線開啟。

## 功能

- 52 個可選部件、70,028 個模型三角面。
- 360° 旋轉、雙指縮放、部件搜尋、分類、聚焦及隔離。
- 四門、前行李廂蓋、後行李廂蓋獨立開闔動畫。
- 爆炸分解、全車透視、燈組與原廠尺寸線。
- 珍珠白、烈焰紅、深海藍、純黑、星空灰。
- 手機底部工具列、原生對話框、鍵盤與觸控操作。
- 部件資訊卡區分「原廠規格」、「原廠規格＋外觀推定」與「外觀推定」。

## 已核對尺寸

- 整車：4,720 × 2,089 × 1,442 mm（含後視鏡）。
- 車身寬：1,848 mm；軸距：2,875 mm；輪距：1,584 mm。
- 18 吋輪胎：235/45R18，計算外徑 668.7 mm、胎寬 235 mm。
- 前通風煞車碟 320 mm；後通風煞車碟 335 mm。
- Sculta strict 驗證：52 件全部 `WT=ok / NM=0`。

## 本機使用與建置

直接開啟 `index.html` 即可，不必安裝依賴。

若要修改互動程式後重新封裝：

```bash
npm ci
python3 build.py
```

建置結果會產生帶時間戳的單檔 HTML。`model.sculta` 是 52 部件模型源碼；重新輸出 GLB、四視圖與三視圖需要 Sculta 0.4.7：

```bash
sculta eval --strict --critique --scene \
  --out Tesla_Model_3_Highland.glb \
  --render preview.png --draw blueprint.svg model.sculta
```

## 驗證

- Chrome：320／360／390／430px 手機寬度及 1280px 桌面。
- 滑鼠與原生觸控輕點選件、清單、隔離、開闔、爆炸、車色、視角及尺寸線。
- 完全斷網重新整理仍可載入 52 部件，外部資源請求為 0。
- JavaScript error、unhandled rejection、console warning 皆為 0。

詳見 [`驗證紀錄.md`](驗證紀錄.md)。

## 原廠資料來源

- [Tesla：外觀、內部、載貨與重量尺寸](https://www.tesla.cn/ownersmanual/model3/zh_cn/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html)
- [Tesla：輪圈、輪胎與定位規格](https://www.tesla.cn/ownersmanual/model3/zh_cn/GUID-FDDB10EF-FFA9-46EB-B8CC-03614AE92B6B.html)
- [Tesla：驅動、轉向、煞車、懸吊與電池子系統](https://www.tesla.cn/ownersmanual/model3/zh_cn/GUID-E414862C-CFA1-4A0B-9548-BE21C32CAA58.html)
- [Tesla：車輛電氣部件位置](https://www.tesla.cn/ownersmanual/model3/zh_cn/GUID-8FA15856-1720-440F-838B-ACFBA8D7D608.html)

## 還原界線與聲明

本專案是依公開資料建立的視覺互動模型，不是 Tesla 原廠工程 CAD。官方外廓、軸距、輪胎與煞車尺寸已對齊；未公開的鈑件曲面、內部殼體、線束、固定結構與卡鉗外形屬外觀推定。Performance 的不同車長、車高與輪距未混入本模型。

這是獨立技術展示，與 Tesla, Inc. 無隸屬、授權或背書關係。Tesla、Model 3 與相關商標屬其各自權利人。
