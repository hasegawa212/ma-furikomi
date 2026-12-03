# CIC自動読み取りのテスト

`anken/cic-parser.js`（CIC本人開示PDFのパーサー）のTDDテストです。
Node が無い環境でも実行できるよう、QuickJS（Pythonバインディング）で JS をそのまま読み込んで検証します。

## 実行

```bash
pip install quickjs pymupdf
python3 tests/test_cic_parser.py
```

- 合成データのテスト（A / P / R / 異動 / 遅延 / 0千円 / 複数ページ / 非CIC / 1文字分割）は
  そのまま実行できます。
- **実データのテスト**は、手元のCIC PDFからフィクスチャを作ったときだけ走ります:

```bash
python3 tests/extract_fixture.py /path/to/cic.pdf tests/fixtures/sample_cic.json
python3 tests/test_cic_parser.py
```

`tests/fixtures/*.json` は本人の信用情報そのものなので **コミットしない**（`.gitignore` 済み）。

## 仕組み

- `cic-parser.js` は pdf.js の `getTextContent()` の items を、`page.getViewport({scale:1}).transform`
  で画面座標に変換して受け取る（`CicParser.itemsFromPdfJs(items, vp.transform)`）。
- 座標から行・列を復元し、《入金状況》表は「年・月・状況」の3行を X 座標で対応付ける。
- 抽出: 登録元会社 / 契約の内容 / 商品名1 / 残債額（25・32・36）/
  《入金状況》の A・P・R・B・C（時期つき）/ 返済状況の異動 / 支払遅延。
