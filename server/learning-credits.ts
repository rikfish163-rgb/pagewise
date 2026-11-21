/** Learning rewards are recognition only; never consulted by model access. */
export const creditRules = [
  {kind:'discussion_completed',label:'每日首次保存完整问答',credits:5,dailyLimit:1},
  {kind:'note_saved',label:'每日首次保存非空笔记变更',credits:2,dailyLimit:1},
] as const;
type CreditKind = typeof creditRules[number]['kind'];
export function studyDate(now:number) {
  return new Date(now+8*60*60*1000).toISOString().slice(0,10);
}
/** D1 batch is transactional. changes() refers to the preceding persisted action,
 * so a rejected optimistic write cannot earn a reward, even under concurrency. */
export async function persistWithCredit(db:D1Database,action:D1PreparedStatement,owner:string,kind:CreditKind,sourceId:string,eligible=true,now=Date.now()) {
  const rule=creditRules.find(rule=>rule.kind===kind)!;
  const award=db.prepare(`INSERT INTO learning_credits(id,owner,kind,credits,study_date,created_at,source_id)
    SELECT ?,?,?,?,?,?,? WHERE changes()>0 AND ?
    ON CONFLICT(owner,study_date,kind) DO NOTHING`).bind(crypto.randomUUID(),owner,kind,rule.credits,studyDate(now),now,sourceId,Number(eligible));
  const [saved]=await db.batch([action,award]);
  return saved;
}
export async function learningAccount(db:D1Database,owner:string,now=Date.now()) {
  const date=studyDate(now);
  // One statement gives balance, today's rules, and ledger a consistent snapshot.
  const snapshot=await db.prepare(`SELECT
    COALESCE(SUM(credits),0) AS balance,
    COALESCE(SUM(CASE WHEN study_date=? THEN credits ELSE 0 END),0) AS today,
    (SELECT json_group_array(json_object('id',id,'kind',kind,'credits',credits,'studyDate',study_date,'createdAt',created_at,'sourceId',source_id))
      FROM (SELECT * FROM learning_credits WHERE owner=? ORDER BY created_at DESC,id DESC LIMIT 50)) AS ledger
    FROM learning_credits WHERE owner=?`).bind(date,owner,owner).first<{balance:number;today:number;ledger:string}>();
  const rows=JSON.parse(snapshot?.ledger??'[]') as {id:string;kind:CreditKind;credits:number;studyDate:string;createdAt:number;sourceId:string}[];
  return {balance:snapshot?.balance??0,totalEarned:snapshot?.balance??0,
    today:{date,earned:snapshot?.today??0,dailyLimit:7},timezone:'Asia/Shanghai',modelAccess:'unrestricted',
    rules:creditRules.map(rule=>({...rule,earnedToday:rows.some(row=>row.studyDate===date&&row.kind===rule.kind)})),
    ledger:rows.map(row=>({...row,label:creditRules.find(rule=>rule.kind===row.kind)?.label??'学习奖励'})),ledgerLimit:50};
}
