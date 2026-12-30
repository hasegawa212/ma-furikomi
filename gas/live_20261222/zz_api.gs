/* ============================================================
 * v11.9.2 GitHub Pages フロント用 API（2026-12-09 夜 更新）
 *   https://hasegawa212.github.io/ma-furikomi/shikin/ から
 *   Content-Type: text/plain の POST で action を受け取る窓口。
 *   このファイルは読み込み順が最後なので、同名関数（doPost /
 *   webAppUrl_）はこの定義が有効になる。
 *   v11.9.2：社長承認を URL 方式（確認画面 → settleApproval）へ。
 *   v11.10：決済前／決済後の色分け・要点表のカード（2026-12-11）。
 *   v11.11：2027年1月決済分からの歩合新ルール（上限撤廃・8枠配分・長谷川枠0円・私募債差引・
 *           リフォーム1年ライン・ブツ上げ相場基準）（2026-12-22）。
 * ============================================================ */
var FORM_VERSION = '20261222a';
var FORM_BASE_URL = 'https://hasegawa212.github.io/ma-furikomi/shikin/?v=' + FORM_VERSION;

function webAppUrl_() {
  return FORM_BASE_URL;
}

/* 合言葉（任意）。FORM_KEY 未設定なら true＝ゲートなし。 */
function formKeyOk_(key) {
  var need = PropertiesService.getScriptProperties().getProperty('FORM_KEY');
  if (!need) return true;
  return String(key || '') === String(need);
}

function doPost(e) {
  /* Slack のボタン受信（application/x-www-form-urlencoded の payload=…）は先に分岐。
   * 下の text/plain JSON API（フロント）は今までどおり。 */
  var slackReq = slackRequestOf_(e);
  if (slackReq) {
    var out;
    try { out = handleSlackInteraction_(slackReq, e); }
    catch (errSlack) { Logger.log('slack interaction failed: ' + errMsg_(errSlack)); out = { ok: false, reason: 'error' }; }
    return json_(out);
  }
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }
  var action = String(body.action || 'submit');
  var args = body.args || [];
  try {
    if (action === 'ping') { return json_({ ok: true, version: CONFIG.VERSION, build: FORM_VERSION, formBase: FORM_BASE_URL }); }
    if (!formKeyOk_(body.key)) { return json_({ ok: false, code: 'key_required', message: '合言葉（FORM_KEY）が必要です' }); }
    if (action === 'ankenInfo') { return json_(ankenInfoApi_(body.payload || body)); } if (action === 'listRecent' || action === 'listRecentSubmissions') {
      return json_(listRecentSubmissions(body.limit || args[0] || 20));
    }
    if (action === 'get' || action === 'getSubmission') {
      return json_(getSubmission(String(body.editId || args[0] || '')));
    }
    if (action === 'submit' || action === 'submitFromForm') { return json_(submitFromForm(body.payload || body)); }
    if (action === 'settleApproval' || action === 'chiefApprove' || action === 'chiefReject') {
      /* 確認画面（?p=approve）の実行。GET では呼ばれない＝開いただけでは承認しない。 */
      var settleAct = body.act || args[0] || '';
      if (action === 'chiefApprove') settleAct = 'approve';
      if (action === 'chiefReject') settleAct = 'reject';
      return json_(settleApproval_({
        editId: String(body.editId || args[1] || ''),
        act: String(settleAct || ''),
        note: String(body.note || ''),
        source: 'web'
      }));
    }
    return json_({ ok: false, message: '不明な操作です' });
  } catch (errApi) {
    return json_({ ok: false, message: String((errApi && errApi.message) || errApi) });
  }
}
