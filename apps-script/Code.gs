/**
 * Copiloto Voy – grava as linhas do plantão na aba "Base" da planilha, na primeira linha livre a partir da coluna A.
 * Publicar: Implantar > Nova implantação > App da Web > Executar como: EU > Quem tem acesso: Qualquer pessoa da organização
 * (use sempre restrito à organização: o repositório de código é público, então não deixe "Qualquer pessoa"). Copie a URL /exec para SHEET_ENDPOINT no content.js.
 */
const SHEET_ID = "1TM3UxFyEPOZ-bW2ZXDIS6EJ9rfxzlkLNu-gz7vlMICM";
const TAB = "Base";
const TOKEN = "TROQUE-POR-UM-SEGREDO"; // o mesmo valor vai em SHEET_TOKEN no content.js

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.token !== TOKEN) return out({ ok: false, error: "token" });
    const rows = (body.rows || []).map((r) => r.map((c) => String(c ?? "")));
    if (!rows.length) return out({ ok: false, error: "sem linhas" });
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
    const colA = sh.getRange(1, 1, sh.getMaxRows(), 1).getValues();
    let last = 0;
    for (let i = colA.length - 1; i >= 0; i--) if (String(colA[i][0]).trim() !== "") { last = i + 1; break; }
    const start = last + 1;
    if (start + rows.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), rows.length);
    sh.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
    return out({ ok: true, row: start });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
