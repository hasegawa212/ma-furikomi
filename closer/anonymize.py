"""公開ページ（GitHub Pages）に載せる前に、アポ一覧から顧客の実名と詳しい住所を外す。

- 顧客名は「顧客#<id>」に置き換える。理由文・重複メモ・移動経路に出てくる同じ名前も置き換える。
- 住所は都道府県＋市区町村までに丸める（町名・番地・建物名は落とす）。
- 一覧に無い人の「○○様」（重複メモに出る別の予定の相手など）も「お客様」に伏せる。

このリポジトリは公開なので、build_closer_site.py は必ずここを通してから HTML に埋め込む。
"""

import re

PREF = r"(?:東京都|北海道|(?:京都|大阪)府|[^\s　]{2,3}県)"
ADDR_RE = re.compile(
    PREF + r"(?:[^\s　]+?郡[^\s　]+?[町村]|[^\s　]+?市[^\s　]+?区|[^\s　]+?[市区町村])"
)
PREF_ONLY_RE = re.compile(r"^" + PREF)
# 「山田 太郎様」「鈴木様」のような敬称つきの名前（一覧に無い人も拾う）
HONORIFIC_RE = re.compile(r"[一-龥々ァ-ヶーぁ-んA-Za-z]{1,8}(?:[ 　][一-龥々ァ-ヶーぁ-ん]{1,6})?(?:[(（][^)）]{1,10}[)）])?様")


def coarse_address(addr: str) -> str:
    """都道府県＋市区町村まで。都道府県が読めないもの（「住所未記載…」など）はそのまま返す。"""
    if not addr:
        return addr
    m = ADDR_RE.search(addr)
    if m and m.start() == 0:
        return m.group(0)
    p = PREF_ONLY_RE.match(addr)
    if p:
        # 「福岡県（遠方/オンライン想定）」のように市区町村が無いもの
        rest = addr[p.end():]
        return p.group(0) + (rest if rest.startswith(("（", "(")) else "")
    return addr


def _name_variants(name: str):
    """「佐藤(サトウ)」→ 佐藤(サトウ) / 佐藤 / サトウ、「山田 太郎」→ 山田 太郎 / 山田太郎 / 山田。"""
    name = (name or "").strip()
    if not name:
        return []
    out = {name, name.replace(" ", "").replace("　", "")}
    m = re.match(r"^(.+?)[(（](.+?)[)）]$", name)
    if m:
        out.update({m.group(1).strip(), m.group(2).strip()})
    family = re.split(r"[ 　]", name)[0]
    if len(family) >= 2:
        out.add(family)
    # 長いものから置き換える（「山田 太郎」を先に、「山田」を後に）
    return sorted((v for v in out if len(v) >= 2), key=len, reverse=True)


def anonymize_appts(appts):
    """アポのリストを受け取り、顧客名と詳しい住所を外した新しいリストを返す。"""
    labels = {}
    for a in appts:
        label = f"顧客#{a.get('id')}"
        for v in _name_variants(a.get("cust", "")):
            labels.setdefault(v, label)
    variants = sorted(labels, key=len, reverse=True)

    def scrub(text):
        if not isinstance(text, str):
            return text
        for v in variants:
            text = text.replace(v, labels[v])
        # 一覧に無い人の「○○様」も伏せる（置き換え済みの「顧客#n様」は残す）
        text = HONORIFIC_RE.sub(lambda m: m.group(0) if m.group(0).startswith("顧客") else "お客様", text)
        # 文中に出てくる住所も市区町村までに丸める（番地・建物名を落とす）
        text = re.sub(ADDR_RE.pattern + r"[^\s　）)、/｜|→]*", lambda m: ADDR_RE.match(m.group(0)).group(0), text)
        return text

    out = []
    for a in appts:
        b = dict(a)
        b["cust"] = f"顧客#{a.get('id')}"
        b["addr"] = coarse_address(a.get("addr", ""))
        for k in ("reason", "conflict", "move", "meta", "kind"):
            if k in b:
                b[k] = scrub(b[k])
        if "all5" in b:
            b["all5"] = [[scrub(x) for x in row] for row in b["all5"]]
        out.append(b)
    return out
