# 投稿者・案件担当者・案件同行者の分離と二重投稿の防止（設計メモ）

対象: `index.html`（振込依頼フォーム） / `test_furikomi_form.py`

## 背景

フォームを打った人（投稿者）と、案件の担当者・同行者が同じ欄にまとまっていて、
Slack投稿の先頭に出る人物と案件の担当者が区別できないことがあった。
また、同じ請求（取引先・振込先・金額・支払期日が一致）の二重依頼を送信前に気づけるようにした。

## 投稿者・担当者・同行者の分離

- 画面: `posterChoices`（投稿者名）、`staffChoices`（案件担当者名）、`companionChoices`（案件同行者）
  - それぞれラジオで選び、「その他」なら `poster` / `staff` / `companion` に手入力（`__OTHER__` で入力欄を表示）
  - 選択の連動は `bindPersonPicker('posterPick', 'poster', 'posterOtherWrap')` などで行う
  - 同行者は「なし」が初期値（`name="companionPick" value="" checked`）
- 送信データ: `collectPayload()` が `poster` / `staff` / `companion` を別々に返す
- バリデーション: 投稿者名・案件担当者名を必須とし、不足時は `errBanner` に「投稿者名」「案件担当者名」を表示
- リセット: `resetForm()` が `poster` / `staff` / `companion` と各ピッカーを初期状態に戻す
- Slack文面: `slackPreviewText()` の先頭に `*👤 投稿者：…*` を太字で出し、本文の「👥 案件同行者」「👤 案件担当者（半角ｶﾀｶﾅ）」と区別して表示する

## 二重投稿の防止

- 画面側: `isSubmitting` フラグで送信ボタンの連打・二重送信を防止（成功・通信エラー・ファイル読込失敗の各経路で `isSubmitting = false` に戻す）
- 事前チェック: `checkDup()` が `checkDuplicate`（GAS）に問い合わせ、取引先・振込先（口座番号またはペイジー番号）・金額・支払期日が一致する既存依頼があれば `dupBanner` に警告を出す
- サーバー側でも送信時に重複を確認し、警告を返す

## テスト

- `test_furikomi_form.py` の `test_separate_inputs_for_poster_staff_and_companion`、`test_payload_validation_and_reset_include_poster_and_staff`、`test_double_submit_lock_and_error_recovery`、`test_role_based_person_pickers_present`、`test_slack_preview_format_distinguishes_poster_staff_and_companion` で固定している。
